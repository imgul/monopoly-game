/** Small, dependency-free helpers shared by the engine modules. */

import type { GameState, Player, PlayerId, Tile, TileIndex } from './types.ts';

/** Array access that narrows away `undefined` (the codebase runs with noUncheckedIndexedAccess). */
export function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new RangeError(`index ${i} out of range (length ${arr.length})`);
  return v;
}

/** Deep clone of plain JSON state. The engine treats state as immutable. */
export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function player(s: GameState, id: PlayerId): Player {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new Error(`unknown player "${id}"`);
  return p;
}

export function maybePlayer(s: GameState, id: PlayerId | null): Player | null {
  if (!id) return null;
  return s.players.find((x) => x.id === id) ?? null;
}

export function tile(s: GameState, i: number): Tile {
  return at(s.tiles, i);
}

export function current(s: GameState): Player | null {
  return maybePlayer(s, s.currentId);
}

/** Players still in the game, in turn order. */
export function solvent(s: GameState): Player[] {
  return s.players.filter((p) => !p.bankrupt);
}

export function isSolvent(s: GameState, id: PlayerId): boolean {
  return !player(s, id).bankrupt;
}

export function aliveCount(s: GameState): number {
  return s.players.reduce((n, p) => (p.bankrupt ? n : n + 1), 0);
}

/** Tiles owned by a player, in board order. */
/**
 * How built a street is, on a single 0–5 scale: houses, with a hotel counting as 5. Hotels are stored as
 * `houses = 0, hotel = true`, so every evenness comparison must go through this helper (docs/04 §6).
 */
export function levelOf(s: GameState, tile: TileIndex): number {
  const t = s.tiles[tile];
  if (!t) return 0;
  return t.hotel ? 5 : t.houses;
}

export function ownedTiles(s: GameState, id: PlayerId): number[] {
  const out: number[] = [];
  s.tiles.forEach((t, i) => {
    if (t.owner === id) out.push(i);
  });
  return out;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function sum(ns: number[]): number {
  return ns.reduce((a, b) => a + b, 0);
}

/** Next player in turn order who is still solvent, skipping the given one. */
export function nextSolvent(s: GameState, from: PlayerId): PlayerId {
  const idx = s.players.findIndex((p) => p.id === from);
  for (let step = 1; step <= s.players.length; step++) {
    const p = at(s.players, (idx + step) % s.players.length);
    if (!p.bankrupt) return p.id;
  }
  return from;
}
