---
name: Race Ahead
description: A realistic road with a few dark, clear instruments over it, and plain sheets in the player's theme.
colors:
  signal-orange: "#ff5a2e"
  signal-orange-hover: "#ff7852"
  on-orange: "#190500"
  title-orange-day: "#c2350c"
  title-orange-night: "#ff6b42"
  nitro-blue: "#4cc9ff"
  sheet-day: "#f2f4f5"
  field-day: "#ffffff"
  ink-day: "#141b21"
  soft-ink-day: "#4b5761"
  edge-day: "#8b98a2"
  sheet-night: "#0e1317"
  field-night: "#1b2228"
  ink-night: "#f2f5f7"
  soft-ink-night: "#aeb9c2"
  edge-night: "#64717c"
  road-panel: "rgb(10 14 18 / 0.8)"
  road-ink: "#f5f8fa"
  road-soft-ink: "#ccd5dc"
typography:
  display:
    fontFamily: "Saira Variable, system-ui, sans-serif"
    fontSize: "clamp(42px, 13vh, 92px)"
    fontWeight: 850
    lineHeight: 0.86
  figure:
    fontFamily: "Saira Variable, system-ui, sans-serif"
    fontSize: "clamp(42px, 9.6vh, 66px)"
    fontWeight: 800
    fontFeature: "tnum"
  title:
    fontFamily: "Saira Variable, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
  body:
    fontFamily: "Saira Variable, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  control: "8px"
  sheet: "14px"
---

# Design

## Overview

The race is the picture. Everything else is either an instrument over the road or a sheet the player opens. The values live in `web/src/theme.css`; later screens use those names and add none of their own without a reason.

## Colors

- **Signal orange** marks the one main action on a sheet, the speed dial and the finish line. It is not used for decoration.
- **Nitro blue** belongs to nitro alone.
- **Instruments are dark in both themes**, because snow and night can both be behind them. Their text passes AA over pure white and pure black.
- **Sheets follow the theme.** The dark theme also races built-in daytime tracks at night. A track that sets another time, or one the player made, keeps its own.

## Typography

One family, Saira, whose width does the work: narrow and heavy for the title, place and speed, normal for everything else. Numbers that change are tabular, so they never shift.

## Elevation

Sheets have one soft shadow and a hairline edge. Instruments have neither.

## Components

- **Plate:** a dark panel behind race numbers.
- **Round switch:** 46 px, over the road. Off is struck through as well as dimmed.
- **Pads:** Brake is the largest, then Drift, Nitro and Back to the road. The ring round Nitro is what is left in the tank.
- **Sheet:** pause, result and short messages. One main button, then others.
- **Menu:** a panel beside the moving car; on tall screens it is a sheet under it. Race now is the one orange button on it.
- **Choice cards:** tracks and cars. The chosen one swaps ink and paper, so color is not the only sign.
- **Row of choices:** weather, rival level, tilt strength. Same rule as the cards, 46 px high. Settings from 1 to 5 say what each end means.
- **Key buttons:** the action, then its key. While one waits for a key it says so.
- **Pages to read:** privacy and results stand without the game, at most 66 characters wide.
- **Charts:** blue for adaptive rivals, orange for fixed ones, in both themes. Every bar has its number, both charts share one scale, and a table follows.
- **Text buttons:** underlined words for places to go next, 44 px high.
- **Leaderboard rows:** rank, name, car, time, and a ghost button. The player's own row has a filled background and says "You".
- **Ghost:** a pale blue car that can be seen through, without a shadow. The same blue marks it on the map.
- **Count:** three seconds before a paused race goes on.

## Do's and Don'ts

- Do say what happened and what to do next in server messages; never show a reason code.
- Do keep the middle of the screen free while racing.
- Do put less-used controls in the pause sheet on touch screens.
- Don't put text straight on the scene; give it a plate.
- Don't add motion that reduced motion does not remove.
