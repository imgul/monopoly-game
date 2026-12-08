/**
 * Game construction. Everything a new game needs, derived from the board and the seed.
 */

import { groupOf, ownable } from './board.ts';
import { fmtMoney } from './format.ts';
import { mixSeed, rollDice, shuffle } from './rng.ts';
import {
  BANK_HOTELS,
  BANK_HOUSES,
  type Board,
  type DeckCard,
  type DeckId,
  type DeckState,
  type GameSettings,
  type GameState,
  type Player,
  type Tile,
} from './types.ts';
import { at } from './util.ts';

export const DEFAULT_SETTINGS: GameSettings = {
  auctions: true,
  handoverInterest: false,
  incomeTax: 'flat',
  freeParkingPot: false,
  auctionScarceBuildings: false,
  roundCap: null,
};

export interface NewPlayer {
  id: string;
  name: string;
  token?: string;
  isBot?: boolean;
}

export interface NewGameOptions {
  board: Board;
  seed: number;
  players: NewPlayer[];
  settings?: Partial<GameSettings>;
}

export function emptyTiles(board: Board): Tile[] {
  return board.spaces.map(() => ({ owner: null, mortgaged: false, houses: 0, hotel: false }));
}

export function emptyDecks(board: Board): Record<DeckId, DeckState> {
  return {
    fortune: { order: board.decks.fortune.map((_, i) => i), discard: [] },
    civic: { order: board.decks.civic.map((_, i) => i), discard: [] },
  };
}

/**
 * Creates a game in the LOBBY phase: seats assigned, decks shuffled, everything else at zero.
 * `startGame()` (reduce.ts) performs the roll-off and deals the starting cash.
 */
export function createLobby(opts: NewGameOptions): GameState {
  const { board, seed } = opts;
  const settings: GameSettings = { ...DEFAULT_SETTINGS, ...opts.settings };

  let s = seed;
  const players: Player[] = opts.players.map((p, i) => ({
    id: p.id,
    name: p.name,
    token: p.token ?? board.tokens[i] ?? `t${i}`,
    cash: 0,
    pos: 0,
    held: false,
    heldTurns: 0,
    jailCards: 0,
    bankrupt: false,
    connected: true,
    isBot: Boolean(p.isBot),
  }));

  const decks = emptyDecks(board);
  const f = shuffle(decks.fortune.order, s);
  decks.fortune.order = f.items;
  s = f.seed;
  const c = shuffle(decks.civic.order, s);
  decks.civic.order = c.items;
  s = c.seed;

  return {
    v: 1,
    boardId: board.id,
    seed,
    rng: s,
    phase: 'LOBBY',
    turn: 0,
    round: 1,
    currentId: null,
    doubles: 0,
    roll: null,
    lastRollForRent: 0,
    rentMultiplier: null,
    heldCards: {},
    players,
    tiles: emptyTiles(board),
    bank: { houses: BANK_HOUSES, hotels: BANK_HOTELS },
    decks,
    auction: null,
    debt: null,
    pendingPurchase: null,
    trades: [],
    queue: [],
    freeParkingPot: 0,
    log: [],
    logSeq: 0,
    settings,
    winner: null,
    standings: null,
  };
}

/**
 * Seeded roll-off for turn order (docs/04 §1). Returns the new order and the RNG cursor. Ties are
 * re-rolled for the tied players only, so the result is deterministic and the log can explain it.
 */
export function rollOff(
  ids: string[],
  seed: number,
): { order: string[]; rolls: Record<string, number>; seed: number } {
  let cursor = seed;
  let pool = ids.slice();
  const totals: Record<string, number> = {};

  // Bound the loop: ties are astronomically unlikely, but the engine must never spin.
  for (let attempt = 0; attempt < 8 && pool.length > 1; attempt++) {
    const scored: { id: string; total: number }[] = [];
    for (const id of pool) {
      const r = rollDice(mixSeed(cursor++, id.length));
      scored.push({ id, total: r.dice[0] + r.dice[1] });
    }
    for (const sc of scored) totals[sc.id] = sc.total;
    const best = Math.max(...scored.map((x) => x.total));
    const winners = scored.filter((x) => x.total === best);
    const rest = scored.filter((x) => x.total !== best);
    // winners first, then the rest by score; ties among winners re-roll
    pool = [...winners.map((w) => w.id), ...rest.sort((a, b) => b.total - a.total).map((r) => r.id)];
    if (winners.length === 1) break;
    pool = winners.map((w) => w.id);
  }

  const order = pool.length === ids.length ? pool : [...pool, ...ids.filter((id) => !pool.includes(id))];
  return { order, rolls: totals, seed: cursor };
}

/** Human-readable one-liner for a starting seat, used by the lobby and the log. */
export function describeSeat(s: GameState, id: string): string {
  const p = at(s.players, s.players.findIndex((x) => x.id === id));
  return `${p.name} · ${fmtMoney(p.cash)}`;
}

/** The card object for a deck index. */
export function cardOf(board: Board, deck: DeckId, index: number): DeckCard {
  const card = board.decks[deck][index];
  if (!card) throw new RangeError(`deck ${deck} has no card at ${index}`);
  return card;
}

/** Board helper re-exported for convenience so callers do not import two modules. */
export { groupOf, ownable };
