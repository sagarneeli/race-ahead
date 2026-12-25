// Sends real laps and reads boards. Laps come from: bench laps target/laps
// Run it with bench/load.sh
import http from "k6/http";
import { check } from "k6";

const API = __ENV.API_URL || "http://localhost:8080";
const time = __ENV.SHORT === "1" ? "10s" : "30s";
const laps = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => open(`../target/laps/${i}.lap`, "b"));
// The three built-in tracks.
const BOARDS = ["029c000001","amk8000008","h744000000"];

export const options = {
  scenarios: {
    laps: { executor: "constant-vus", vus: 2, duration: time, exec: "send" },
    boards: { executor: "constant-arrival-rate", rate: 50, timeUnit: "1s", duration: time, preAllocatedVUs: 10, exec: "read" },
  },
  summaryTrendStats: ["count", "p(50)", "p(95)", "p(99)", "max"],
  thresholds: {
    "http_req_waiting{kind:lap}": ["p(95)<100"],
    "http_req_waiting{kind:board}": ["p(95)<100"],
    checks: ["rate==1"],
  },
};

// Every request is a new visitor, so the limits do not hide the real speed.
const visitor = () => `10.${__VU % 250}.${Math.floor(__ITER / 250) % 250}.${__ITER % 250}`;

export function send() {
  const n = __VU * 1e6 + __ITER;
  const reply = http.post(`${API}/v1/laps`, laps[__ITER % laps.length], {
    headers: { "x-player-key": n.toString(16).padStart(64, "0"), "x-player-name": `${n % 40}-${n % 37}-${n % 100}`, "x-visitor-address": visitor() },
    tags: { kind: "lap" },
  });
  check(reply, { "lap is stored": (r) => r.status === 200 && r.json("ms") > 0 });
}

export function read() {
  const code = BOARDS[__ITER % BOARDS.length];
  const reply = http.get(`${API}/v1/boards/${code}`, { headers: { "x-visitor-address": visitor() }, tags: { kind: "board", name: "board" } });
  check(reply, { "board is read": (r) => r.status === 200 && r.json("laps").length <= 100 });
}
