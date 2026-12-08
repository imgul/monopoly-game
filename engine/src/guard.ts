/**
 * The single source of truth for "who may do what, when" (docs/05 §4).
 *
 * Both the server (to reject) and the client (to render the dock) use these functions, which is why the
 * UI can never offer an action the engine would refuse.
 */

import { ownable } from './board.ts';
import type { Action, ActionType, Board, GameState, PlayerId } from './types.ts';
import { at, current, maybePlayer, player, solvent } from './util.ts';

export interface Actor {
  /** null when the action is not tied to a seat (the system, or a spectator) */
  id: PlayerId | null;
  /** true when the actor is the host / the server itself */
  system: boolean;
}

export const SYSTEM: Actor = { id: null, system: true };
export const spectator = (id: PlayerId): Actor => ({ id, system: false });

type Guard = (s: GameState, board: Board, who: PlayerId) => string | null;

/** Returns null when the action is legal for `who`, or a plain-language refusal. */
export function guardAction(s: GameState, board: Board, action: Action, who: PlayerId): string | null {
  if (s.phase === 'GAME_OVER') return 'The game is over.';
  const me = maybePlayer(s, who);
  if (!me) return 'You are not in this game.';
  if (!me.bankrupt && me.isBot === false && s.phase === 'LOBBY') return 'The game has not started.';

  const g = GUARDS[action.t];
  if (!g) return 'That action is not recognised.';
  const refusal = g(s, board, who);
  if (refusal) return refusal;

  // Cross-cutting: a player with an open debt may only act on the debt, plus actions that help them pay.
  if (s.phase === 'DEBT' && s.debt && s.debt.debtor === who) {
    const allowed = new Set<ActionType>(['PAY_DEBT', 'DECLARE_BANKRUPTCY', 'MORTGAGE', 'UNMORTGAGE', 'BUILD', 'SELL_HOUSE', 'SELL_HOTEL', 'PROPOSE_TRADE', 'ACCEPT_TRADE', 'DECLINE_TRADE', 'WITHDRAW_TRADE', 'CONCEDE']);
    if (!allowed.has(action.t)) return 'Settle the debt first.';
  }
  return null;
}

const GUARDS: Record<ActionType, Guard> = {
  START_GAME: (s, _b, who) => {
    if (s.phase !== 'LOBBY') return 'The game has already started.';
    if (at(s.players, 0).id !== who) return 'Only the host can start.';
    if (solvent(s).length < 2) return 'You need at least two players.';
    return null;
  },

  ROLL: (s, _b, who) => {
    if (s.phase !== 'ROLL') return 'It is not the moment to roll.';
    if (s.currentId !== who) return 'It is not your turn.';
    if (player(s, who).held) return 'You are in HOLDING — choose how to get out.';
    return null;
  },

  ROLL_FOR_DOUBLES: (s, _b, who) => {
    if (s.phase !== 'HELD') return 'You are not in HOLDING.';
    if (s.currentId !== who) return 'It is not your turn.';
    if (!player(s, who).held) return 'You are not in HOLDING.';
    return null;
  },

  PAY_FINE: (s, _b, who) => {
    if (s.phase !== 'HELD') return 'You are not in HOLDING.';
    if (s.currentId !== who) return 'It is not your turn.';
    const p = player(s, who);
    if (p.cash < 50) return 'You need $50 in cash.';
    return null;
  },

  USE_JAIL_CARD: (s, _b, who) => {
    if (s.phase !== 'HELD' && s.phase !== 'ROLL') return 'You cannot use that now.';
    if (s.currentId !== who) return 'It is not your turn.';
    if (player(s, who).jailCards < 1) return 'You have no Get out of Holding card.';
    return null;
  },

  BUY: (s, _b, who) => {
    if (s.phase !== 'PURCHASE' || !s.pendingPurchase) return 'There is nothing to buy.';
    if (s.pendingPurchase.by !== who) return 'It is not your decision.';
    const space = ownable(_b, s.pendingPurchase.tile);
    if (!space) return 'That space cannot be bought.';
    if (player(s, who).cash < space.price) return `You need ${space.price} in cash.`;
    return null;
  },

  DECLINE: (s, _b, who) => {
    if (s.phase !== 'PURCHASE' || !s.pendingPurchase) return 'There is nothing to decline.';
    if (s.pendingPurchase.by !== who) return 'It is not your decision.';
    return null;
  },

  BID: (s, _b, who) => {
    if (s.phase !== 'AUCTION' || !s.auction) return 'There is no auction.';
    if (!s.auction.active.includes(who)) return 'You have passed.';
    if (s.auction.toAct !== null && s.auction.toAct !== who) return 'Wait for your turn to bid.';
    if (player(s, who).bankrupt) return 'You are out of the game.';
    return null;
  },

  PASS_AUCTION: (s, _b, who) => {
    if (s.phase !== 'AUCTION' || !s.auction) return 'There is no auction.';
    if (!s.auction.active.includes(who)) return 'You have already passed.';
    if (s.auction.toAct !== null && s.auction.toAct !== who) return 'Wait for your turn to bid.';
    return null;
  },

  BUILD: (s, _b, who) => {
    if (s.phase !== 'POST_ROLL' && s.phase !== 'ROLL' && s.phase !== 'HELD' && s.phase !== 'END_TURN' && s.phase !== 'DEBT') {
      return 'Not now.';
    }
    if (s.currentId !== who && s.phase !== 'END_TURN') return 'You may build only between decisions, not during another player\'s turn.';
    return null;
  },

  SELL_HOUSE: (s, _b, who) => (s.phase === 'AUCTION' || s.phase === 'PURCHASE' ? 'Finish this decision first.' : sameTurnGuard(s, who)),
  SELL_HOTEL: (s, _b, who) => (s.phase === 'AUCTION' || s.phase === 'PURCHASE' ? 'Finish this decision first.' : sameTurnGuard(s, who)),

  MORTGAGE: (s) => (s.phase === 'AUCTION' ? 'Finish the auction first.' : null),
  UNMORTGAGE: (s) => (s.phase === 'AUCTION' ? 'Finish the auction first.' : null),

  PROPOSE_TRADE: (s, _b, who) => {
    if (s.phase === 'AUCTION') return 'Trades are paused during an auction.';
    if (s.phase === 'GAME_OVER' || s.phase === 'LOBBY') return 'Not now.';
    if (player(s, who).bankrupt) return 'You are out of the game.';
    return null;
  },

  ACCEPT_TRADE: (s, _b, who) => {
    if (s.phase === 'AUCTION') return 'Trades are paused during an auction.';
    const any = s.trades.some((t) => t.to === who);
    if (!any) return 'There is no offer for you.';
    return null;
  },
  DECLINE_TRADE: (s, _b, who) => (s.trades.some((t) => t.from === who || t.to === who) ? null : 'There is no offer for you.'),
  WITHDRAW_TRADE: (s, _b, who) => (s.trades.some((t) => t.from === who) ? null : 'You have no offer to withdraw.'),

  PAY_DEBT: (s, _b, who) => {
    if (s.phase !== 'DEBT' || !s.debt) return 'You owe nothing.';
    if (s.debt.debtor !== who) return 'It is not your debt.';
    if (player(s, who).cash < s.debt.amount) return 'You still need more cash.';
    return null;
  },

  DECLARE_BANKRUPTCY: (s, _b, who) => {
    if (s.phase !== 'DEBT' || !s.debt) return 'You owe nothing.';
    if (s.debt.debtor !== who) return 'It is not your debt.';
    return null;
  },

  END_TURN: (s, _b, who) => {
    if (s.phase !== 'POST_ROLL' && s.phase !== 'ROLL') return 'You cannot end the turn now.';
    if (s.currentId !== who) return 'It is not your turn.';
    return null;
  },

  CONCEDE: (s, _b, who) => {
    if (s.phase === 'GAME_OVER' || s.phase === 'LOBBY') return 'Not now.';
    if (player(s, who).bankrupt) return 'You are already out.';
    return null;
  },
};

function sameTurnGuard(s: GameState, who: PlayerId): string | null {
  // Building and mortgaging are legal outside your own turn (the rulebook allows it), except during a
  // blocking decision you are not part of. docs/04 §6, §7.
  const actor = current(s);
  if (actor && actor.id !== who && (s.phase === 'PURCHASE' || s.phase === 'DEBT')) {
    return 'Finish the current decision first.';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The dock contract
// ---------------------------------------------------------------------------------------------

/**
 * Every action the given player may legally take right now. The dock renders this list; the bot chooses
 * from it; the a11y announcement reads it (docs/05 §4).
 */
export function legalActions(s: GameState, board: Board, who: PlayerId): ActionType[] {
  const all: ActionType[] = [
    'ROLL', 'ROLL_FOR_DOUBLES', 'PAY_FINE', 'USE_JAIL_CARD', 'BUY', 'DECLINE', 'BID', 'PASS_AUCTION',
    'BUILD', 'SELL_HOUSE', 'SELL_HOTEL', 'MORTGAGE', 'UNMORTGAGE', 'PROPOSE_TRADE', 'ACCEPT_TRADE',
    'DECLINE_TRADE', 'WITHDRAW_TRADE', 'PAY_DEBT', 'DECLARE_BANKRUPTCY', 'END_TURN', 'CONCEDE',
  ];
  return all.filter((t) => GUARDS[t] ? GUARDS[t](s, board, who) === null : false);
}

/** The single action the dock should show as primary, given the phase. */
export function primaryAction(s: GameState, board: Board, who: PlayerId): { action: ActionType; label: string } | null {
  const legal = legalActions(s, board, who);
  const has = (t: ActionType) => legal.includes(t);

  switch (s.phase) {
    case 'ROLL':
      if (s.currentId === who) return has('ROLL') ? { action: 'ROLL', label: 'Roll' } : null;
      return null;
    case 'HELD':
      if (s.currentId !== who) return null;
      if (has('ROLL_FOR_DOUBLES')) return { action: 'ROLL_FOR_DOUBLES', label: 'Roll for doubles' };
      return null;
    case 'PURCHASE':
      if (s.pendingPurchase?.by !== who) return null;
      if (has('BUY')) {
        const space = ownable(board, s.pendingPurchase.tile);
        return { action: 'BUY', label: `Buy for $${space?.price ?? 0}` };
      }
      return has('DECLINE') ? { action: 'DECLINE', label: 'Auction it' } : null;
    case 'AUCTION':
      if (s.auction?.active.includes(who)) {
        const minimum = Math.max(10, (s.auction?.high ?? 0) + 1);
        return has('BID') ? { action: 'BID', label: `Bid $${minimum}` } : null;
      }
      return null;
    case 'POST_ROLL':
      return has('END_TURN') ? { action: 'END_TURN', label: 'End turn' } : null;
    case 'DEBT':
      if (s.debt?.debtor !== who) return null;
      return has('PAY_DEBT') ? { action: 'PAY_DEBT', label: `Pay $${s.debt.amount}` } : null;
    default:
      return null;
  }
}
