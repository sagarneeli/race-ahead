import { type ReactNode, useEffect, useRef } from "react";
import { Icon, type IconName } from "./icons";
import { Switches } from "./options";

export function Pause({ onResume, onAgain, onHome }: { onResume(): void; onAgain(): void; onHome(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="paused" onCancel={(e) => (e.preventDefault(), onResume())}>
      <h2 id="paused">Paused</h2>
      <button className="main" autoFocus onClick={onResume}>Resume</button>
      <div className="pair">
        <button className="other" onClick={onAgain}>Start again</button>
        <button className="other" onClick={onHome}>Home</button>
      </div>
      <Switches />
    </dialog>
  );
}

/** A short message over a race that cannot go on yet. */
export const Hint = ({ icon, children, action }: { icon?: IconName; children: ReactNode; action?: ReactNode }) => (
  <div className="hint">
    <div className="sheet" role="status">
      {icon && <Icon name={icon} />}
      <p>{children}</p>
      {action}
    </div>
  </div>
);
