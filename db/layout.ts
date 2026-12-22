import type { Block, Seat } from "../lib/types";

export class InventoryError extends Error {}

export function layout(price: number): Block[] {
  return ["Pit", "Floor", "Balcony"].flatMap((level, i) =>
    ["Left", "Center", "Right"].map((side, j) => ({
      id: `s${i}${j}`,
      name: level + " " + side,
      x: [47, 277, 576][j],
      y: 115 + 129 * i,
      rows: 4,
      cols: j === 1 ? 10 : 7,
      price: price + [100, 45, 0][i],
    })),
  );
}
export function expand(blocks: Block[]): Seat[] {
  return blocks.flatMap(({ id, name, x, y, rows, cols, price }) =>
    Array.from({ length: rows * cols }, (_, i) => {
      const row = String.fromCharCode(65 + Math.floor(i / cols)),
        number = (i % cols) + 1;
      return {
        id: `${id}-${row}${number}`,
        section: name,
        row,
        number,
        price,
        x: x + 23 * (i % cols),
        y: y + 23 * Math.floor(i / cols),
        status: "available" as const,
      };
    }),
  );
}

function within(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max;
}

export function validatedLayout(blocks: Block[]): Block[] {
  if (!within(blocks.length, 1, 16))
    throw new InventoryError("Include 1 to 16 sections.");
  const ids = new Set<string>(),
    names = new Set<string>();
  return blocks.map(({ id, name, rows, cols, x, y, price }, i) => {
    if (
      typeof id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 24 ||
      ids.has(id) ||
      names.has(name.trim().toLowerCase())
    )
      throw new InventoryError("Each section needs a unique name and ID.");
    if (
      !within(rows, 1, 17) ||
      !within(cols, 1, 28) ||
      !within(price, 1, 10000) ||
      !within(x, 25, 735 - (cols - 1) * 23) ||
      !within(y, 94, 465 - (rows - 1) * 23)
    )
      throw new InventoryError(
        "Check the dimensions, position and price of each section.",
      );
    if (
      blocks
        .slice(0, i)
        .some(
          (b) =>
            x < b.x + b.cols * 23 &&
            x + cols * 23 > b.x &&
            y < b.y + (b.rows + 1) * 23 &&
            y + (rows + 1) * 23 > b.y,
        )
    )
      throw new InventoryError("Move overlapping sections apart.");
    ids.add(id);
    names.add(name.trim().toLowerCase());
    return { id, name: name.trim(), x, y, rows, cols, price };
  });
}
