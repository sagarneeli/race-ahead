export type FrameReport = { seconds: number; late: number; workP95: number; quality: number };

/** Longer than this between two pictures and the eye sees a hitch. */
const LATE = 25;

/** Records how evenly pictures arrive and how much work each one takes. */
export class Frames {
  private last: number | undefined;
  private gaps: number[] = [];
  private work: number[] = [];

  add(time: number, work: number) {
    if (this.last !== undefined) this.gaps.push(time - this.last);
    this.last = time;
    this.work.push(work);
  }

  /** After a pause, the next picture starts a new stretch. */
  skip() {
    this.last = undefined;
  }

  /** The share of late pictures among the newest `count`. */
  recentLate(count: number, late = LATE) {
    const recent = this.gaps.slice(-count);
    return recent.length < count ? 0 : recent.filter((g) => g > late).length / count;
  }

  report(quality: number): FrameReport {
    const work = [...this.work].sort((a, b) => a - b);
    return {
      seconds: this.gaps.reduce((a, b) => a + b, 0) / 1000,
      late: this.gaps.filter((g) => g > LATE).length / Math.max(1, this.gaps.length),
      workP95: work[Math.min(work.length - 1, Math.floor(work.length * 0.95))] ?? 0,
      quality,
    };
  }
}
