import { Icon } from "./icons";

const PADS = [
  { id: "drift", name: "Drift" },
  { id: "nitro", name: "Nitro" },
  { id: "brake", name: "Brake" },
] as const;

/** Buttons for thumbs. The controls listen to them directly. */
export const Pads = ({ hidden }: { hidden: boolean }) => (
  <div id="pads" className="on-road" hidden={hidden}>
    <button id="reset" aria-label="Back to the road"><Icon name="reset" /></button>
    {PADS.map(({ id, name }) => <button key={id} id={id}><Icon name={id} />{name}</button>)}
  </div>
);
