/**
 * Test harness: builds games fast, scripts dice, and drives the engine the way the server does.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { createGame, loadBoard, reduce, startGame, type Board, type GameState, type Action, type PlayerId } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

// engine/test -> repository root -> board/
export const boardPath = resolve(HERE, '../../board/vantage-city.json');

export function loadVantage(): Board {
  return loadBoard(JSON.parse(readFileSync(boardPath, 'utf8')));
}

export const BOARD = loadVantage();

export interface GameOpts {
  players?: number;
  seed?: number;
  settings?: Parameters<typeof createGame>[0]['settings'];
}

/**
 * Sets the current player, whether or not the engine would allow it. Scenarios need to place a specific
 * seat on turn; the guard is exercised by its own tests.
 */
export function setCurrent(s: GameState, id: PlayerId): void {
  s.currentId = id;
}

export function newGame(opts: GameOpts = {}): { board: Board; state: GameState; ids: PlayerId[] } {
  const n = opts.players ?? 2;
  const players = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay'][i] as string,
    token: ['kite', 'teapot', 'compass', 'paperclip', 'bell', 'lantern'][i] as string,
  }));
  const { state } = createGame({
    board: BOARD,
    seed: opts.seed ?? 1234,
    players,
    autoStart: true,
    ...(opts.settings ? { settings: opts.settings } : {}),
  });
  return { board: BOARD, state, ids: players.map((p) => p.id) };
}

/** Applies an action for a player and throws if the engine refused it. */
export function act(
  board: Board,
  state: GameState,
  who: PlayerId | null,
  action: Action,
  dice?: [number, number][],
  opts: { ignoreInvariants?: string[] } = {},
): { state: GameState; events: ReturnType<typeof reduce>['events'] } {
  const script = dice ? scriptFrom(dice) : undefined;
  const res = reduce(
    board,
    state,
    action,
    who === null ? { id: null, system: true } : { id: who, system: false },
    { ...(script ? { dice: script } : {}), ...(opts.ignoreInvariants ? { ignoreInvariants: opts.ignoreInvariants } : {}) },
  );
  if (res.error) throw new Error(`refused ${action.t} (${who}): ${res.error.message}`);
  return { state: res.state, events: res.events };
}

export function scriptFrom(dice: [number, number][]): (seed: number) => { dice: [number, number]; seed: number } {
  let i = 0;
  return (seed: number) => ({ dice: dice[i++] ?? [1, 1], seed: seed + 1 });
}

/** The current player's id. */
export function currentId(s: GameState): PlayerId {
  if (!s.currentId) throw new Error('no current player');
  return s.currentId;
}

export function cash(s: GameState, id: PlayerId): number {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new Error(`no player ${id}`);
  return p.cash;
}

/** Gives a player a tile directly, for scenario setup. Skips the ledger by design (tests only). */
/** Hand a seat a Get-out-of-Holding card: the physical card leaves the civic pile and is recorded (INV9). */
export function giveJailCard(s: GameState, id: PlayerId): void {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new Error(`no player ${id}`);
  const civicJail = BOARD.decks.civic.findIndex((c) => c.effect.kind === 'jailCard');
  const at = s.decks.civic.order.indexOf(civicJail);
  if (at < 0) throw new Error('the civic Get out of Holding card is not in the pile');
  s.decks.civic.order.splice(at, 1);
  p.jailCards += 1;
  (s.heldCards[id] ??= []).push({ deck: 'civic', index: civicJail });
}

export function give(s: GameState, id: PlayerId, tile: number): void {
  const t = s.tiles[tile];
  if (!t) throw new Error(`no tile ${tile}`);
  t.owner = id;
}

export function setHouses(s: GameState, tile: number, houses: 0 | 1 | 2 | 3 | 4, hotel = false): void {
  const t = s.tiles[tile];
  if (!t) throw new Error(`no tile ${tile}`);
  t.houses = houses;
  t.hotel = hotel;
}

/** Forces the engine to a phase without going through a full turn (scenario setup). */
export function setPhase(s: GameState, phase: GameState['phase'], player?: PlayerId): void {
  s.phase = phase;
  if (player) s.currentId = player;
}

export { startGame, reduce };
