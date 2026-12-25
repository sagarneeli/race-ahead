import { builtIn, dailyCode, trackPoints } from "../engine/game";
import { readCode, type Time } from "../scene/mood";

export type Track = { key: "today" | "shared" | "own" | "0" | "1" | "2"; name: string; code: string };
export const CARS = [
  { name: "Swift", feel: "Brakes best" },
  { name: "Heavy", feel: "Top speed" },
  { name: "Loose", feel: "Quick away" },
];
const WHEN = { day: "midday", dusk: "dusk", night: "night" };

export function everyTrack(): Track[] {
  const now = new Date();
  const today = dailyCode(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  const built = builtIn();
  return [
    { key: "today", name: "Today's track", code: today },
    ...(["0", "1", "2"] as const).map((key) => ({ key, name: built[+key * 2], code: built[+key * 2 + 1] })),
  ];
}

/** A track from its code, or nothing if the code is not one. */
export function trackOf(code: string, known = everyTrack()): Track | undefined {
  const same = known.find((t) => t.code.toLowerCase() === code.toLowerCase());
  if (same) return same;
  try {
    trackPoints(code);
    return { key: "shared", name: "Shared track", code };
  } catch {
    return;
  }
}

/** The dark theme races built-in daytime tracks by night. Others keep their time. */
export function hourOf({ key, code }: Track): Time {
  const { time } = readCode(code);
  return time === "day" && key >= "0" && key <= "2" && matchMedia("(prefers-color-scheme: dark)").matches ? "night" : time;
}

export function about(track: Track) {
  const km = ((trackPoints(track.code).length / 8) * 2) / 1000;
  return `${km.toFixed(1)} km, ${readCode(track.code).weather}, ${WHEN[hourOf(track)]}`;
}

/** The site's own address, which the phone apps do not have. */
const SITE: string = import.meta.env.VITE_SITE_URL ?? location.origin;
export const linkTo = (path: string) => SITE + path;
