import { gear } from "./ui/gauge";

type Place = { x: number; z: number; heading: number; speed: number };
export type Moment = {
  me: Place & { slide: number };
  rivals: Place[];
  gas: number;
  brake: number;
  offRoad: boolean;
  boost: boolean;
};

/** How much the tires complain, 0 to 1. */
export function skid(c: { slide: number; brake: number; speed: number }) {
  if (c.speed < 3) return 0;
  const sliding = Math.min(1, Math.max(0, (Math.abs(c.slide) - 1.5) / 5));
  return Math.max(sliding, c.brake > 0.85 ? Math.min(0.35, c.speed / 80) : 0);
}

/** The two nearest rivals: how loud, and how far to the left or right. */
export function heard(me: Place, rivals: Place[]) {
  return rivals
    .map((r) => {
      const [dx, dz] = [r.x - me.x, r.z - me.z];
      const away = Math.hypot(dx, dz);
      const right = dz * Math.cos(me.heading) - dx * Math.sin(me.heading);
      return { speed: r.speed, loud: 1 / (1 + (away / 9) ** 2), pan: (right / Math.max(away, 3)) * 0.8 };
    })
    .sort((a, b) => b.loud - a.loud)
    .slice(0, 2);
}

/** Ending a race stops whatever the sound was still waiting for. */
const cut = () => {};

/** Every sound is made here from tones and noise: there are no recordings.
 *  Make one only after a tap, or browsers keep it silent. */
export class Sound {
  readonly ctx = new AudioContext();
  /** Everything passes here, so this is also where it can be measured. */
  readonly out = this.ctx.createGain();
  private noise = this.makeNoise();
  private engines: ReturnType<Sound["engine"]>[];
  private tires = this.hiss("bandpass", 1050, 5);
  private rumble = this.hiss("lowpass", 170, 1);
  private wind = this.hiss("bandpass", 500, 0.6);
  private spray = this.hiss("highpass", 2600, 0.5);
  private rain = this.hiss("bandpass", 5200, 0.4);
  private jet = this.hiss("bandpass", 700, 0.9);
  private lastHit = -1;

  constructor(private wet: number, on: boolean) {
    const limit = this.ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    this.out.gain.value = on ? 0.8 : 0;
    this.out.connect(limit).connect(this.ctx.destination);
    this.engines = [this.engine(1), this.engine(2), this.engine(3)];
    this.rain.gain.gain.value = wet === 1 ? 0.035 : 0;
    this.ctx.resume().catch(cut);
  }

  set on(v: boolean) {
    this.out.gain.setTargetAtTime(v ? 0.8 : 0, this.ctx.currentTime, 0.04);
  }

  /** Silent while the race is paused. */
  hold(still: boolean) {
    (still ? this.ctx.suspend() : this.ctx.resume()).catch(cut);
  }

  private makeNoise() {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  private hiss(type: BiquadFilterType, hz: number, q: number) {
    const from = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true });
    const filter = new BiquadFilterNode(this.ctx, { type, frequency: hz, Q: q });
    const gain = new GainNode(this.ctx, { gain: 0 });
    from.connect(filter).connect(gain).connect(this.out);
    from.start(0, Math.random() * 2);
    return { filter, gain };
  }

  /** Eight cylinders. One turn of the wave is a whole engine cycle, so its
   *  eighth overtone is the firing beat and the ones between give the growl. */
  private engine(voice: number) {
    const parts = 48;
    const [a, b] = [new Float32Array(parts), new Float32Array(parts)];
    for (let k = 1; k < parts; k++) {
      const size = (k % 8 === 0 ? 1 : k % 4 === 0 ? 0.55 : k % 2 === 0 ? 0.2 : 0.09) / Math.sqrt(k / 4 + 1);
      const turn = Math.sin(k * 12.9898 * voice) * 43758.5453;
      a[k] = size * Math.cos(turn);
      b[k] = size * Math.sin(turn);
    }
    const tone = new OscillatorNode(this.ctx, { type: "custom", periodicWave: this.ctx.createPeriodicWave(a, b), frequency: 8 });
    const curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.2));
    const rough = new WaveShaperNode(this.ctx, { curve });
    const filter = new BiquadFilterNode(this.ctx, { type: "lowpass", frequency: 500, Q: 0.8 });
    const gain = new GainNode(this.ctx, { gain: 0 });
    const pan = new StereoPannerNode(this.ctx);
    tone.connect(rough).connect(filter).connect(gain).connect(pan).connect(this.out);
    tone.start();
    return { tone, filter, gain, pan };
  }

  /** Once for each picture. */
  update({ me, rivals, gas, brake, offRoad, boost }: Moment) {
    const now = this.ctx.currentTime;
    const to = (p: AudioParam, v: number, slow = 0.05) => p.setTargetAtTime(v, now, slow);
    const drive = (e: ReturnType<Sound["engine"]>, speed: number, push: number, loud: number, pan: number) => {
      const { revs } = gear(speed * 3.6);
      to(e.tone.frequency, (900 + revs * 6300) / 120, 0.045);
      to(e.filter.frequency, 350 + revs * 1500 + push * 2200, 0.06);
      to(e.gain.gain, loud * (0.5 + 0.5 * push), 0.06);
      to(e.pan.pan, pan);
    };
    drive(this.engines[0], me.speed, gas, 0.3, 0);
    const near = heard(me, rivals);
    this.engines.slice(1).forEach((e, i) => drive(e, near[i]?.speed ?? 0, 0.6, (near[i]?.loud ?? 0) * 0.2, near[i]?.pan ?? 0));

    // Nitro starts with a rush and climbs while it burns.
    to(this.jet.gain.gain, boost ? 0.55 : 0, boost ? 0.04 : 0.15);
    to(this.jet.filter.frequency, boost ? 2300 : 600, boost ? 0.7 : 0.1);

    const fast = Math.min(1, me.speed / 58);
    const slip = offRoad ? 0 : skid({ slide: me.slide, brake, speed: me.speed });
    // Wet tires hiss where dry ones squeal.
    to(this.tires.gain.gain, slip * 0.34 * (1 - 0.7 * this.wet));
    to(this.tires.filter.frequency, 850 + 350 * slip + 150 * fast);
    to(this.spray.gain.gain, this.wet * (0.09 * fast + 0.08 * slip));
    to(this.rumble.gain.gain, offRoad ? Math.min(1, me.speed / 18) * 0.9 : fast * 0.16);
    to(this.wind.gain.gain, fast * fast * 0.13);
    to(this.wind.filter.frequency, 350 + 500 * fast);
  }

  /** A knock against a car or a rail. `hard` is 0 to 1. */
  hit(hard: number) {
    const now = this.ctx.currentTime;
    if (now - this.lastHit < 0.12) return;
    this.lastHit = now;
    this.burst(300, 0.18, 0.5 + 0.7 * hard);
    this.burst(2100, 0.1, 0.12 + 0.2 * hard);
  }

  private burst(hz: number, long: number, loud: number) {
    const now = this.ctx.currentTime;
    const from = new AudioBufferSourceNode(this.ctx, { buffer: this.noise });
    const filter = new BiquadFilterNode(this.ctx, { type: "bandpass", frequency: hz, Q: 1.2 });
    const gain = new GainNode(this.ctx, { gain: loud });
    gain.gain.exponentialRampToValueAtTime(0.001, now + long);
    from.connect(filter).connect(gain).connect(this.out);
    from.start(now, Math.random(), long);
  }

  /** The countdown, a finished lap and the finish. */
  beep(hz: number, long = 0.16, after = 0) {
    const at = this.ctx.currentTime + after;
    const tone = new OscillatorNode(this.ctx, { type: "triangle", frequency: hz });
    const gain = new GainNode(this.ctx, { gain: 0 });
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
    tone.connect(gain).connect(this.out);
    tone.start(at);
    tone.stop(at + long);
  }

  /** Lets the last notes ring, then stops for good. */
  end() {
    for (const n of [...this.engines, this.tires, this.rumble, this.wind, this.spray, this.rain, this.jet]) n.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35);
    setTimeout(() => this.ctx.close().catch(cut), 2500);
  }
}
