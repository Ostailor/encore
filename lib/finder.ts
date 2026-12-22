import type { Seat } from "./types";
// Group by physical row; holes in the availability bitmap break a run.
export function contiguous(available: Seat[], count: number, price: number) {
  const rows = new Map<string, Seat[]>();
  for (const seat of available) {
    if (price && seat.price !== price) continue;
    const key = JSON.stringify([seat.section, seat.row]);
    const row = rows.get(key) ?? [];
    row.push(seat);
    rows.set(key, row);
  }
  const groups: Seat[][] = [];
  for (const row of rows.values()) {
    row.sort((a, b) => a.number - b.number);
    for (let i = 0; i <= row.length - count; i++) {
      if (row[i + count - 1].number - row[i].number === count - 1)
        groups.push(row.slice(i, i + count));
    }
  }
  // Prefer a central view and a short distance to the stage.
  const score = (group: Seat[]) =>
    group[0].y +
    Math.abs((group[0].x + group[group.length - 1].x) / 2 - 380) * 0.72;
  return groups.sort((a, b) => score(a) - score(b) || a[0].price - b[0].price);
}
