export const COLORS = ["#c01204", "#d08c00", "#063f7c", "#b9bdc2", "#07482e", "#2c1458"];

/** Each kind of car has its own color. The rival that had it takes red. */
export function carColors(kind: number) {
  const all = [...COLORS];
  [all[0], all[kind]] = [all[kind], all[0]];
  return all;
}
