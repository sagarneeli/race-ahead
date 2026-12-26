# Race Ahead: design

Status: approved by the owner on 2026-12-24. **[call]** marks a choice made here rather than by the owner.

## Why

Race Ahead is an arcade racing game that opens from a link and is playable within seconds, on a computer, tablet or phone. Tilt the phone to steer, race rivals that stay close to your pace, and chase other players' laps on a new track every day.

For the owner it shows one codebase shipping to the web, Android and iOS: a deterministic physics engine, a server that checks laps by replaying them, honest measurement of adaptive rivals, and a store release pipeline.

## Goals

- One game for web, Android and iOS, from one codebase.
- Smooth on the owner's Pixel 10a, proven before the rest is built.
- Rivals that adapt to the player without cheating.
- A leaderboard that accepts a lap only if the server can reproduce it.
- Live at $0 a month. The full app also starts with `docker compose up`.

## Not included

- Live racing against other people. The free server sleeps, so players race recorded laps (ghosts) instead.
- Payments, ads, accounts, chat or car upgrades.
- Realistic car simulation, jumps or damage.
- An App Store release. The iOS app is built and tested, and submitted once the owner has an Apple Developer account.

**It fails if** rivals get speed or grip the player's car does not have, if a time that the server could not reproduce reaches the leaderboard, if the game needs the server to start a race, or if the published results cannot be reproduced.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **A. Three.js web game with Rust physics, packaged by Capacitor (chosen by the owner)** | One game everywhere and quick to open from a link. Phone speed depends on the built-in web view, so it is tested first. |
| B. Expo and React Native | More native menus, but separate 3D paths for web and phone. |
| C. Godot 4 | Best game tools, but a large web download and known Safari problems. |

## How it works

```mermaid
flowchart LR
  subgraph App[Website, Android and iOS]
    I[Keys, touch, tilt, gamepad] --> E[Race engine<br/>Rust in WebAssembly]
    E --> V[3D view<br/>Three.js]
    E --> G[Lap recording<br/>steering and pedals only]
  end
  G --> A[API on Render<br/>Rust]
  A --> R[Same race engine<br/>native, replays the lap]
  R --> P[(Postgres on Neon)]
  A --> M[OpenRouter]
```

### Race engine

- A Rust library with no browser code, compiled to WebAssembly for the game and to native code for the server. The same track, settings and inputs give exactly the same lap in both, checked by a test over thousands of steps.
- It advances 120 times a second. Controls are read 60 times a second and rounded to 8-bit steering and pedals before use, so what is recorded is exactly what was driven. **[call]**
- **Car:** a simple arcade model written for this project: acceleration, braking, grip that drops with speed and weather, drifting, and drag off the road. The car follows the road's height, slope and banking and never leaves the ground. **[call]**
- Three cars with different balances of speed, grip and acceleration. All are available from the start. **[call]**
- **Contacts:** cars push each other apart and lose some speed. Barriers slow the car. A button puts the car back on the road.

### Tracks and weather

- A track is a seed plus settings: scenery, length, hills, corner tightness, width, weather and time of day. The generator builds a closed loop and rejects any that cross themselves, are too steep or have corners the car cannot take. The same code always gives the same track.
- Scenery: coast, forest and desert mountain. Weather: clear, rain, fog and snow. Rain and snow lower grip; fog shortens the view and changes nothing else. **[call]**
- Three built-in tracks, one **daily track** made from the UTC date, and any number of custom ones.
- **Describe a track:** "rainy mountain hairpins at night" becomes settings. Common words are matched without AI. The AI model is asked only when words are left over, and may only choose settings from the allowed list. It never places the road. The player sees the settings and can change them before racing. **[call]**

### Rivals

- Five rivals. Each drives with the same engine and the same car limits as the player.
- What adapts is how well they drive: how late they brake, how close to the ideal line they stay, and how firmly they defend. The engine compares each sector with the player's pace and adjusts a little for the next one.
- Adapting can be switched off, giving three fixed levels. The result screen says what changed, for example "Rivals braked earlier in sector 2".
- **Measured, not claimed:** three simulated players (slow, average, fast) each drive 100 races against adaptive and against fixed rivals. Tracks used for tuning are kept separate. Published: gap at the finish, position, and lead changes.
- **Target:** for all three simulated players, the median gap to the nearest rival at the finish is under 3 seconds, and smaller than with fixed medium rivals. If it is missed, the numbers are published and the app does not claim that rivals match your pace. **[call]**

### Ghosts and leaderboard

- **Time trial** is the ranked mode: the player alone on the track, best lap counts. Races against rivals are not ranked. **[call]**
- Every ranked lap is one lap from the same rolling start: same place, same speed. The clock starts there too, 40 m before the line, so backing up for a longer run gains nothing. Restarting is instant. A flying lap could not be checked from its own inputs, because it depends on the lap before. **[call]**
- A lap is sent as its track, car, engine version and inputs, never as a trusted time. The server replays it and records its own time. Anything that does not finish a valid lap is refused.
- The app says what this proves: the lap is possible in this game. It does not prove that a person drove it.
- Boards exist for the three built-in tracks and each daily track. All cars share one board, each player appears once, and the car is shown. A balance test keeps the three cars' best simulated laps within 1% of each other on average. Top laps can be raced as ghosts. **[call]**
- A daily board closes 24 hours after its day ends, so laps finished offline have time to arrive. Later ones stay on the device as personal bests. Past daily tracks can still be driven, unranked. **[call]**
- **Challenge link:** opens the same track with that player's ghost. On custom tracks, ghosts are kept for 30 days. **[call]**
- Names are picked from a word list ("Swift Heron 42"), so nobody can post an offensive one. A random key on the device owns the player's laps, and **Delete my laps** removes them. **[call]**
- The engine version changes whenever driving or track generation changes, and new boards start. Old times stay readable, but old ghosts and challenge links say they come from an earlier version. Laps waiting from an old version are not ranked, and an old app asks to be updated while still working offline. **[call]**
- Without a connection, everything works except boards, other players' ghosts and AI track descriptions. A finished lap waits on the device and is sent later.

### Controls

| Device | Controls |
|---|---|
| Phone and tablet | Touch or tilt steering, automatic acceleration, and brake and drift buttons |
| Computer | Arrow keys or WASD, space to drift, R to reset |
| Gamepad | Stick and triggers |

The first race on a phone starts with touch, so **Race now** needs one tap. **Steer by tilting** is a clear switch on the home and pause screens, and the choice is remembered. **[call]** It has a "hold it how you like" step, a sensitivity setting and a dead zone. iPhones ask permission first; if it is refused, touch steering stays.

The apps lock the screen to landscape, and so does Android Chrome in full screen. iPhone Safari cannot, so there the game suggests turning on the phone's rotation lock, and tilt on the iPhone website is best effort. **[call]** Phones vibrate on contacts, curbs and the finish, and this can be turned off.

## API

| Endpoint | Behavior |
|---|---|
| `GET /healthz`, `GET /metrics` | Status and Prometheus counts and latency |
| `GET /v1/boards/{track}` | Top 100 laps |
| `POST /v1/laps` | Replays a lap, then stores it or says why not |
| `GET /v1/laps/{id}` | One ghost |
| `DELETE /v1/players/me` | Deletes the player's laps |
| `POST /v1/tracks/describe` | Turns a description into settings |

- Rust with Axum, sharing the engine crate. **[call]** A lap is at most 5 minutes and 64 KB. Replays have a step limit, a queue limit and a limit per visitor.
- **Database:** Postgres on Neon's free plan, because Render's free one is deleted after about 30 days. Each player keeps only their best lap per track. A board keeps its best 200 laps, custom tracks together keep the newest 1,000, and one visitor can send 200 laps a day, so the free database cannot be filled. Laps on daily tracks are removed after 30 days, except the top ten. **[call]**
- **AI limit:** the free key allows 50 requests a day. The other three projects use 40, so this one gets 5 and leaves 5 for the last project. Requests go only to providers that say they do not collect prompts. **[call]**

## Interface

**Direction (changed by the owner on 2026-12-24):** modern and realistic. Physically based materials, a photographed sky that also lights the scene, wet roads that reflect, real ground and rock textures, detailed cars with glossy paint, and soft shadows. Controls and timing look like a current racing game: dark, clear panels, large steady numerals and little else over the road. Light theme races by day. Dark theme races by night with headlights, unless the track sets its own time. The first download stays under 3 MB, and richer detail is lowered on slower phones.

```text
Racing: only what the driver needs
+------------------------------------------------------------------+
| 2/3  LAP            0:41.36   -0.28                       P3 / 6 |
|                                                                  |
|                     (  <  tight left  )                          |
|                                                                  |
|                          road and cars                           |
|                                                                  |
| [track map]                                            142 km/h  |
+------------------------------------------------------------------+
Phone, landscape: the same, with Brake on the left and Drift on the right
```

- **First visit:** the page shows a still picture of the daily track's scenery at once, and the moving 3D scene, with a car already driving, replaces it when ready. **[call]** **Race now** starts within one tap, with no sign-up.
- **Screens:** home, track and car picker, race, result, leaderboard, describe a track, settings, privacy.
- Phones race in landscape. Menus work both ways, and a phone kept upright for over a second during a race pauses it with a hint. **[call]**
- **States:** no 3D support, lost 3D view, offline, server waking, lap refused, AI busy, tilt refused and an app that is too old each have a message.
- **Accessibility:** WCAG AA in both themes. Menus work with a keyboard and screen reader. Steering help, a slower game speed (unranked) and remappable keys. With reduced motion, there is no camera shake, speed blur or tilting horizon. Corner warnings use shape as well as color.
- **Sound:** engine, tires and weather made in code, off until the first tap, with a mute button. No third-party models, music or fonts without a clear license. **[call]**
- Extra effects lower themselves when frames run slow.

The owner approves screenshots of the race screen before the other screens are built.

## Budgets

| Measure | Target | Where checked |
|---|---|---|
| Frames during a race, six cars, shown 60 times a second | under 1% late (over 25 ms apart), and work per frame p95 <= 12 ms | Pixel 10a and M1, recorded |
| Engine step, six cars | p95 < 1 ms | Browser test |
| Tap to a drivable car | under 3 s on a fast connection | Browser test and live |
| First download | under 3 MB | CI |
| Replay of a 2-minute lap | p95 < 100 ms | k6 against the container; the live figure is reported |
| Boards | p95 < 100 ms server time | k6 and live, server awake |
| Lighthouse mobile | Performance >= 90, accessibility >= 95 | Live; CI uses a lower alarm |
| Android download | under 15 MB | CI |

## First task and gate

Before any menus or server, build a rough track with six cars, scenery and rain, and package it as an Android app. On the Pixel 10a, a 3-minute race must meet the frame budget above, both in the app and in Chrome, and tilt must feel right to the owner. If it misses with effects lowered, stop and return to the owner with the numbers.

This needs the Android command-line tools on the owner's Mac, which are free. The phone installs the test app from the Mac over the home network, so nothing is published.

## Containers, hosting and stores

- `api`: the Rust server in a minimal non-root image. `web`: static files on an unprivileged server. `db`: Postgres with a named volume and sample laps. `docker compose up` runs all three with health checks and read-only file systems, and needs no key.
- Website on Vercel, API on Render, database on Neon, all on free plans. The owner connects them. This is the fifth service sharing Render's 750 free hours a month, and nothing may keep it awake.
- **Android:** GitHub Actions builds the signed bundle. The owner creates the signing key and stores it in GitHub's secrets. It targets the Android version Google Play requires at release.
- **iOS:** GitHub's Mac machines build and test it in the simulator, unsigned. App Store text and screenshots are prepared.
- **Google Play:** listing text, icon, screenshots, content rating answers, data safety answers and a privacy page are prepared. The owner submits. Their personal account was created before November 13, 2023, so Google's 12-tester closed test does not apply. A short internal test on the owner's phone comes first. The website does not wait for this.

## Tests and CI

- **Engine:** unit tests, generated tracks checked in bulk, the same lap in WebAssembly and native code, and a test that rivals use the player's car limits.
- **Server:** Testcontainers with a real Postgres and a stand-in AI provider that invents settings, stalls and fails. Changed, cut-off, oversized and impossible laps must be refused, and parallel requests must not pass the limits.
- **Browser:** Playwright at desktop, tablet and phone sizes in both themes: race, time trial, ghost, leaderboard, custom track, offline, server asleep, tilt refused, keyboard and axe checks.
- **Apps:** Maestro on an Android emulator and an iOS simulator: start, race, finish, and return from the background.
- **CI:** format, lint, tests, k6, Lighthouse, download sizes, Trivy and SBOM. Speed checks on shared machines use looser alarms, so they do not block releases.

## Privacy and security

No accounts, cookies, ads or visitor analytics. The server stores a random player key (hashed), a picked name, laps and dates. Addresses are used only in memory for limits and are not logged, nor are track descriptions. Tilt readings stay on the device; only the resulting steering is part of a lap. AI output is checked data, and the model has no tools. The OpenRouter key and database address exist only in Render and the owner's ignored `.env`.

## Tools by stage

- **Plan:** `superpowers:writing-plans`. **Build:** `executing-plans` with `test-driven-development`, and `dataviz` for charts.
- **Interface:** `impeccable` leads, supported by `threejs-aaa-graphics-builder`, `threejs-game-ui-designer`, `threejs-lighting`, `threejs-performance`, `threejs-debug-profiler` and `motion-design`.
- **Verify:** Playwright, Maestro, `code-review`, `security-review`, and one fresh final reviewer.

## Done when

- The live site and `docker compose up` both complete a race, a time trial that reaches the leaderboard, a ghost race and a custom track.
- The Android app runs on the owner's phone, and the signed bundle and store material are ready to submit. The iOS app passes in the simulator.
- Every budget passes or its miss is published.
- CI is green and live checks pass.
- The README has a live link, GIF, screenshots, diagrams, results, benchmarks, limitations and the owner's GitHub and LinkedIn links. LinkedIn text is delivered to the owner.

## Left to the builder

Package layout, handling numbers, track generation method, rival tuning, scenery details, word list and interface copy, within the limits above.
