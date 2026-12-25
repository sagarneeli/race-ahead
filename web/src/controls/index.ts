/** What the driver asks for. Steering goes from -1 (left) to 1 (right). */
export type Controls = { steer: number; gas: number; brake: number; drift: boolean; reset: boolean; nitro: boolean };

export interface Source {
  /** Called once for each step of the race. */
  read(): Controls | null;
  stop(): void;
}

export const NOTHING: Controls = { steer: 0, gas: 0, brake: 0, drift: false, reset: false, nitro: false };

/** The strongest of everything that is pressed. */
export function combine(all: (Controls | null)[]): Controls {
  return all.reduce<Controls>((a, b) => {
    if (!b) return a;
    return {
      steer: Math.abs(b.steer) > Math.abs(a.steer) ? b.steer : a.steer,
      gas: Math.max(a.gas, b.gas),
      brake: Math.max(a.brake, b.brake),
      drift: a.drift || b.drift,
      reset: a.reset || b.reset,
      nitro: a.nitro || b.nitro,
    };
  }, NOTHING);
}
