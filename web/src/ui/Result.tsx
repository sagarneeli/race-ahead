import { useState, useSyncExternalStore } from "react";
import { bestOn, type Ghost, keepBest } from "../engine/ghost";
import { type News, newsOf, queueLap, watchNews } from "../engine/outbox";
import type { Session } from "../engine/session";
import { QUALITY } from "../scene/quality";
import { lapTime } from "./gauge";
import { byTouch } from "./options";
import { linkTo } from "./tracks";

const both = new Intl.ListFormat("en");
const PLACES = ["", "first", "second", "third", "fourth", "fifth", "sixth"];
const CHANGES = [
  ["braked earlier", "braked later"],
  ["took slower lines", "took faster lines"],
  ["left more room", "defended harder"],
];

export type Done = {
  trial: boolean;
  code: string;
  title: string;
  ms: number;
  /** The best lap of a race, or the lap of a time trial. */
  sectors: number[];
  ghost?: Ghost;
  changes: string[];
  /** Set when rivals did not adapt. */
  level?: string;
  /** Driven with help that keeps a lap off the leaderboard. */
  eased: boolean;
  /** The lap's number in the outbox. */
  sent?: string;
  numbers: [string, string][];
};

/** Reads everything from a finished race once, and hands a time trial to the outbox. */
export function finished({ run, frames, quality, scene, eased }: Session): Done {
  const { code, car, ghost, rivals } = run.setup;
  const ends = run.splits();
  const laps = Array.from({ length: Math.floor(ends.length / 3) }, (_, lap) => [0, 1, 2].map((s) => ends[lap * 3 + s] - (ends[lap * 3 + s - 1] ?? 0)));
  const total = (lap: number[]) => lap.reduce((a, b) => a + b, 0);
  const sectors = laps.toSorted((a, b) => total(a) - total(b))[0] ?? [];
  const r = frames.report(quality?.level ?? 0);
  const info = scene?.renderer.info.render ?? { triangles: 0, calls: 0 };
  const done: Done = {
    trial: run.trial, code, ghost, sectors, ms: run.clock, changes: [], eased, level: ["easy", "medium", "hard"][rivals],
    title: run.place() === 1 ? "You won" : `You finished ${PLACES[run.place()]}`,
    numbers: [
      ["Late pictures (goal under 1%)", `${(r.late * 100).toFixed(2)}%`],
      ["Work per picture, p95 (goal 12 ms)", `${r.workP95.toFixed(1)} ms`],
      ["Effects level", `${QUALITY.length - r.quality} of ${QUALITY.length}`],
      ["Screen", `${innerWidth}×${innerHeight} at ${devicePixelRatio.toFixed(2)}`],
      ["Drawing", `${Math.round(info.triangles / 1000)}k triangles, ${info.calls} calls`],
    ],
  };
  if (run.trial) {
    const best = bestOn(code)?.ms ?? Infinity;
    done.title = done.ms < best && !eased ? `New best ${lapTime(done.ms)}` : lapTime(done.ms);
    if (!eased) {
      const lap = run.lap();
      keepBest(code, lap, car, done.ms, sectors);
      done.sent = queueLap(lap);
    }
  } else {
    const by = new Map<number, string[]>();
    for (const { after, what, harder } of run.changes()) by.set(after, [...(by.get(after) ?? []), CHANGES[what][+harder]]);
    done.changes = [...by].slice(-2).map(([after, did]) => `After sector ${((after - 1) % 3) + 1} of lap ${Math.ceil(after / 3)}, rivals ${both.format(did)}.`);
  }
  return done;
}

const KEPT: Record<string, string> = {
  offline: "The server could not be reached. Your lap is kept on this device and sent when you are back online.",
  busy: "The server is busy. Your lap is kept and sent again soon.",
  too_many: "That is a lot of laps at once. This one is kept and sent again in a while.",
};
const REFUSED: Record<string, string> = {
  malformed: "The server could not read this lap, so it is not ranked.",
  too_long: "Laps over five minutes are not ranked.",
  old_version: "This lap was driven in an earlier version of the game, so it is not ranked. Reload the page to update.",
  not_finished: "The server drove this lap again and it did not reach the finish, so it is not ranked.",
  closed: "The leaderboard for this day has closed. The lap stays as your best on this device.",
  name: "The server did not accept your name. Choose another name on the leaderboard, then drive again.",
};

function words(news: News | undefined) {
  switch (news?.kind) {
    case "done": {
      const time = `Checked by the server: ${lapTime(news.ms)}`;
      if (news.rank === null) return time + ". Only the listed tracks have a leaderboard.";
      return news.best < news.ms ? `${time}. Your best, ${lapTime(news.best)}, is in place ${news.rank}.` : `${time}, place ${news.rank}.${news.id ? "" : " The leaderboard keeps the best 200."}`;
    }
    case "waiting":
      return KEPT[news.reason] ?? KEPT.busy;
    case "refused":
      return REFUSED[news.reason] ?? "The server did not accept this lap, so it is not ranked.";
    case "waking":
      return "The server is waking up. You can go on, and the lap is sent by itself.";
    default:
      return "The server is checking your lap.";
  }
}

const against = (ms: number) => `${ms < 0 ? "−" : "+"}${(Math.abs(ms) / 1000).toFixed(2)}`;

type Props = { done: Done; onAgain(): void; onBoard(): void; onHome(): void };

export function Result({ done, onAgain, onBoard, onHome }: Props) {
  const { trial, ghost, sectors } = done;
  const news = useSyncExternalStore(watchNews, () => (done.sent ? newsOf(done.sent) : undefined));
  const [copied, setCopied] = useState("");
  const path = !trial ? `/t/${done.code}` : news?.kind === "done" && news.id ? `/c/${news.id}` : undefined;

  async function share() {
    const url = linkTo(path!);
    try {
      if (byTouch && navigator.share) await navigator.share({ title: "Race Ahead", text: trial ? "Beat my lap" : "Try this track", url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied("Link copied.");
      }
    } catch (e) {
      // Closing the share sheet is not a problem. Without a clipboard the link can be copied by hand.
      if ((e as Error).name !== "AbortError") setCopied(url);
    }
  }

  return (
    <section id="result" className="sheet" aria-labelledby="result-title">
      <div>
        <h2 id="result-title">{done.title}</h2>
        {trial && <p id="news" role="status">{done.eased ? "Steering help or slower speed was on, so this lap is not ranked and not kept as your best." : words(news)}</p>}
        <table>
          <caption>{trial ? (ghost ? `Against ${ghost.whose}` : "Your lap") : `Race time ${lapTime(done.ms)}. Your best lap:`}</caption>
          <tbody>
            {sectors.map((ms, i) => (
              <tr key={i}><th scope="row">Sector {i + 1}</th><td>{lapTime(ms)}</td>{ghost && <td>{against(ms - ghost.sectors[i])}</td>}</tr>
            ))}
            <tr className="sum"><th scope="row">Lap</th><td>{lapTime(sectors.reduce((a, b) => a + b, 0))}</td>{ghost && <td>{against(done.ms - ghost.ms)}</td>}</tr>
          </tbody>
        </table>
        {!trial && (done.level ? <p className="soft">Rivals drove at a fixed level: {done.level}.</p> : done.changes.length ? <ul>{done.changes.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="soft">Rivals kept the same pace all race.</p>)}
      </div>
      <div>
        <button className="main" autoFocus onClick={onAgain}>{trial ? "Drive again" : "Race again"}</button>
        <div className="more">
          <button onClick={onHome}>Home</button>
          <button onClick={onBoard}>Leaderboard</button>
          <button disabled={!path} onClick={() => void share()}>{trial ? "Challenge a friend" : "Share this track"}</button>
      </div>
      {copied && <p className="soft copied" role="status">{copied}</p>}
      <details>
        <summary>Frame numbers</summary>
        <dl>{done.numbers.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </details>
      </div>
    </section>
  );
}
