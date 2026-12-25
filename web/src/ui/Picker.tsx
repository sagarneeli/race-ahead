import { useEffect, useRef } from "react";
import { trackPoints } from "../engine/game";
import { readPoints } from "../scene/points";
import { trackMap } from "./map";
import { about, CARS, type Track } from "./tracks";

export function Map({ code }: { code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current!.clientWidth) trackMap(canvas.current!, readPoints(trackPoints(code)), 5);
  }, [code]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

export const TrackPicker = ({ tracks, chosen, onPick }: { tracks: Track[]; chosen: Track; onPick(track: Track): void }) => (
  <fieldset className="tracks">
    <legend>Track</legend>
    {tracks.map((t) => (
      <label key={t.key}>
        <input type="radio" name="track" checked={t.key === chosen.key} onChange={() => onPick(t)} />
        <Map code={t.code} />
        <span><b>{t.name}</b> <small>{about(t)}</small></span>
      </label>
    ))}
  </fieldset>
);

export const CarPicker = ({ chosen, onPick }: { chosen: number; onPick(car: number): void }) => (
  <fieldset className="cars">
    <legend>Car</legend>
    {CARS.map(({ name, feel }, i) => (
      <label key={name}>
        <input type="radio" name="car" checked={i === chosen} onChange={() => onPick(i)} />
        <span><b>{name}</b> <small>{feel}</small></span>
      </label>
    ))}
  </fieldset>
);
