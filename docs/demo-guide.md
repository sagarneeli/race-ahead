# Demo guide

A two-minute tour of the [live game](https://race-ahead.vercel.app). No sign-up.

## Race (about a minute)

1. Open the game and press **Race now**. You are last of six on the grid.
2. Steer with the arrow keys or WASD, hold **Space** to drift and **Shift** for nitro. On a phone, drag on the left half to steer. Gas is always on.
3. Follow the coloured line. Green means go, yellow means lift, red means brake.
4. After the finish, read what your rivals changed in each sector to stay near you.

## Time trial and the board (30 seconds)

1. Choose **Time trial**. One lap from a rolling start counts.
2. Finish it. "Checked by the server" means the server drove your lap again and got the same time.
3. Open **Leaderboard**, pick another lap and race against its ghost. Laps marked as samples were driven by the computer.

## Make a track (20 seconds)

1. Open **Make a track** and type **rainy mountain hairpins at night**. These words are known, so no AI is used.
2. Change any setting, then race it. The link opens the same track for anyone.

## On a phone

Turn on **Steer by tilting** on the menu, hold the phone how you like, and race. The switch is also in the pause menu.

## Results

Open **How close the rivals race** for the 600 simulated races behind the claims, including where adapting did worse.

## Run it yourself

```bash
git clone https://github.com/sagarneeli/race-ahead.git
cd race-ahead
docker compose up --build --wait
```

Then open http://localhost:3000.
