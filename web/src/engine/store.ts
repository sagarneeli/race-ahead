/** Values that the storage refused. They are newer than what it holds. */
const memory = new Map<string, string>();
const name = (key: string) => "race-ahead-" + key;

/** What the game keeps on this device. If storage is blocked it lasts for the visit. */
export function load<T>(key: string, usual: T): T {
  try {
    const text = memory.get(key) ?? localStorage.getItem(name(key));
    return text === null ? usual : (JSON.parse(text) as T);
  } catch {
    return usual;
  }
}

export function save(key: string, value: unknown) {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(name(key), text);
    memory.delete(key);
  } catch {
    memory.set(key, text);
  }
}

export const toText = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
export const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
