const BASE: string | undefined = import.meta.env.VITE_API_URL;
/** The free server sleeps when nobody plays, and takes up to a minute to wake. */
const LONGEST = 75_000;
const SLOW = 3000;

/** The server's own word for what went wrong, or "offline" when it was not reached. */
export class Refusal extends Error {
  constructor(readonly reason: string, readonly wait = 0) {
    super(reason);
  }
  /** Whether the same request may work later. */
  get passes() {
    return ["offline", "too_many", "busy", "unavailable", "internal"].includes(this.reason);
  }
}

/** `slow` is called once if the answer takes a while. */
export async function ask(path: string, init: RequestInit = {}, slow?: () => void) {
  // Empty means that the server shares this page's address.
  if (BASE === undefined) throw new Refusal("offline");
  const timer = slow && setTimeout(slow, SLOW);
  try {
    const signal = AbortSignal.any([AbortSignal.timeout(LONGEST), ...(init.signal ? [init.signal] : [])]);
    const reply = await fetch(BASE + path, { ...init, signal });
    if (reply.ok) return reply;
    const said = await reply.json().catch(() => ({}));
    throw new Refusal(typeof said.reason === "string" ? said.reason : reply.status >= 500 ? "unavailable" : "internal", Number(reply.headers.get("retry-after")) || 0);
  } catch (e) {
    throw e instanceof Refusal ? e : new Refusal("offline");
  } finally {
    clearTimeout(timer);
  }
}

export type BoardLap = { id: string; name: string; car: number; ms: number; sectors: number[]; at: number; sample: boolean };
export type Board = { closes: number | null; laps: BoardLap[] };

export const askBoard = async (code: string, signal: AbortSignal, slow: () => void) => (await (await ask("/v1/boards/" + code, { signal }, slow)).json()) as Board;
