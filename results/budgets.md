# Budgets

Measured on 2026-12-25 and 26 against `docker compose up` on an Apple silicon laptop that was also doing other work.

| Budget | Target | Measured | |
| --- | --- | --- | --- |
| Reading a board, p95 | under 100 ms | 3 ms | met |
| Checking and storing a lap, p95 | under 100 ms | 41 ms | met |
| First download | under 3 MB | 2.78 MB | met |
| Lighthouse accessibility | 95 | 100 | met |
| Lighthouse performance, desktop | none set | 97 | |
| Lighthouse performance, slowed-down phone | 90 | 69, median of 5 | **missed** |
| Frames on a real phone | under 1% late | not measured yet | open |

Lighthouse slows the processor to a quarter of its speed and counts the time that the page cannot answer.
Building the live 3D scene behind the menu takes most of it. The menu itself appears in under a second.

Run them again with `bench/load.sh`, `node bench/size.mjs` and `node bench/lighthouse.mjs`.
