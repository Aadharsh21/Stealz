// Geometry for the price rail: where each listing's dot sits, and which amounts the handles
// stand for. Pure math, easy to test.

export interface RailScale {
  min: number;
  max: number;
  /** Amount to position, 0 to 1. */
  at: (amount: number) => number;
  /** Position back to an amount. */
  amount: (at: number) => number;
}

/** Even spacing normally; a log scale when one listing costs many times another. */
export function railScale(totals: number[]): RailScale {
  const min = Math.min(...totals);
  const max = Math.max(...totals);
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  if (max <= min) return { min, max, at: () => 0.5, amount: () => min };
  if (min > 0 && max / min > 5) {
    const lo = Math.log(min);
    const span = Math.log(max) - lo;
    return { min, max, at: (a) => clamp((Math.log(Math.max(a, 0.01)) - lo) / span), amount: (t) => Math.exp(lo + clamp(t) * span) };
  }
  return { min, max, at: (a) => clamp((a - min) / (max - min)), amount: (t) => min + clamp(t) * (max - min) };
}

export interface Dot {
  id: string;
  x: number;
  y: number;
}

/**
 * Stacks dots upward from the rail so none overlap: each takes the lowest free spot at its
 * price. Past `height` they share the top row instead of growing out of the panel.
 */
export function stackDots(items: { id: string; at: number }[], width: number, height: number, radius: number): Dot[] {
  return stack(items, width, height, radius).dots;
}

/** The largest of these dot sizes that fits every stack in the panel. */
export function fitDots(items: { id: string; at: number }[], width: number, height: number, sizes = [5.5, 4.5, 3.5]): { dots: Dot[]; radius: number } {
  for (const radius of sizes) {
    const { dots, overflow } = stack(items, width, height, radius);
    if (!overflow || radius === sizes[sizes.length - 1]) return { dots, radius };
  }
  return { dots: [], radius: sizes[0] };
}

function stack(items: { id: string; at: number }[], width: number, height: number, radius: number): { dots: Dot[]; overflow: boolean } {
  const step = radius * 2 + 2;
  const rows = Math.max(1, Math.floor(height / step));
  const lastX = Array.from({ length: rows }, () => -Infinity);
  const inner = Math.max(0, width - radius * 2);
  let overflow = false;
  const dots = [...items]
    .sort((a, b) => a.at - b.at)
    .map(({ id, at }) => {
      const x = radius + at * inner;
      let row = lastX.findIndex((last) => x - last >= step);
      if (row === -1) {
        overflow = true;
        row = lastX.indexOf(Math.min(...lastX));
      }
      lastX[row] = x;
      return { id, x, y: height - radius - row * step };
    });
  return { dots, overflow };
}

/** Rounds a dragged amount to a number someone would type: $437.20 becomes $435. */
export function niceAmount(amount: number, round: 'down' | 'up'): number {
  const step = amount >= 10000 ? 500 : amount >= 2000 ? 100 : amount >= 500 ? 25 : amount >= 100 ? 5 : 1;
  return (round === 'down' ? Math.floor(amount / step) : Math.ceil(amount / step)) * step;
}
