# Race Ahead Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An arcade racer that opens from a link and ships to Android and iOS from the same code, with rivals that adapt fairly and a leaderboard that replays every lap before accepting it.

**Architecture:** One Rust engine runs as WebAssembly in the game and natively in the server, so the server can repeat a lap from its inputs. The game is React and Three.js, packaged for phones by Capacitor. A small Axum service stores laps in Postgres and turns track descriptions into settings.

**Tech Stack:** Rust, wasm-bindgen, libm, Axum, sqlx; Postgres; React 19, TypeScript, Vite, Three.js (WebGL), Capacitor 9; Vitest, Playwright, axe, Maestro, Testcontainers, k6, Trivy, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-24-race-ahead-design.md`

## Global Constraints

- The engine steps 120 times a second. Controls are read 60 times a second as 8-bit values. The same track, settings and inputs give the same lap in native code and WebAssembly. All math goes through `libm`; no system sine, cosine, square root or random numbers.
- Six cars: the player and five rivals. Rivals use the player's car limits. Three player cars, best simulated laps within 1% of each other on average.
- A ranked lap is one lap from the fixed rolling start, at most 5 minutes and 64 KB. The server's own time is the only one stored. One board per track, one entry per player, 100 shown.
- Daily tracks use the UTC date. A daily board closes 24 hours after its day ends. Daily laps are removed after 30 days except the top ten; custom-track ghosts after 30 days.
- Budgets: under 1% of frames over 25 ms apart and work per frame p95 <= 12 ms; engine step p95 < 1 ms; drivable in under 3 s; first download < 3 MB; Android download < 15 MB; replay of a 2-minute lap and boards p95 < 100 ms; Lighthouse performance >= 90 and accessibility >= 95.
- AI: 5 track descriptions a day in total, 200 characters each. Every request sets `data_collection: deny`. The model only picks allowed settings.
- No accounts, cookies, ads or visitor analytics. Addresses and descriptions are never logged. Player keys are stored hashed. Secrets never enter the repo, images, logs, apps or browser bundle.
- Racing needs no server. No third-party models, music or fonts without a clear license.
- Never claim that the leaderboard proves a person drove a lap, or that rivals match the player's pace unless Task 4's target is met.
- App ID `io.github.sagarneeli.raceahead`. It cannot change after the first Play release.
- No mention of an earlier version of this project. Commits use the owner's GitHub no-reply address and carry no AI attribution.
- Plain, short interface text. WCAG AA in both themes.
- Nothing is pushed, deployed, submitted or published before the owner approves it.

## Review Focus

1. **A phone call or app switch interrupts a race.** It pauses, sound stops, and the race continues from the same moment after a countdown. (Task 7)
2. **A lap finishes offline and is sent twice when the connection returns.** It is stored once, and the player sees one result. (Tasks 5 and 8)
3. **A player ends up stuck, off the road or facing backward.** Reset always returns them to a drivable spot, and a time trial cannot gain time by it. (Task 2)
4. **The phone drops the 3D view to save memory.** The race pauses and comes back, or a button restarts the view. (Task 7)
5. **Someone sends thousands of slow, valid-looking laps.** Limits refuse them early, and boards stay quick. (Task 5)

## Files

| Path | Responsibility |
|---|---|
| `crates/race/` | Tracks, cars, rivals, timing, recording and replay. No browser or server code. |
| `crates/race-wasm/` | Browser bindings |
| `crates/bench/` | Simulated players, rival and balance results |
| `crates/api/` | Boards, laps, track descriptions; `migrations/` |
| `web/src/engine/` | Loading WebAssembly, fixed-step loop, saving and sending laps |
| `web/src/scene/` | Three.js road, scenery, cars, weather and quality control |
| `web/src/controls/` | Keys, touch, tilt and gamepad to steering and pedals |
| `web/src/ui/` | Screens |
| `web/android/`, `web/ios/` | Capacitor projects |
| `web/e2e/`, `web/flows/` | Playwright and Maestro tests |
| `results/` | Published measurements |
| `store/` | Play and App Store text, pictures and answers |

---

### Task 1: Tracks from a seed

**Files:** Create `Cargo.toml`, `rust-toolchain.toml`, `.gitignore`, `crates/race/src/{lib,math,track,settings}.rs`, `crates/race/tests/track.rs`.

**Interfaces:** Produces
```rust
pub enum Scenery { Coast, Forest, Mountain }
pub enum Weather { Clear, Rain, Fog, Snow }
pub enum Time { Day, Dusk, Night }
pub struct Settings { pub scenery: Scenery, pub weather: Weather, pub time: Time, pub length: u8, pub hills: u8, pub corners: u8, pub width: u8 } // last four are 0..=4
pub struct TrackCode { pub seed: u32, pub settings: Settings }
impl TrackCode { pub fn to_text(&self) -> String; pub fn parse(s: &str) -> Option<TrackCode>; pub fn daily(year: u16, month: u8, day: u8) -> TrackCode }
pub struct Point { pub pos: [f64; 3], pub heading: f64, pub slope: f64, pub bank: f64, pub width: f64, pub curve: f64, pub at: f64 }
pub struct Track { pub code: TrackCode, pub points: Vec<Point>, pub length: f64 } // a point every 2 m
pub fn build(code: &TrackCode) -> Track
pub const BUILT_IN: [(&str, TrackCode); 3];
pub const ENGINE_VERSION: u16 = 1;
```

- [ ] **Step 1: Write failing tests**
  - `every_track_can_be_driven`: 2,000 seeds over all settings give a closed loop, no crossing or touching road, slope at most 12%, and corner radius at least 12 m.
  - `settings_matter`: average length, climb and corner radius each rise or fall steadily from 0 to 4.
  - `same_code_same_track` and `codes_survive_a_round_trip`.
  - `bad_codes_are_refused`: empty, too long, unknown letters and out-of-range settings give `None`.
  - `daily_tracks_differ`: 366 dates give 366 different layouts.
  - `built_in_tracks_never_change`: a stored hash for each of the three.
- [ ] **Step 2:** Run `cargo test -p race --test track`. Expected: FAIL, `build` not found.
- [ ] **Step 3:** Implement with a fixed PCG32 generator: points around a ring, smoothed into a closed curve. When a layout breaks a rule, try the next one from the same generator, so the result still depends only on the code.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: build race tracks from a seed`.

### Task 2: Driving, laps and replay

**Files:** Create `crates/race/src/{car,world,line,rival,lap}.rs`, `crates/race/tests/{driving,replay}.rs`, `crates/race/benches/step.rs`, `crates/race-wasm/`, `scripts/build-wasm.sh` (from the cart robot), `tests/parity/compare.mjs`.

**Interfaces:** Consumes `Track`. Produces
```rust
pub struct Input { pub steer: i8, pub gas: u8, pub brake: u8, pub flags: u8 } // flags: 1 drift, 2 reset
pub enum CarKind { Swift, Heavy, Loose }
pub enum Mode { Race { laps: u8, rivals: Rivals }, Trial }
pub enum Rivals { Easy, Medium, Hard, Adaptive }
pub enum Phase { Countdown, Racing, Finished }
pub struct Car { pub pos: [f64; 3], pub heading: f64, pub speed: f64, pub slide: f64, pub on_road: bool, pub lap: u8, pub at: f64 }
impl World {
  pub fn new(track: Track, car: CarKind, mode: Mode, seed: u32) -> World;
  pub fn step(&mut self, input: Input);      // 1/60 s: two engine steps
  pub fn cars(&self) -> &[Car];              // player first
  pub fn phase(&self) -> Phase;
  pub fn hash(&self) -> u64;
}
pub struct Lap { pub version: u16, pub code: TrackCode, pub car: CarKind, pub inputs: Vec<Input> }
impl Lap { pub fn encode(&self) -> Vec<u8>; pub fn decode(bytes: &[u8]) -> Result<Lap, Refused> }
pub enum Refused { Malformed, TooLong, OldVersion, NotFinished }
pub fn replay(lap: &Lap) -> Result<LapTime, Refused>
pub struct LapTime { pub ms: u32, pub sectors: [u32; 3] }
```
Browser: `Game` with `new(code, car, mode, seed)`, `step(steer, gas, brake, flags)`, `view(): Float32Array` (10 numbers a car), `events(): Uint32Array`, `lap(): Uint8Array`, `hash(): bigint`, plus `trackMesh(code): Float32Array`.

- [ ] **Step 1: Write failing tests**
  - `cars_respect_their_limits`: under random inputs, speed and grip never pass the car's figures; rain and snow lower grip and fog does not.
  - `the_car_stays_on_the_ground`: height equals the road or roadside height on 200 tracks.
  - `contacts_separate_cars`: six cars dropped in one spot no longer overlap after 1 second, and none gains speed.
  - `shortcuts_do_not_count`: driving across the inside of the loop never completes a lap.
  - `reset_always_helps`: from 1,000 random stuck states, reset gives a car on the road, facing forward. It never moves the car ahead, and it starts at a standstill.
  - `rivals_finish`: five rivals finish every one of 300 tracks in all weathers.
  - `replay_gives_the_same_time`: 200 recorded laps match to the millisecond.
  - `changed_laps_do_not_pass`: cut-off, padded, oversized, wrong-version and random bytes each return the right `Refused` and never panic (10,000 random inputs).
- [ ] **Step 2:** Run `cargo test -p race`. Expected: FAIL.
- [ ] **Step 3:** Implement. The car is a point with heading and sideways slide, limited by one grip circle. Rivals follow a precomputed racing line and speed profile. Laps are run-length encoded.
- [ ] **Step 4:** Run the tests, `cargo bench -p race`, then `scripts/build-wasm.sh && node tests/parity/compare.mjs`. Expected: PASS, a six-car step under 1 ms, and equal hashes over 100 laps in native code and WebAssembly.
- [ ] **Step 5:** Commit `feat: drive, time and replay laps`.

### Task 3: Rough game on the phone, with the go or stop gate

**Files:** Create `web/{package.json,vite.config.ts,index.html,capacitor.config.ts}`, `web/src/engine/{game,loop}.ts`, `web/src/scene/{road,scenery,cars,weather,quality}.ts`, `web/src/controls/{keys,touch,tilt,index}.ts`, `web/src/frames.ts`, `web/android/`, unit tests beside each.

**Interfaces:** Consumes `Game`. Produces
```ts
type Controls = { steer: number; gas: number; brake: number; drift: boolean; reset: boolean } // steer -1..1
interface Source { read(): Controls | null; stop(): void }
function tiltToSteer(sample: { x: number; y: number; z: number }, neutral: { x: number; y: number; z: number }, landscape: "left" | "right", sensitivity: number): number
class Loop { constructor(step: () => void, draw: (between: number) => void); pause(): void; resume(): void }
type FrameReport = { seconds: number; late: number; workP95: number; quality: number }
```

- [ ] **Step 1: Write failing tests**
  - `tilt steers the same way in both landscape directions`; `small tilts inside the dead zone do nothing`; `works from any neutral position`, including lying back.
  - `the loop never runs more than 6 steps for one picture`, and a long gap pauses instead of jumping.
  - `a frame report counts late frames`, from a hand-worked list of times.
- [ ] **Step 2:** Run `npm test` in `web`. Expected: FAIL.
- [ ] **Step 3:** Implement a playable but plain race: merged road mesh, instanced scenery, six simple cars, rain, a frame report on screen, and quality steps for shadows, scenery and resolution. Use the `threejs-performance` skill.
- [ ] **Step 4:** Install the Android command-line tools and the Java version that the generated Capacitor project asks for. Run `npx cap add android`, build a debug app and serve it on the home network.
- [ ] **Step 5: GATE, with the owner.** On the Pixel 10a, in the app and in Chrome, race for 3 minutes in rain with six cars. Chrome gives web pages tilt only over HTTPS, so there the test covers frames and touch; tilt is judged in the app. Expected: under 1% late frames, work p95 <= 12 ms, and the owner says tilt feels right. Save the numbers in `results/phone.json`. **If it misses at the lowest quality, stop and return to the owner with the numbers.**
- [ ] **Step 6:** Commit `feat: a rough race that meets the phone gate`.

### Task 4: Rivals that adapt, and fair cars

**Files:** Create `crates/race/src/adapt.rs`, `crates/bench/src/{main,players}.rs`, `crates/bench/tests/results.rs`, `results/rivals.json`.

**Interfaces:** Consumes `World`, `Rivals`. Produces
```rust
pub struct Skill { pub braking: f64, pub line: f64, pub defence: f64 } // 0..=1 each
pub fn adapt(current: Skill, gap_seconds: f64, sector: u8) -> Skill
pub enum Change { Braking, Line, Defence }
impl World { pub fn changes(&self) -> Vec<(u8, Change, bool)> }     // sector, what, harder or easier
// bench rivals --set tuning|final   |   bench balance
```

- [ ] **Step 1: Write failing tests**
  - `adapting_never_changes_the_car`: the limits given to a rival are byte-for-byte the player's.
  - `adapts_gently`: no value moves more than 0.1 a sector, and all stay within 0 to 1.
  - `eases_off_and_pushes`: a player falling behind makes rivals easier, and one pulling away makes them harder.
  - `tuning_and_final_tracks_do_not_overlap`.
  - `cars_are_balanced`: best simulated laps of the three cars average within 1% over 60 tracks.
- [ ] **Step 2:** Run `cargo test -p race adapt && cargo test -p bench`. Expected: FAIL.
- [ ] **Step 3:** Implement. Simulated players differ in reaction delay, braking point and steering error. Tune only on the tuning tracks.
- [ ] **Step 4:** Run the tests, then `cargo run --release -p bench -- rivals --set final` once. Target: median finish gap to the nearest rival under 3 seconds for the slow, average and fast player, and smaller than with `Medium`. **A miss is published, not retuned.**
- [ ] **Step 5:** Commit `feat: rivals adapt to the player's pace`.

### Task 5: Boards that check every lap

**Files:** Create `crates/api/src/{main,boards,laps,players,limits,metrics}.rs`, `crates/api/migrations/1_laps.sql`, `crates/api/tests/laps.rs`, `bench/laps.js`.

**Interfaces:** Consumes `Lap::decode`, `replay`. Produces
```
GET    /v1/boards/{code}    -> { track, version, closes, laps: [{ id, name, car, ms, sectors, at }] }
POST   /v1/laps             body: encoded lap; headers X-Player-Key, X-Player-Name
                            -> 200 { id, ms, sectors, rank, best } | 422 { reason } | 429 | 503
GET    /v1/laps/{id}        -> encoded lap
DELETE /v1/players/me       header X-Player-Key -> 204
```
`reason` is one of `malformed`, `too_long`, `old_version`, `not_finished`, `closed`, `name`. Names are sent as word numbers, so only listed words can appear.

- [ ] **Step 1: Write failing tests** against a real Postgres with Testcontainers
  - `a_real_lap_is_ranked_by_the_servers_time` and `a_claimed_time_is_ignored`.
  - `the_same_lap_twice_is_stored_once`, also when both arrive together.
  - `only_a_better_lap_replaces_the_old_one`, also when both arrive together.
  - `each_reason_is_returned`: one case for each.
  - `the_daily_board_closes_on_time`: accepted at 23:59:59 on the next UTC day, refused one second later.
  - `limits_hold_under_a_burst`: 40 laps at once from one visitor; those over the limit get 429 before any replay starts.
  - `a_long_queue_says_busy`: 503 with `Retry-After`, while `/healthz` and boards still answer.
  - `a_player_can_delete_only_their_own_laps`.
  - `old_laps_are_removed`: 30-day rules, keeping each daily top ten.
  - `nothing_private_is_logged`: captured logs hold no key, address or name.
- [ ] **Step 2:** Run `cargo test -p api`. Expected: FAIL.
- [ ] **Step 3:** Implement. Replays run on a blocking pool with a small queue. Limits are counted before the first await, as the cart robot's final review taught. Old laps are removed on start and once a day, because the server sleeps.
- [ ] **Step 4:** Run the tests, then `k6 run bench/laps.js`. Expected: PASS, with replay and board p95 under 100 ms.
- [ ] **Step 5:** Commit `feat: a leaderboard that replays every lap`.

### Task 6: Describe a track

**Files:** Create `crates/race/src/describe.rs`, `crates/api/src/{describe,ai}.rs`, `crates/api/tests/describe.rs`.

**Interfaces:** Produces
```rust
pub struct Reading { pub settings: Settings, pub understood: Vec<String>, pub left_over: Vec<String> }
pub fn read_description(text: &str) -> Reading   // also exposed to the browser
```
`POST /v1/tracks/describe { text }` -> `{ settings, source: "words" | "ai", left_over }`

- [ ] **Step 1: Write failing tests**
  - `common_words_need_no_ai`: 40 written examples, including "rainy mountain hairpins at night" and "not too hilly".
  - `the_ai_can_only_choose_settings`: invented fields, out-of-range numbers, prose and hidden instructions are dropped or clamped.
  - `a_slow_or_failing_ai_still_gives_a_track`: after 8 seconds, the word reading is returned with what was left over.
  - `five_a_day`: a burst of 20 makes 5 AI calls.
  - `requests_ask_for_no_data_collection`.
- [ ] **Step 2:** Run `cargo test -p race describe && cargo test -p api --test describe`. Expected: FAIL.
- [ ] **Step 3:** Implement. The browser reads the words first and calls the server only when words are left over.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: turn a description into track settings`.

### Task 7: Race screen, for the owner's approval

**Files:** Create `PRODUCT.md`, `DESIGN.md`, `web/src/ui/{Race,Hud,Pause}.tsx`, `web/src/theme.css`, `web/src/sound.ts`; modify `web/src/scene/*`; test `web/e2e/race.spec.ts`.

**Interfaces:** Consumes Tasks 2 to 4. Produces `<Race code car mode ghost? onFinish />` and the design tokens used by every later screen.

- [ ] **Step 1: Write failing tests** at desktop, tablet and phone sizes, in both themes
  - `a race can be finished with the keyboard`, using a helper that steers along the road.
  - `leaving the page pauses, and coming back counts down from the same moment`.
  - `a lost 3D view returns or offers a restart`.
  - `holding a phone upright pauses, and a brief turn does not`.
  - `reduced motion removes shake, blur and horizon tilt`.
  - `controls and numbers pass axe over the brightest and darkest scenes`.
- [ ] **Step 2:** Run `npx playwright test race`. Expected: FAIL.
- [ ] **Step 3:** Load `impeccable` and build the realistic look and modern racing controls, supported by the installed Three.js skills and `motion-design`. All three sceneries, four weathers and three times of day.
- [ ] **Step 4:** Run the tests and repeat the frame measurement on the M1. Expected: PASS within the frame budget.
- [ ] **Step 5: OWNER.** Send screenshots of both themes at three sizes, and a new test app for the phone. Continue only after approval.
- [ ] **Step 6:** Commit `feat: the race screen`.

### Task 8: Home, time trial, ghosts and boards

**Files:** Create `web/src/ui/{Home,Picker,Result,Board,Challenge}.tsx`, `web/src/engine/{outbox,player,ghost}.ts`, `web/e2e/{home,trial,board}.spec.ts`.

**Interfaces:** Consumes Tasks 5 and 7. Produces `queueLap(bytes)`, `sendQueued()`, `playerKey()`, and links `/t/{code}` and `/c/{lapId}`.

- [ ] **Step 1: Write failing tests**
  - `Race now starts within one tap and is drivable within 3 seconds @speed`.
  - `the still picture shows before the 3D scene`.
  - `a finished lap shows the server's time and rank`.
  - `an offline lap waits, is sent once, and shows one result`.
  - `each refusal has a plain message`.
  - `a ghost drives the same lap` and `a challenge link opens the same track and ghost`.
  - `a link from an older version explains itself`.
  - `a sleeping server never blocks a race`.
  - `Delete my laps empties the board of them and resets the key`.
- [ ] **Step 2:** Run `npx playwright test home trial board`. Expected: FAIL.
- [ ] **Step 3:** Implement. Styled menus, not browser defaults. The result screen shows sectors and what the rivals changed.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: time trials, ghosts and boards`.

### Task 9: Custom tracks, settings and access

**Files:** Create `web/src/ui/{Describe,Settings,Privacy,Results}.tsx`, `web/src/controls/gamepad.ts`, `web/src/haptics.ts`, `web/e2e/{describe,settings,access}.spec.ts`.

- [ ] **Step 1: Write failing tests**
  - `a description becomes settings that can be changed before racing`, and it says whether AI was used.
  - `works offline with common words`.
  - `tilt refused keeps touch and says so`.
  - `keys can be changed, and two actions cannot share one`.
  - `slower speed and steering help mark a lap as unranked`.
  - `every menu works by keyboard alone`; axe passes on every screen in both themes.
  - `sound stays off until the first tap, and mute is remembered`.
  - `the results page matches results/rivals.json`.
- [ ] **Step 2:** Run `npx playwright test describe settings access`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use the `dataviz` skill for the results charts.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: custom tracks, settings and results`.

### Task 10: Containers, CI and budgets

**Files:** Create `crates/api/Dockerfile`, `web/{Dockerfile,nginx.conf}`, `docker-compose.yml`, `.dockerignore`, `.env.example`, `.github/workflows/ci.yml`, `render.yaml`, `vercel.json`, `scripts/vercel-build.sh`, `bench/{size,lighthouse}.mjs`.

- [ ] **Step 1:** Adapt these files from the cart robot. Pin images by digest and actions by commit. Postgres gets a named volume and sample laps recorded by simulated players, labeled as samples.
- [ ] **Step 2:** Run `docker compose up --build`, then Playwright, k6, size and Lighthouse against it. Expected: every budget passes, or the miss is recorded.
- [ ] **Step 3:** CI runs format, lint, tests, parity, Testcontainers, Playwright by size and theme, k6, Lighthouse, Trivy and SBOM. `@speed` tests run alone with looser alarms, so a slow shared machine cannot block a release.
- [ ] **Step 4:** Commit `ci: containers, checks and budgets`.
- [ ] **Step 5: OWNER.** Ask before creating the public repo and pushing.

### Task 11: Android and iOS apps

**Files:** Create `web/ios/`, `web/flows/{race,background,offline}.yaml`, `.github/workflows/apps.yml`, `store/{play,appstore}/`; modify `web/android/`, `crates/api/src/main.rs` (allowed origins for the two apps).

- [ ] **Step 1: Write failing Maestro flows:** start and finish a race; leave and return during a race; race with no connection.
- [ ] **Step 2:** Run them on an Android emulator in GitHub Actions. Expected: FAIL.
- [ ] **Step 3:** Implement landscape lock, back button, safe areas, icons, start screen, haptics and app links. Target the Android version Play requires that day, checked on Google's page. iOS gets its motion-use text and privacy manifest.
- [ ] **Step 4:** Run the flows on the Android emulator and the iOS simulator. Expected: PASS, and an Android download under 15 MB.
- [ ] **Step 5:** A manually started workflow builds the signed bundle. **OWNER:** create the signing key with the given command, keep a backup, and add it to GitHub's secrets.
- [ ] **Step 6:** Prepare listing text, pictures from real play, content rating and data safety answers. The answers must match the privacy page and what the server stores.
- [ ] **Step 7:** Commit `feat: Android and iOS apps`.

### Task 12: Review, release and handoff

- [ ] **Step 1:** Write `README.md` with GIF, screenshots, diagrams, results, benchmarks, limits and links; `docs/demo-guide.md`; `LICENSE`. Every number must have a stored record.
- [ ] **Step 2:** Run `security-review`, then one fresh final reviewer on the whole branch, given the spec, this plan and its Review Focus. Fix Critical and Important findings test-first.
- [ ] **Step 3: OWNER.** Ask to merge, then to connect Neon, Render and Vercel.
- [ ] **Step 4:** Run Playwright, k6, size and Lighthouse against the live site. Finish one lap that reaches the live board, one AI description, and a race on the Pixel.
- [ ] **Step 5: OWNER.** Upload the bundle to Play's internal test, check it on the phone, then submit it for release.
- [ ] **Step 6:** Hand over links, results, the demo guide and LinkedIn text.
