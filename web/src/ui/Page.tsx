import type { ReactNode } from "react";
import { useBack } from "../app";

/** A page to read, without the game behind it. */
export const Page = ({ title, children }: { title: string; children: ReactNode }) => {
  useBack(() => (location.assign("/"), true));
  return (
    <main className="page">
      <article>
        <a href="/">Back to the game</a>
        <h1>{title}</h1>
        {children}
      </article>
    </main>
  );
};
