// Lists the built files in dist/sw.js, which keeps them for playing offline.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";

const DIST = new URL("../dist/", import.meta.url);
const found = await readdir(DIST, { recursive: true, withFileTypes: true });
const files = found
  .filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replace(/\/+/g, "/").slice(DIST.pathname.length))
  .filter((f) => /^(assets|stills)\/|^icon|^index\.html$/.test(f))
  .sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(await readFile(new URL(f, DIST)));
const worker = await readFile(new URL("sw.js", import.meta.url), "utf8");
const list = files.map((f) => "/" + (f === "index.html" ? "" : f));
await writeFile(new URL("sw.js", DIST), worker.replace("VERSION", () => hash.digest("hex").slice(0, 12)).replace('["FILES"]', () => JSON.stringify(list)));
console.log(`offline copy: ${files.length} files`);
