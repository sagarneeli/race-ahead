const STEP = 1000 / 60;
const MOST_STEPS = 6;
const GAP = 500;

export type Beats = {
  /** One sixtieth of a second of the race. */
  step(): void;
  /** Draw, `between` 0 and 1 of the way from the last step to the next. */
  draw(between: number, time: number): void;
  /** The page stopped for a while, so the loop paused itself. */
  onGap(): void;
};

/** Runs the race at a steady 60 steps a second on any screen. */
export class Loop {
  paused = false;
  /** 1 is real time. */
  rate = 1;
  private last: number | undefined;
  private owed = 0;
  private nextDraw = 0;

  constructor(public on: Beats) {}

  frame(time: number) {
    if (this.paused) return;
    if (this.last === undefined) {
      this.last = time;
      this.nextDraw = time;
    }
    const passed = time - this.last;
    this.last = time;
    if (passed > GAP) {
      this.pause();
      this.on.onGap();
      return;
    }
    this.owed += passed * this.rate;
    let steps = 0;
    while (this.owed >= STEP - 0.01 && steps < MOST_STEPS) {
      this.on.step();
      this.owed -= STEP;
      steps++;
    }
    // A slow phone slows the race down rather than skipping ahead.
    if (steps === MOST_STEPS) this.owed = 0;
    if (time >= this.nextDraw - 2) {
      this.nextDraw = Math.max(this.nextDraw + STEP, time);
      this.on.draw(Math.min(1, Math.max(0, this.owed / STEP)), time);
    }
  }

  pause() {
    this.paused = true;
    this.last = undefined;
  }

  resume() {
    this.paused = false;
  }
}
