import assert from "node:assert/strict";
import { contiguous } from "../lib/finder";
import { layout, expand } from "../db/layout";

const plan = expand(layout(89));
const row = plan.filter((s) => s.row === "A" && s.section === "Pit Center");
assert.equal(row.length, 10);
// Exhaust every 10-seat availability bitmap, using a separate string oracle.
for (let mask = 0; mask < 1024; mask++) {
  const bitmap = mask.toString(2).padStart(10, "0");
  const available = row.filter((_, i) => bitmap[i] === "1").reverse();
  for (let size = 1; size <= 6; size++) {
    const expected = row.flatMap((_, i) =>
      bitmap.slice(i, i + size) === "1".repeat(size) ? [i + 1] : [],
    );
    const groups = contiguous(available, size, 0);
    for (const g of groups)
      assert.deepEqual(
        g.map((s) => s.number),
        Array.from({ length: size }, (_, i) => g[0].number + i),
      );
    assert.deepEqual(
      groups.map((g) => g[0].number).sort((a, b) => a - b),
      expected,
    );
  }
}
for (const price of [89, 134, 189])
  for (const group of contiguous(plan, 4, price)) {
    assert(
      group.every(
        (s) =>
          s.price === price &&
          s.section === group[0].section &&
          s.row === group[0].row,
      ),
    );
  }
assert.equal(contiguous(plan, 2, 500).length, 0);
console.log(
  "✓ All 6,144 party/availability combinations, section boundaries and price tiers",
);
