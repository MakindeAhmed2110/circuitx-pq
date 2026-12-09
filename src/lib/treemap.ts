/** Squarified treemap (Bruls et al.) — packs weighted items into a rectangle. */

export interface TreemapItem {
  id: string;
  weight: number;
}

export interface TreemapRect<T extends TreemapItem> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], length: number): number {
  if (!row.length || length <= 0) return Infinity;
  const sum = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  const s2 = sum * sum;
  const l2 = length * length;
  return Math.max((l2 * max) / s2, s2 / (l2 * min));
}

function layoutRow(
  row: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  horizontal: boolean,
): { x: number; y: number; w: number; h: number }[] {
  const sum = row.reduce((a, b) => a + b, 0);
  if (sum <= 0) return row.map(() => ({ x, y, w: 0, h: 0 }));
  let offset = 0;
  return row.map((value) => {
    if (horizontal) {
      const height = (value / sum) * h;
      const rect = { x, y: y + offset, w, h: height };
      offset += height;
      return rect;
    }
    const width = (value / sum) * w;
    const rect = { x: x + offset, y, w: width, h };
    offset += width;
    return rect;
  });
}

/**
 * Pack `items` into `[0,0]–[width,height]`. Weights must be positive.
 * Returns normalized rects in the same order as filtered positive-weight items.
 */
export function squarify<T extends TreemapItem>(
  items: T[],
  width: number,
  height: number,
): TreemapRect<T>[] {
  const usable = items.filter((item) => item.weight > 0);
  if (!usable.length || width <= 0 || height <= 0) return [];

  const total = usable.reduce((sum, item) => sum + item.weight, 0);
  const scaled = usable.map((item) => (item.weight / total) * width * height);

  const result: TreemapRect<T>[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let i = 0;
  let itemIndex = 0;

  while (i < scaled.length) {
    const horizontal = w >= h;
    const length = horizontal ? h : w;
    const row: number[] = [];
    let worstPrev = Infinity;

    while (i < scaled.length) {
      const next = [...row, scaled[i]!];
      const worstNext = worst(next, length);
      if (row.length && worstNext > worstPrev) break;
      row.push(scaled[i]!);
      worstPrev = worstNext;
      i += 1;
    }

    const rowSum = row.reduce((a, b) => a + b, 0);
    const thickness = length > 0 ? rowSum / length : 0;
    const rects = layoutRow(row, x, y, horizontal ? thickness : w, horizontal ? h : thickness, horizontal);

    for (let r = 0; r < row.length; r++) {
      const item = usable[itemIndex++]!;
      const rect = rects[r]!;
      result.push({ item, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    }

    if (horizontal) {
      x += thickness;
      w -= thickness;
    } else {
      y += thickness;
      h -= thickness;
    }
  }

  return result;
}
