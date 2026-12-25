// Native code and WebAssembly must give the same lap: 100 tracks, alone and
// against five rivals, comparing every car's fingerprint after each second.
//
//   node tests/parity/compare.mjs     (after scripts/build-wasm.sh)

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const pkg = `${root}web/src/engine/pkg`;
const { initSync, Game, lapInputs } = await import(`${pkg}/race_wasm.js`);
initSync({ module: readFileSync(`${pkg}/race_wasm_bg.wasm`) });

const native = execFileSync("cargo", ["run", "-q", "--release", "-p", "bench", "--", "hashes"], {
  cwd: root,
  maxBuffer: 1 << 28,
  encoding: "utf8",
});

let total = 0;
let failures = 0;
for (const line of native.trim().split("\n")) {
  const [code, car, laps, seed, hex, ...expected] = line.split(" ");
  const bytes = Uint8Array.from(Buffer.from(hex, "hex"));
  const inputs = lapInputs(bytes);
  const game = new Game(code, Number(car), Number(laps), 3, Number(seed));
  for (let k = 0; k < inputs.length / 4; k++) {
    game.step(...inputs.subarray(k * 4, k * 4 + 4));
    if (k % 60 !== 59) continue;
    total++;
    const got = game.hash().toString(16).padStart(16, "0");
    const want = expected[(k - 59) / 60];
    if (got !== want && failures++ < 5) {
      console.error(`${code}, laps ${laps}, second ${(k + 1) / 60}: native ${want}, wasm ${got}`);
    }
  }
  if (laps === "0" && Buffer.compare(Buffer.from(game.lap()), Buffer.from(bytes)) !== 0) {
    failures++;
    console.error(`${code}: the recorded lap differs`);
  }
  game.free();
}
console.log(failures || !total ? `FAIL: ${failures} of ${total} differ` : `PASS: ${total} fingerprints match`);
process.exit(failures || !total ? 1 : 0);
