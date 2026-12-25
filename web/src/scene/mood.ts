const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";

export type Place = "coast" | "forest" | "mountain";
export type Weather = "clear" | "rain" | "fog" | "snow";
export type Time = "day" | "dusk" | "night";

/** Place, weather and time sit in the first six bits of a track code. */
export function readCode(code: string): { place: Place; weather: Weather; time: Time } {
  const bits = LETTERS.indexOf(code[0].toLowerCase()) * 32 + LETTERS.indexOf(code[1].toLowerCase());
  return {
    place: (["coast", "forest", "mountain"] as const)[(bits >> 8) & 3],
    weather: (["clear", "rain", "fog", "snow"] as const)[(bits >> 6) & 3],
    time: (["day", "dusk", "night"] as const)[(bits >> 4) & 3],
  };
}

export type Mood = {
  sky: "clear" | "dusk" | "overcast";
  /** How bright the sky is, and the light it gives. */
  skyLight: number;
  tint: string;
  /** Extra light from the sky onto things, so that nights are dark above but not below. */
  fill: number;
  sun: { color: string; power: number };
  /** How thick the air is: 0.002 is clear. */
  haze: number;
  exposure: number;
  /** Headlights, 0 to 1. */
  lamps: number;
  wet: number;
  snow: number;
};

export function moodOf(code: string, hour?: Time): Mood {
  const { weather, time: own } = readCode(code);
  const time = hour ?? own;
  const grey = weather !== "clear";
  const light = { day: 1, dusk: 0.42, night: 0.05 }[time];
  return {
    sky: grey ? "overcast" : time === "day" ? "clear" : "dusk",
    skyLight: grey ? light * 0.8 : { day: 0.85, dusk: 1, night: 0.03 }[time],
    fill: time === "night" ? 11 : 1,
    tint: time === "night" ? "#8ba6e6" : grey && time === "dusk" ? "#b9cdee" : grey ? "#ffffff" : "#fff1e0",
    sun: {
      color: time === "night" ? "#9db8ff" : time === "dusk" ? "#ffb070" : "#fff0dc",
      power: grey ? light * 0.7 : { day: 4.2, dusk: 2.6, night: 0.8 }[time],
    },
    haze: { clear: 0.0014, rain: 0.0042, fog: 0.011, snow: 0.006 }[weather],
    exposure: { day: 1.12, dusk: 1.15, night: 1.9 }[time],
    lamps: time === "day" ? (grey ? 0.5 : 0) : 1,
    wet: weather === "rain" ? 1 : weather === "fog" ? 0.35 : 0,
    snow: weather === "snow" ? 1 : 0,
  };
}
