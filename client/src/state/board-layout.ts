/**
 * Board geometry: where each of the 40 spaces sits in an 11 × 11 grid (docs/07 §3).
 *
 * This is pure data with no DOM, which is why it can be unit-tested. The layout is the classic
 * counter-clockwise ring: START is the bottom-right corner and play moves left along the bottom edge.
 */

export type Side = 'bottom' | 'left' | 'top' | 'right';

export interface Cell {
  /** 1-based grid column, left to right */
  col: number;
  /** 1-based grid row, top to bottom */
  row: number;
  /** which edge of the ring the space is on; drives band orientation and text alignment */
  side: Side;
  /** corners are drawn larger and are the only cells allowed to hold two lines of prose */
  corner: boolean;
}

const N = 11;

export const CORNER_INDICES = [0, 10, 20, 30] as const;

export function cellFor(idx: number): Cell {
  if (!Number.isInteger(idx) || idx < 0 || idx > 39) {
    throw new RangeError(`no board cell for index ${idx}`);
  }
  const corner = (CORNER_INDICES as readonly number[]).includes(idx);

  if (idx === 0) return { col: N, row: N, side: 'bottom', corner };
  if (idx === 10) return { col: 1, row: N, side: 'left', corner };
  if (idx === 20) return { col: 1, row: 1, side: 'top', corner };
  if (idx === 30) return { col: N, row: 1, side: 'right', corner };

  if (idx < 10) return { col: N - idx, row: N, side: 'bottom', corner };
  if (idx < 20) return { col: 1, row: N - (idx - 10), side: 'left', corner };
  if (idx < 30) return { col: 1 + (idx - 20), row: 1, side: 'top', corner };
  // The right column runs upward: 31 sits just above START at the bottom-right, 39 just under SUMMONS.
  return { col: N, row: N - (idx - 30), side: 'right', corner };
}

/** All 40 cells, in board order. */
export function allCells(): Cell[] {
  return Array.from({ length: 40 }, (_, i) => cellFor(i));
}

/**
 * Shortest forward distance from `from` to `to` around the ring, 0..39. Used for the token-travel
 * animation and for "how far to my next rent" hints.
 */
export function forwardDistance(from: number, to: number): number {
  return ((to - from) % 40 + 40) % 40;
}

/** The next `n` spaces from `from`, in travel order (used by the compact board's nearby list). */
export function nearby(from: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (from + i) % 40);
}
