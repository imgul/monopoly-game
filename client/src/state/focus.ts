/**
 * The camera (docs/07 §12.2).
 *
 * On a phone the board cannot be read at a glance: 40 tiles inside 390 px leaves a name at six
 * pixels. So the board is a *map you are standing on* — it fits the screen when nothing is happening,
 * and leans in on the tile that just mattered. This module is the arithmetic for that, kept pure so it
 * can be tested without a browser (jsdom has no layout, and a camera bug is invisible in a unit test
 * that reads `getBoundingClientRect`).
 *
 * The transform is `translate(tx, ty) scale(s)` with origin at the top-left of the board. Tile centres
 * are derived from `cellFor`, so the camera and the grid can never disagree about where a tile is.
 */

import { cellFor } from './board-layout.ts';

/** Grid is 11 × 11; tile centres are the middle of each cell. */
const N = 11;

export interface Camera {
  /** CSS pixels of translation, applied before scaling */
  tx: number;
  ty: number;
  /** 1 = fitted, > 1 = zoomed in */
  scale: number;
}

export interface FocusGeometry {
  /** the board's own size in CSS pixels (it is square, so one number) */
  boardSize: number;
  /** the window the board is shown in */
  viewW: number;
  viewH: number;
  /** the smallest comfortable tile width at 1×; drives how far in we are allowed to go */
  minTilePx?: number;
  /** hard cap on zoom, so a large phone does not end up in single-tile close-up */
  maxScale?: number;
}

export const FITTED: Camera = { tx: 0, ty: 0, scale: 1 };

/** Centre of tile `idx` in board-local pixels. */
export function cellCentre(idx: number, boardSize: number): { x: number; y: number } {
  const { col, row } = cellFor(idx);
  const cell = boardSize / N;
  return { x: (col - 0.5) * cell, y: (row - 0.5) * cell };
}

/**
 * How far in the camera may go. Enough that a tile clears `minTilePx`, but never more than
 * `maxScale` — beyond that a phone shows one tile and loses the context that makes the board legible
 * in the first place.
 */
export function maxScaleFor(g: FocusGeometry): number {
  const minTilePx = g.minTilePx ?? 56;
  const maxScale = g.maxScale ?? 2.4;
  const tileAtOne = g.boardSize / N;
  if (tileAtOne <= 0) return 1;
  return Math.max(1, Math.min(maxScale, minTilePx / tileAtOne));
}

/**
 * Clamp a camera so the board always covers its window. A board smaller than the window is centred
 * instead of pinned to a corner — the difference between "a map" and "a bug".
 */
export function clampCamera(cam: Camera, g: FocusGeometry): Camera {
  const s = Math.max(1, Math.min(maxScaleFor(g), cam.scale));
  const scaled = g.boardSize * s;

  const axis = (want: number, view: number): number => {
    if (scaled <= view) return (view - scaled) / 2;
    return Math.min(0, Math.max(view - scaled, want));
  };

  return { tx: axis(cam.tx, g.viewW), ty: axis(cam.ty, g.viewH), scale: s };
}

/**
 * Point the camera at one tile: the tile's centre lands in the middle of the window, as far in as
 * `maxScaleFor` allows, then clamped so no empty space shows.
 */
export function focusOn(idx: number, g: FocusGeometry): Camera {
  const s = maxScaleFor(g);
  const c = cellCentre(idx, g.boardSize);
  return clampCamera({ tx: g.viewW / 2 - s * c.x, ty: g.viewH / 2 - s * c.y, scale: s }, g);
}

/**
 * Is the camera worth having? Only on a screen too small to read the whole board, which is exactly
 * the case where a tile is narrower than `minTilePx` at 1×.
 */
export function wantsFocus(g: FocusGeometry): boolean {
  const tileAtOne = g.boardSize / N;
  return tileAtOne > 0 && tileAtOne < (g.minTilePx ?? 56) && g.boardSize > 0;
}

/** Interpolate two cameras, so the move is a lean rather than a jump. */
export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  const k = Math.max(0, Math.min(1, t));
  return {
    tx: a.tx + (b.tx - a.tx) * k,
    ty: a.ty + (b.ty - a.ty) * k,
    scale: a.scale + (b.scale - a.scale) * k,
  };
}

/** The CSS value for a camera. Rounded to 0.1px: sub-pixel drift makes text shimmer. */
export function cameraCss(cam: Camera): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  return `translate3d(${r(cam.tx)}px, ${r(cam.ty)}px, 0) scale(${r(cam.scale)})`;
}

/**
 * Which tile the camera should hold, if any. The rule is "show me what just happened, and otherwise
 * show me my own piece": a landed tile outranks the actor, the actor outranks the viewer.
 */
export function cameraTarget(input: {
  landedTile: number | null;
  actorPos: number | null;
  viewerPos: number | null;
}): number | null {
  if (input.landedTile !== null) return input.landedTile;
  if (input.actorPos !== null) return input.actorPos;
  return input.viewerPos;
}
