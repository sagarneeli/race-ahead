# Race Ahead

An arcade racing game for the web, Android and iOS, built from one codebase. Race rivals that adjust to your pace, or chase other players' laps on a new track every day. The server drives every lap again before it goes on the board.

**[Play now](https://race-ahead.vercel.app)** · No sign-up · Keyboard, touch, tilt and gamepad · Light and dark

![A race on the coast: the red car brakes for a corner beside a rival](docs/images/demo.gif)

[![CI](https://github.com/sagarneeli/race-ahead/actions/workflows/ci.yml/badge.svg)](https://github.com/sagarneeli/race-ahead/actions/workflows/ci.yml)
[![Apps](https://github.com/sagarneeli/race-ahead/actions/workflows/apps.yml/badge.svg)](https://github.com/sagarneeli/race-ahead/actions/workflows/apps.yml)

## What it does

- **Rivals that adapt without cheating.** Five rivals use the same engine and the same car limits as you. After each sector they brake a little later or earlier to stay near your pace. You can switch this off and pick a fixed level.
- **A leaderboard that trusts no times.** A lap is sent as steering and pedals only. The server replays it in the same engine and records its own time. This proves that the lap is possible, not that a person drove it.
- **A new track every day.** Tracks are built from a short code, so a link always opens the same road, weather and time of day. Past laps can be raced as ghosts.
- **Describe a track.** "Rainy mountain hairpins at night" becomes settings you can change. Common words are matched without AI. A free AI model is asked only about what is left, and it may only pick from the allowed settings.
- **Help when you want it.** A coloured driving line shows where to brake. Braking help, steering help, slower speed and changeable keys are in the settings.
- **Works offline.** After the first visit the website opens and races without a connection. Only the board, other players' ghosts and AI descriptions need a connection. A finished lap waits on the device and is sent later.

| Rain | Night |
|---|---|
| ![Racing in the rain between fir trees](store/play/tablet/2-rain.jpg) | ![Racing at night with headlights](store/play/tablet/3-night.jpg) |

| Pick a track and car | Describe a track |
|---|---|
| ![The menu with four tracks and three cars, light theme](docs/images/home.jpg) | ![Turning a sentence into track settings](store/play/tablet/5-make.jpg) |

## Run it

You need Docker.

```bash
git clone https://github.com/sagarneeli/race-ahead.git
cd race-ahead
docker compose up --build --wait
```

Open http://localhost:3000. The board starts with a few laps driven by the computer, marked as samples. No AI key is needed.

The [demo guide](docs/demo-guide.md) has a two-minute tour.

## How it fits together

```mermaid
flowchart LR
  subgraph App[Website, Android and iOS]
    I[Keys, touch, tilt, gamepad] --> E[Race engine<br/>Rust in WebAssembly]
    E --> V[3D view<br/>Three.js]
    E --> G[Lap recording<br/>steering and pedals only]
  end
  G --> A[API on Render<br/>Rust, Axum]
  A --> R[Same race engine<br/>native, replays the lap]
  R --> P[(Postgres on Neon)]
  A -->|only for words it does not know| M[OpenRouter<br/>free model]
```

- **One engine, two homes.** The physics is a Rust library that runs 120 steps a second, as WebAssembly in the game and natively on the server. CI drives the same laps in both and compares 10,648 fingerprints, which must be identical.
- **One app, three platforms.** Capacitor packages the website for Android and iOS, with vibration and tilt, and on Android the back button and links that open in the app.
- **Graphics that adjust.** Five levels of detail, from reflections and glow down to a plain picture that still moves on a computer without a graphics chip.

## Do the rivals really stay close?

Three simulated drivers raced 100 times against adaptive rivals and 100 times against rivals at a fixed medium level, three laps each, on tracks that were not used for tuning. No people took part. From [`results/rivals.json`](results/rivals.json).

| Driver | Rivals | Median gap at the finish | One race in ten was wider than | Races under 3 s | Median place |
|---|---|---|---|---|---|
| Slow | Adaptive | 0.84 s | 3.01 s | 89 | 5 |
| Slow | Fixed | 16.73 s | 30.25 s | 0 | 6 |
| Average | Adaptive | 0.65 s | 4.91 s | 84 | 3 |
| Average | Fixed | 1.37 s | 3.99 s | 81 | 6 |
| Fast | Adaptive | 0.86 s | 7.28 s | 72 | 2 |
| Fast | Fixed | 1.24 s | 3.66 s | 85 | 6 |

- **Slow drivers gain the most.** Fixed rivals leave them 17 seconds behind.
- **Adapting is not always closer.** For average and fast drivers the typical race is closer, but the widest tenth of races is wider than with fixed rivals.

## Speed

Measured on 2026-12-25 and 26 against the containers on an Apple silicon laptop. From [`results/budgets.md`](results/budgets.md).

| Measure | Result | Target |
|---|---|---|
| Reading a board (k6, 50 a second) | p95 3 ms | under 100 ms |
| Checking and storing a lap (k6, 2 at a time) | p95 41 ms | under 100 ms |
| First download | 2.78 MB | under 3 MB |
| Lighthouse accessibility | 100 | 95 |
| Lighthouse performance, desktop | 97 | |
| Lighthouse performance, slowed-down phone | **69, missed** | 90 |

Lighthouse slows the processor to a quarter of its speed, and building the live 3D scene behind the menu then takes most of the time. The menu itself appears in under a second.

## Tests

| What | How |
|---|---|
| Engine | Rust tests for cars, contacts, tracks, weather, rivals and laps that were tampered with |
| Browser and native | The same laps must give identical fingerprints |
| Published results | CI runs the races again and fails if the results change |
| API | Tests against a real Postgres in Testcontainers |
| Website | Playwright on desktop, tablet and phone, in both themes, against the built containers: offline, no 3D, a lost 3D view, refused tilt, keyboard use and axe checks |
| Apps | Maestro on an Android emulator and an iPhone simulator |
| Speed | k6, first-download size and Lighthouse in CI |
| Supply chain | Trivy scans, a list of what each image contains, images pinned by digest and actions pinned by commit |

```bash
cargo test --workspace --release
scripts/build-wasm.sh && (cd web && npm ci && npm test)
cargo build --release -p bench && node tests/parity/compare.mjs
docker compose up --build --wait
(cd web && BASE_URL=http://localhost:3000 API_URL=http://localhost:3000 npx playwright test)
```

## Settings

Environment variables for the API. Only `DATABASE_URL` is required, and Compose sets it.

| Name | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | none | Postgres address |
| `OPENROUTER_API_KEY` | none | Turns on AI track descriptions. Compose reads it from a `.env` file, which Git ignores. |
| `OPENROUTER_MODEL` | two free models | Comma-separated, tried in order |
| `DESCRIBE_DAILY_LIMIT` | 5 | AI descriptions a day for everyone together |
| `ALLOWED_ORIGINS` | localhost and the apps | Websites that may call the API |
| `VISITOR_HEADER` | `x-visitor-address` | Header holding the visitor's address. It must be one your proxy sets and visitors cannot forge. |
| `REPLAY_WORKERS` | 1 | Laps checked at the same time. Use one for each processor core. |
| `REPLAY_QUEUE` | 8 | Laps that may wait to be checked |
| `SAMPLE_LAPS` | 0, or 1 in Compose | Adds laps driven by the computer, marked as samples |
| `PORT` | 8080 | Port to listen on |

The API also serves `/healthz` and `/metrics`.

## Limitations

- It is an arcade game. The cars are simple models, never leave the ground and take no damage.
- The free server sleeps. The first board after a quiet spell can take up to a minute; racing does not wait for it.
- A lap that passes the check is possible, but a program could have driven it.
- The rivals were measured against simulated drivers, not people.
- Frame rate has not been measured on a physical phone yet.
- The iOS app is built and tested on a simulator, but is not in the App Store.

## Privacy

No accounts, cookies, ads or visitor analytics. Addresses and descriptions are never logged. A random key on your device owns your laps, the server keeps only a hash of it, and **Delete my laps** removes them. Descriptions that need AI go to a provider that says it does not collect prompts.

## Credits

Built by Sagar Neeli: [GitHub](https://github.com/sagarneeli) · [LinkedIn](https://www.linkedin.com/in/sagarneeli/)

Code is under the [MIT License](LICENSE). The car is based on "Car Concept" by Eric Chadwick, Darmstadt Graphics Group (CC BY 4.0), changed. Its source and the other pictures and models are listed in [CREDITS](web/src/art/CREDITS.md).
