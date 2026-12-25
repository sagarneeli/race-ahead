import type { CSSProperties } from "react";
import results from "../../../results/rivals.json";
import { Page } from "./Page";

type Row = (typeof results.rows)[number];
const KINDS = { adaptive: "Adaptive", medium: "Fixed, medium" };
const nameOf = (r: Row) => KINDS[r.rivals as keyof typeof KINDS];
const { rows } = results;
const players = [...new Set(rows.map((r) => r.player))];
const of = (player: string, rivals: string) => rows.find((r) => r.player === player && r.rivals === rivals)!;
const big = (s: string) => s[0].toUpperCase() + s.slice(1);
const list = new Intl.ListFormat("en");
/** Both charts share one scale, so their bars can be compared. */
const most = Math.max(...rows.map((r) => r.p90GapSeconds));
const largest = Math.max(...players.map((p) => of(p, "adaptive").medianGapSeconds));
const worse = players.filter((p) => of(p, "adaptive").p90GapSeconds > of(p, "medium").p90GapSeconds);

const Bars = ({ title, value }: { title: string; value(r: Row): number }) => (
  <figure>
    <figcaption>{title}</figcaption>
    {players.map((p) => (
      <div key={p} className="bars">
        <span>{big(p)}</span>
        <div>
          {["adaptive", "medium"].map((k) => {
            const r = of(p, k);
            return <p key={k} title={`${nameOf(r)} rivals, ${p} player: ${value(r).toFixed(2)} s over ${r.races} races`}><i data-kind={k} style={{ "--part": value(r) / most } as CSSProperties} />{value(r).toFixed(2)} s</p>;
          })}
        </div>
      </div>
    ))}
  </figure>
);

export const Results = () => (
  <Page title="How close the rivals race">
    <p>Adaptive rivals speed up or slow down after each sector to stay near you. To check that, a slow, an average and a fast simulated driver each raced {rows[0].races} times against them, and {rows[0].races} times against rivals at a fixed medium level. Each race was {results.laps} laps. No people took part.</p>
    <p>In a typical race the gap to the nearest rival at the finish was {largest.toFixed(2)} seconds or less with adaptive rivals.{worse.length > 0 && ` They are not always closer: for the ${list.format(worse)} driver, the widest tenth of races had larger gaps than with fixed rivals.`}</p>
    <p className="legend"><span><i data-kind="adaptive" />Adaptive rivals</span><span><i data-kind="medium" />Fixed, medium rivals</span></p>
    <div className="charts">
      <Bars title="Typical gap at the finish (median)" value={(r) => r.medianGapSeconds} />
      <Bars title="One race in ten had a wider gap than this" value={(r) => r.p90GapSeconds} />
    </div>
    <div className="wide" tabIndex={0} role="region" aria-label="All results">
      <table>
        <caption>All results, {rows[0].races} races in each row</caption>
        <thead><tr><th scope="col">Player</th><th scope="col">Rivals</th><th scope="col">Median gap, s</th><th scope="col">90th percentile gap, s</th><th scope="col">Races under 3 s</th><th scope="col">Median place</th><th scope="col">Lead changes a race</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.player + r.rivals}><th scope="row">{big(r.player)}</th><td>{nameOf(r)}</td><td>{r.medianGapSeconds.toFixed(2)}</td><td>{r.p90GapSeconds.toFixed(2)}</td><td>{r.underThreeSeconds}</td><td>{r.medianPlace}</td><td>{r.averageLeadChanges.toFixed(2)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  </Page>
);
