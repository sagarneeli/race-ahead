# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

React 19, TypeScript and Vite for the screens; Three.js on WebGL for the race; the engine is Rust, compiled to WebAssembly for the game and natively for the server. Capacitor wraps the same build for Android and iOS. Decided in the approved design (docs/superpowers/specs/2026-12-24-race-ahead-design.md).

## Users

- **Players** who open a link or the app and want to be racing within seconds, on a phone, tablet or computer, without an account.
- **Engineers** who want to check the claims: laps replayed by the server, rivals that adapt, the same engine everywhere.

## Product Purpose

A short arcade race against five rivals who adapt to the player's pace, on built-in, daily and described tracks, with ghosts and leaderboards.

## Positioning

A leaderboard time is one the server got by replaying the player's inputs in the same engine. This shows that the lap is possible under the rules. It does not show that a person drove it, and the game never says so.

## Operating Context

Played in landscape with thumbs or tilt on phones, and with the keyboard on computers. Races are interrupted by calls, messages and turned phones, so every interruption keeps the race and counts back in. Works offline apart from boards and shared ghosts.

## Capabilities and Constraints

- Screens: race (this one is built first and approved by the owner), home, time trial, boards, custom tracks, settings.
- Helps: driving line, braking help and sound, each with its own switch.
- States with messages: loading, load failed, no 3D, 3D view lost, phone upright, paused, tilt refused, server asleep, offline.
- Budgets: under 1% of pictures later than 25 ms and work of 12 ms or less at p95 on the owner's phone; first download under 3 MB.
- No accounts, cookies, ads or visitor analytics.

## Brand Commitments

The name is Race Ahead. Modern and realistic, by the owner's decision of 2026-12-24. Controls are drawn for the game, never browser defaults. The car model's credit stays on the start screen and in the README.

## Evidence on Hand

`results/rivals.json` for adaptive rivals, the native and WebAssembly parity test, and k6 results for the server. No player numbers or reviews exist; do not invent any.

## Product Principles

1. The road comes first: nothing covers the next corner.
2. An interruption never costs the player the race.
3. Rivals adapt by driving better or worse, never with extra speed or grip.
4. Honest numbers, including the ones that did not improve.

## Accessibility & Inclusion

WCAG AA in both themes. Menus work with a keyboard and a screen reader. Reduced motion removes camera shake, speed blur and the lean into turns. No state is shown by color alone.
