/**
 * The reducer: one pure entry point, one handler per action (docs/05 §4).
 *
 * `reduce` never mutates its input, never returns a partially applied state, and always leaves the
 * invariants true. Illegal actions come back with `error` and the *original* state reference.
 */

import { checkInvariants } from './invariants.ts';
import { guardAction, type Actor } from './guard.ts';
import { emit, type Ctx } from './ledger.ts';
import {
  handleDeclareBankruptcy,
  handlePayDebt,
  seizeToBank,
} from './debt.ts';
import {
  handleBuild,
  handleBuy,
  handleDecline,
  handleMortgage,
  handleSellHotel,
  handleSellHouse,
  handleUnmortgage,
  handlePassAuction,
  handleBid,
  settleAuction,
  startAuction,
  shouldSettle,
} from './property.ts';
import {
  handleAcceptTrade,
  handleProposeTrade,
  handleRejectTrade,
  handleWithdrawTrade,
} from './trade.ts';
import {
  advanceTurn,
  checkGameOver,
  handleEndTurn,
  handlePayFine,
  handleRoll,
  handleRollForDoubles,
  handleUseJailCard,
} from './turn.ts';
import type { Action, Board, GameState, PlayerId, ReduceResult } from './types.ts';

/**
 * Invariants that a scenario may legally bend. A test that hand-places houses can be internally
 * coherent from the engine's point of view while breaking house conservation; production play can never
 * do so, because every building action goes through the ledger. Tests opt in by passing this list.
 */
export function ignoreInvariants(prefixes: string[]): ReduceOptions {
  return { invariants: false, ignoreInvariants: prefixes };
}
import { player } from './util.ts';

export interface ReduceOptions {
  /** run the invariant checks after the action (default true) */
  invariants?: boolean;
  /** injectable dice, for tests and scripted replays */
  dice?: (seed: number) => { dice: [number, number]; seed: number };
  /** invariant message prefixes a scenario test knowingly violates (never used in production) */
  ignoreInvariants?: string[];
}

/**
 * Applies an action. `actor` says who is asking; pass `SYSTEM` for reducer-driven transitions.
 *
 * Phase transitions that are not player decisions (END_TURN -> next player, auction settlement) happen
 * inside the same call, so the client always receives a settled, renderable state.
 */
export function reduce(board: Board, prev: GameState, action: Action, actor: Actor, opts: ReduceOptions = {}): ReduceResult {
  if (prev.phase === 'GAME_OVER' && action.t !== 'CONCEDE') {
    return { state: prev, events: [], error: { code: 'GAME_OVER', message: 'The game is over.' } };
  }

  // Authority: the actor must be a real seat unless the caller is the system.
  if (!actor.system) {
    if (!actor.id) return refuse(prev, 'NOT_A_PLAYER', 'You are not at this table.');
    if (!prev.players.some((p) => p.id === actor.id)) return refuse(prev, 'NOT_A_PLAYER', 'You are not in this game.');
    const refusal = guardAction(prev, board, action, actor.id);
    if (refusal) {
      const code = guessCode(action, refusal);
      return refuse(prev, code, refusal);
    }
  }

  const s = structuredClone(prev);
  const ctx: Ctx = { board, s, ev: [], roll: opts.dice };

  try {
    const who = actor.id;
    switch (action.t) {
      case 'START_GAME':
        startGame(ctx);
        break;
      case 'ROLL':
        handleRoll(ctx);
        break;
      case 'ROLL_FOR_DOUBLES':
        handleRollForDoubles(ctx);
        break;
      case 'PAY_FINE':
        handlePayFine(ctx);
        break;
      case 'USE_JAIL_CARD':
        handleUseJailCard(ctx);
        break;
      case 'BUY':
        handleBuy(ctx);
        break;
      case 'DECLINE':
        handleDecline(ctx);
        break;
      case 'BID':
        handleBid(ctx, who as PlayerId, action.amount);
        break;
      case 'PASS_AUCTION':
        handlePassAuction(ctx, who as PlayerId);
        break;
      case 'BUILD':
        handleBuild(ctx, who as PlayerId, action.tile);
        break;
      case 'SELL_HOUSE':
        handleSellHouse(ctx, who as PlayerId, action.tile);
        break;
      case 'SELL_HOTEL':
        handleSellHotel(ctx, who as PlayerId, action.tile);
        break;
      case 'MORTGAGE':
        handleMortgage(ctx, who as PlayerId, action.tile);
        break;
      case 'UNMORTGAGE':
        handleUnmortgage(ctx, who as PlayerId, action.tile);
        break;
      case 'PROPOSE_TRADE':
        handleProposeTrade(ctx, action.draft);
        break;
      case 'ACCEPT_TRADE':
        handleAcceptTrade(ctx, action.id, who as PlayerId);
        break;
      case 'DECLINE_TRADE':
        handleRejectTrade(ctx, action.id, who as PlayerId);
        break;
      case 'WITHDRAW_TRADE':
        handleWithdrawTrade(ctx, action.id, who as PlayerId);
        break;
      case 'PAY_DEBT':
        handlePayDebt(ctx);
        break;
      case 'DECLARE_BANKRUPTCY':
        handleDeclareBankruptcy(ctx);
        break;
      case 'END_TURN':
        handleEndTurn(ctx);
        break;
      case 'CONCEDE':
        concede(ctx, who as PlayerId);
        break;
    }
  } catch (err) {
    // A handler threw: the move is refused and the caller keeps the previous state untouched.
    const message = err instanceof Error ? err.message : String(err);
    return refuse(prev, 'ILLEGAL', message);
  }

  // Settle any phase that needs no player input.
  settle(ctx);
  if (checkGameOver(ctx)) {
    // events already describe the ending
  }

  if (opts.invariants !== false || opts.ignoreInvariants) {
    const ignore = opts.ignoreInvariants ?? [];
    const bad = checkInvariants(board, s).filter((m) => !ignore.some((prefix) => m.startsWith(prefix)));
    if (bad.length) {
      if (isDev()) {
        // Fail loudly in development and tests (docs/05 §8).
        throw new Error(`Invariant violated after ${action.t}: ${bad.join('; ')}`);
      }
      // Fail closed in production: reject the action rather than run a corrupt game.
      return refuse(prev, 'INVARIANT', 'That move could not be applied. Please try again.');
    }
  }

  return { state: s, events: ctx.ev };
}

// ---------------------------------------------------------------------------------------------
// System transitions
// ---------------------------------------------------------------------------------------------

function settle(ctx: Ctx): void {
  const s = ctx.s;
  // Auctions end when everybody has passed, or when every remaining bidder has passed already, or when
  // no rival can afford to beat the standing bid (docs/04 §5).
  if (s.phase === 'AUCTION' && s.auction) {
    const auction = s.auction;
    const rivals = auction.active.filter((id) => id !== auction.highBy);
    // A turn-based auction needs a seat on the clock; anything else means it cannot continue.
    if (auction.toAct !== null && !auction.active.includes(auction.toAct)) {
      auction.toAct = rivals[0] ?? auction.active[0] ?? null;
    }
    // A rival who is a human could always raise, so the auction waits for their pass. A rival who is a
    // bot or disconnected cannot act, so an unaffordable bid settles the auction immediately.
    const canOutbid = rivals.filter((id) => {
      const p = player(s, id);
      return p.connected && p.cash > auction.high;
    });
    if (shouldSettle(auction) || (auction.highBy !== null && canOutbid.length === 0)) {
      settleAuction(ctx);
    }
  }

  // If the seat we are waiting on has been eliminated, hand the turn on. This keeps INV10 true even
  // while a bank-seizure auction is running, because the auction does not belong to the current seat.
  if (s.phase === 'AUCTION' && s.currentId) {
    const cur = player(s, s.currentId);
    if (cur.bankrupt && s.players.filter((p) => !p.bankrupt).length > 1) advanceTurn(ctx);
  }

  if (s.phase !== 'GAME_OVER' && s.phase !== 'AUCTION' && s.phase !== 'DEBT') {
    const cur = s.currentId ? player(s, s.currentId) : null;
    const alive = s.players.filter((p) => !p.bankrupt);
    if ((cur && cur.bankrupt) || (!cur && alive.length > 1)) {
      advanceTurn(ctx);
    } else if (cur && cur.held && (s.phase === 'ROLL' || s.phase === 'POST_ROLL')) {
      s.phase = 'HELD';
    }
  }

  if (s.phase === 'END_TURN') {
    advanceTurn(ctx);
    // A new player may be in Holding; advanceTurn sets HELD for them.
  }
}

function startGame(ctx: Ctx): void {
  const s = ctx.s;
  s.phase = 'ROLL';
  s.turn = 1;
  s.round = 1;
  s.currentId = s.players[0]?.id ?? null;
  for (const p of s.players) {
    p.cash = ctx.board.startCash;
    p.pos = 0;
  }
  emit(ctx, { type: 'START_GAME', text: 'The game begins. Good luck.', tags: ['turn'] });
  if (s.currentId) {
    const first = player(s, s.currentId);
    s.phase = first.held ? 'HELD' : 'ROLL';
  }
}

function concede(ctx: Ctx, who: PlayerId): void {
  const s = ctx.s;
  const p = player(s, who);
  if (p.bankrupt) return;

  // A seat that leaves hands everything back to the bank exactly as a bankruptcy to the bank does, so no
  // deed is ever left in the hands of an eliminated player (INV8) and the table can keep playing.
  seizeToBank(ctx, who);
  p.bankrupt = true;
  p.pos = 0;
  p.held = false;
  s.debt = null;
  s.trades = s.trades.filter((t) => t.from !== who && t.to !== who);
  emit(ctx, { type: 'BANKRUPT', player: who, text: `${p.name} leaves the game.`, tags: ['turn'] });

  checkGameOver(ctx);
  if (s.phase === 'GAME_OVER') return;

  // Bank-seized parcels are auctioned before play continues; otherwise the turn moves on.
  const next = s.queue.shift();
  if (next !== undefined) {
    startAuction(ctx, next, true);
    return;
  }
  if (s.currentId === who || s.phase === 'AUCTION') {
    s.phase = 'END_TURN';
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function refuse(state: GameState, code: string, message: string): ReduceResult {
  return { state, events: [], error: { code, message } };
}

function guessCode(action: Action, message: string): string {
  if (/not your turn/i.test(message)) return 'NOT_YOUR_TURN';
  if (/cash/i.test(message)) return 'NOT_ENOUGH_CASH';
  if (/already/i.test(message)) return 'ALREADY_DONE';
  return `ILLEGAL_${action.t}`;
}

function isDev(): boolean {
  // The engine cannot read process.env (it must run in the browser), so it keys off the global that
  // test runners and bundlers set. Production bundles define this as false.
  const g = globalThis as { __PARCEL_DEV__?: boolean };
  return g.__PARCEL_DEV__ !== false;
}
