// The real server with an empty database, for browser tests: node e2e/server.mjs
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const db = "race-ahead-e2e-db";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const stop = () => { try { docker("rm", "-f", db); } catch { /* it was not there */ } };

stop();
docker("run", "-d", "--rm", "--name", db, "-e", "POSTGRES_PASSWORD=e2e", "-p", "127.0.0.1::5432", "--tmpfs", "/var/lib/postgresql", "postgres:19.0");
const port = docker("port", db, "5432/tcp").split(":").pop();
for (let i = 0; ; i++) {
  // Over the network, because the server restarts once while it sets itself up.
  try { docker("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"); break; } catch (e) { if (i > 60) { stop(); throw e; } }
  await new Promise((r) => setTimeout(r, 500));
}
const api = spawn("cargo", ["run", "-q", "--release", "-p", "api"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, PORT: "5191", DATABASE_URL: `postgres://postgres:e2e@127.0.0.1:${port}/postgres`, ALLOWED_ORIGINS: "http://localhost:5190,http://localhost:5184,http://localhost:5183," + (process.env.ORIGINS ?? ""), VISITOR_HEADER: "x-test-visitor", OPENROUTER_API_KEY: "" },
});
const end = () => { api.kill(); stop(); process.exit(); };
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, end);
api.on("exit", end);
