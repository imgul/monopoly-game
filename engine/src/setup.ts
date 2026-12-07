/**
 * Game construction and the public boot API.
 *
 * `createGame()` is the one call a consumer needs: it validates the board, seats the players, rolls off
 * for turn order and deals the starting cash, returning a state ready to render.
 */

import { loadBoard } from './board.ts';
import { emit, type Ctx } from './ledger.ts';
import { reduce } from './reduce.ts';
import { rollOff, createLobby, type NewGameOptions } from './state.ts';
import { SYSTEM } from './guard.ts';
import type { Board, GameSettings, GameState, PlayerId, ReduceResult } from './types.ts';
import { at } from './util.ts';

export interface CreateGameOptions extends NewGameOptions {
  /** skip the lobby and the roll-off animation, going straight to the first turn (tests, bots) */
  autoStart?: boolean;
}

/**
 * Builds a game. If `autoStart` is true the first turn begins immediately; otherwise the state is in
 * LOBBY and the host must send START_GAME.
 */
export function createGame(opts: CreateGameOptions): { state: GameState; board: Board; events: import('./types.ts').GameEvent[] } {
  const board = loadBoard(opts.board as unknown);
  if (opts.players.length < 2) throw new Error('A game needs at least two players.');
  if (opts.players.length > board.maxPlayers) throw new Error(`This board seats at most ${board.maxPlayers} players.`);
  const ids = new Set(opts.players.map((p) => p.id));
  if (ids.size !== opts.players.length) throw new Error('Player ids must be unique.');
  if (new Set(opts.players.map((p) => p.token)).size !== opts.players.length) throw new Error('Two players chose the same token.');

  const lobby = createLobby({ ...opts, board });

  // Roll off for turn order: the highest total starts (docs/04 §1).
  const order = rollOff(lobby.players.map((p) => p.id), lobby.rng);
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const seated: typeof lobby.players = [];
  for (const id of order.order) {
    const p = byId.get(id);
    if (p) seated.push(p);
  }
  lobby.players = seated;
  lobby.rng = order.seed;
  lobby.logSeq += 1;
  lobby.log.push({
    n: lobby.logSeq,
    turn: 0,
    round: 0,
    player: null,
    text: `Turn order: ${seated.map((p) => p.name).join(' → ')}.`,
    tags: ['turn'],
  });

  if (!opts.autoStart) return { state: lobby, board, events: [] };

  const started = startGame(lobby, board);
  return { state: started.state, board, events: started.events };
}

/** Starts the game (host action). Returns the settled state. */
export function startGame(state: GameState, board: Board): ReduceResult {
  return reduce(board, state, { t: 'START_GAME' }, SYSTEM);
}

/**
 * Marks a seat connected/disconnected. Purely presentational state, but it belongs in the snapshot so
 * that a reconnecting client and a bot can agree about who is present.
 */
export function setConnected(state: GameState, id: PlayerId, connected: boolean): GameState {
  const next = structuredClone(state);
  const p = next.players.find((x) => x.id === id);
  if (p) p.connected = connected;
  return next;
}

/** Sets the time-bank / turn timer outcome: the server calls this when a turn expires (docs/06 §5). */
export function expireTurn(board: Board, state: GameState): ReduceResult {
  return reduce(board, state, { t: 'END_TURN' }, SYSTEM);
}

/** Convenience for tests and bots: the state as it would look if `action` were taken by `who`. */
export function tryAction(
  board: Board,
  state: GameState,
  action: Parameters<typeof reduce>[2],
  who: PlayerId,
  opts: Parameters<typeof reduce>[4] = {},
): ReduceResult {
  return reduce(board, state, action, { id: who, system: false }, opts);
}

export { loadBoard, createLobby, rollOff, SYSTEM };
export type { Board, GameState, GameSettings };
export { at };
export { emit };
export type { Ctx };
