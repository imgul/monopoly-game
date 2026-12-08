/**
 * Heuristic bots (docs/08).
 *
 * A bot only ever chooses from `legalActions()`, so it can never cheat and it exercises the same code
 * paths a human does. The brain is an evaluator plus a small policy per phase; randomness is seeded so a
 * bot game is reproducible from its seed alone.
 */

import { ownable, propertiesInGroup } from './board.ts';
import { legalActions, type Actor } from './guard.ts';
import { nextInt } from './rng.ts';
import {
  canBuild,
  canSellHotel,
  canMortgage,
  canSellHouse,
  groupHasBuildings,
  groupTiles,
  ownsGroup,
  unmortgageCost,
} from './rules.ts';
import type { Action, ActionType, Board, GameState, PlayerId, TileIndex } from './types.ts';
import { at, ownedTiles, player, solvent } from './util.ts';

export type BotPreset = 'cautious' | 'balanced' | 'aggressive' | 'wildcard';

export interface BotSeat {
  id: PlayerId;
  preset: BotPreset;
  /** deterministic per-seat RNG cursor */
  rng: number;
}

export function makeBot(id: PlayerId, preset: BotPreset = 'balanced', seed = 1): BotSeat {
  return { id, preset, rng: seed };
}

// ---------------------------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------------------------

const GROUP_WEIGHT: Record<string, number> = { OQ: 1, CS: 1.2, MW: 1.5, FD: 1.7, LH: 2, MP: 2.2, HL: 2.5, CW: 3 };

/** Cash the bot keeps back, so it can pay a plausible rent next turn. */
export function reserve(s: GameState, id: PlayerId): number {
  const owned = ownedTiles(s, id).length;
  const developed = s.tiles.filter((t) => t.owner !== null && t.owner !== id && (t.hotel || t.houses > 0)).length;
  return 40 + 12 * owned + 30 * developed;
}

/** Scale on a bot's cash reserve: cautious hoards, aggressive spends (docs/09 §2). */
function reserveScale(preset: BotPreset): number {
  switch (preset) {
    case 'cautious':
      return 1.5;
    case 'aggressive':
      return 0.4;
    case 'wildcard':
      return 0.8;
    default:
      return 1;
  }
}

/** How much a parcel is worth to this player, including completing and blocking sets. */
export function tileValue(s: GameState, board: Board, id: PlayerId, tile: TileIndex): number {
  const space = ownable(board, tile);
  if (!space) return 0;
  if (space.type !== 'property') {
    // lines and utilities are worth their price plus a small premium for holding several
    const sameType = board.spaces.filter(
      (sp) => sp.type === space.type && at(s.tiles, sp.idx).owner === id,
    ).length;
    return space.price + sameType * 25;
  }

  let value = space.price;
  const weight = GROUP_WEIGHT[space.group] ?? 1;
  value += weight * 20;

  const group = propertiesInGroup(board, space.group);
  const mine = group.filter((p) => at(s.tiles, p.idx).owner === id).length;
  const theirs = group.filter((p) => {
    const o = at(s.tiles, p.idx).owner;
    return o !== null && o !== id;
  }).length;

  if (at(s.tiles, tile).owner === null) {
    if (mine === group.length - 1) value += space.price * 0.9; // completes my set
    if (theirs === group.length - 1) value += space.price * 0.3; // denies a rival their set
  }
  // Holding the rest of the set makes any missing member far more valuable than its price.
  if (mine > 0 && mine === group.length - (at(s.tiles, tile).owner === null ? 1 : 0)) value += space.price * 0.5;
  return value;
}

// ---------------------------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------------------------

interface Choice {
  action: Action;
  score: number;
}

/**
 * The single entry point: returns the action the bot wants to take right now, or null if it is not the
 * bot's move. Never returns an illegal action.
 */
export function botAction(board: Board, s: GameState, bot: BotSeat): { action: Action; bot: BotSeat } | null {
  const legal = legalActions(s, board, bot.id);
  if (legal.length === 0) return null;

  const actor: Actor = { id: bot.id, system: false };
  void actor;

  const choices = collectChoices(board, s, bot, legal);
  if (choices.length === 0) {
    // Last resort: pick any legal action rather than wedging the table. This should be unreachable, and
    // engine/test/sim.ts treats it as a bug report if it happens.
    // Prefer actions that cannot be refused for lack of money, then anything at all.
    const safe: ActionType[] = ['END_TURN', 'PASS_AUCTION', 'DECLINE', 'PAY_DEBT', 'DECLARE_BANKRUPTCY'];
    const pick = safe.find((t) => legal.includes(t)) ?? legal[legal.length - 1];
    if (!pick) return null;
    return { action: defaultActionFor(board, s, bot.id, pick), bot };
  }

  // Noise for the wildcard preset (seeded, so still reproducible).
  let cursor = bot.rng;
  if (bot.preset === 'wildcard') {
    const r = nextInt(cursor, 100);
    cursor = r.seed;
    if (r.value < 15) {
      const pick = nextInt(cursor, choices.length);
      cursor = pick.seed;
      return { action: (choices[pick.value] as Choice).action, bot: { ...bot, rng: cursor } };
    }
  }

  choices.sort((a, b) => b.score - a.score);
  const best = choices[0] as Choice;
  return { action: best.action, bot: { ...bot, rng: cursor } };
}

function collectChoices(board: Board, s: GameState, bot: BotSeat, legal: ReturnType<typeof legalActions>): Choice[] {
  const me = player(s, bot.id);
  const has = (t: string) => legal.includes(t as Action['t']);
  const choices: Choice[] = [];
  // The presets must actually play differently, or four "different" bots are one bot (docs/09 §2).
  const cashReserve = Math.round(reserve(s, bot.id) * reserveScale(bot.preset));
  const buyCap = bot.preset === 'cautious' ? 0.55 : bot.preset === 'aggressive' ? 1 : 0.75;

  // ---- turn / roll -------------------------------------------------------------------------
  if (has('ROLL_FOR_DOUBLES')) {
    if (me.jailCards > 0 && developed(board, s) > 0.4) choices.push({ action: { t: 'USE_JAIL_CARD' }, score: 100 });
    if (me.cash > cashReserve * 3) choices.push({ action: { t: 'PAY_FINE' }, score: 90 });
    choices.push({ action: { t: 'ROLL_FOR_DOUBLES' }, score: 80 });
  }
  if (has('PAY_FINE')) choices.push({ action: { t: 'PAY_FINE' }, score: 70 });
  if (has('USE_JAIL_CARD')) choices.push({ action: { t: 'USE_JAIL_CARD' }, score: 75 });
  if (has('ROLL')) choices.push({ action: { t: 'ROLL' }, score: 1000 });
  if (has('END_TURN')) choices.push({ action: { t: 'END_TURN' }, score: 1 });

  // ---- purchase ----------------------------------------------------------------------------
  if (has('BUY') && s.pendingPurchase) {
    const tile = s.pendingPurchase.tile;
    const space = ownable(board, tile);
    if (space) {
      const value = tileValue(s, board, bot.id, tile);
      const affordable = me.cash - space.price >= Math.min(cashReserve, 120);
      const withinTaste = space.price <= me.cash * buyCap;
      if (affordable && withinTaste && value >= space.price) {
        choices.push({ action: { t: 'BUY' }, score: 500 + value / 10 });
      } else {
        choices.push({ action: { t: 'DECLINE' }, score: 400 });
      }
    }
  }
  if (has('DECLINE')) choices.push({ action: { t: 'DECLINE' }, score: 300 });

  // ---- auction -----------------------------------------------------------------------------
  if (has('BID') && s.auction) {
    const minimum = Math.max(10, s.auction.high + 1);
    const stretch = bot.preset === 'aggressive' ? 1.2 : bot.preset === 'cautious' ? 0.8 : 1;
    const ceiling = Math.min(
      me.cash - Math.min(cashReserve, 120),
      Math.round(tileValue(s, board, bot.id, s.auction.tile) * stretch),
    );
    if (minimum <= ceiling) {
      // Bid decisively: half the remaining headroom, never less than $10. Nibbling a dollar at a time is
      // legal but turns one auction into hundreds of turns (measured in engine/test/sim.ts).
      const completes = completesSetFor(s, board, bot.id, s.auction.tile);
      const jump = Math.max(10, Math.round((ceiling - s.auction.high) * 0.5));
      const step = Math.min(ceiling, s.auction.high + jump);
      choices.push({ action: { t: 'BID', amount: Math.max(minimum, step) }, score: completes ? 520 : 500 });
    }
  }
  if (has('PASS_AUCTION')) choices.push({ action: { t: 'PASS_AUCTION' }, score: 200 });

  // ---- building ----------------------------------------------------------------------------
  if (has('BUILD')) {
    for (const tile of ownedTiles(s, bot.id)) {
      if (!canBuild(board, s, bot.id, tile).ok) continue;
      const space = ownable(board, tile);
      if (!space || space.type !== 'property') continue;
      if (me.cash - space.houseCost < Math.min(cashReserve, 60)) continue;
      // Prefer the priciest rent in the set (the classic "house gap" logic).
      const score = 300 + at(space.rent, 4) / 50;
      choices.push({ action: { t: 'BUILD', tile }, score });
    }
  }

  // ---- selling / mortgaging when cash is low ------------------------------------------------
  const inDebt = s.phase === 'DEBT' && s.debt?.debtor === bot.id;
  const need = inDebt && s.debt ? Math.max(0, s.debt.amount - me.cash) : 0;
  if (inDebt || me.cash < 60) {
    // In a debt, every raise ranks above PAY_DEBT (400) until the gap is closed.
    const base = inDebt ? 600 : 250;
    void need;
    if (has('MORTGAGE')) {
      // Rank every mortgage, then drop the ones that break a set unless nothing else is left to raise.
      const open: { tile: TileIndex; breaks: boolean; value: number }[] = [];
      for (const tile of ownedTiles(s, bot.id)) {
        if (!canMortgage(board, s, bot.id, tile).ok) continue;
        const space = ownable(board, tile);
        if (!space) continue;
        const breaks = space.type === 'property' && ownsGroup(board, s, bot.id, tile);
        open.push({ tile, breaks, value: tileValue(s, board, bot.id, tile) });
      }
      const usable = open.some((c) => !c.breaks) ? open.filter((c) => !c.breaks) : open;
      for (const c of usable) {
        // Cheapest deed first; breaking a set is the last resort and is scored below PAY_DEBT only when
        // the debt cannot be covered any other way.
        const score = inDebt ? base - (c.breaks ? 260 : 0) - c.value / 100 : 40;
        choices.push({ action: { t: 'MORTGAGE', tile: c.tile }, score });
      }
    }
    if (has('SELL_HOTEL')) {
      for (const tile of ownedTiles(s, bot.id)) {
        if (!canSellHotel(board, s, bot.id, tile).ok) continue;
        // A hotel is the fastest way to raise real money; sell it before touching the set's houses.
        choices.push({ action: { t: 'SELL_HOTEL', tile }, score: base + 40 });
      }
    }
    if (has('SELL_HOUSE')) {
      for (const tile of ownedTiles(s, bot.id)) {
        if (!canSellHouse(board, s, bot.id, tile).ok) continue;
        choices.push({ action: { t: 'SELL_HOUSE', tile }, score: base + 20 });
      }
    }
  }

  // Lift mortgages whenever cash allows, and first when it unblocks a set: a mortgaged member makes the
  // whole neighbourhood unbuildable (docs/04 §6.1).
  if (!inDebt && has('UNMORTGAGE')) {
    for (const tile of ownedTiles(s, bot.id)) {
      const space = ownable(board, tile);
      if (!space || !at(s.tiles, tile).mortgaged) continue;
      if (me.cash - unmortgageCost(space.mortgage) < 80) continue;
      const completes = space.type === 'property' && ownsGroup(board, s, bot.id, tile);
      choices.push({ action: { t: 'UNMORTGAGE', tile }, score: completes ? 700 : 60 });
    }
  }

  // ---- debt --------------------------------------------------------------------------------
  // Order matters: rank every way of raising cash above PAY_DEBT, and PAY_DEBT above declaring.
  if (has('PAY_DEBT')) choices.push({ action: { t: 'PAY_DEBT' }, score: 400 });
  // Declaring is only legal once nothing can raise another dollar (docs/04 §8.4), so it is never ranked
  // against a sale: it is added only when there is genuinely no way to raise cash.
  const canRaise = has('MORTGAGE') || has('SELL_HOUSE') || has('SELL_HOTEL') || has('PROPOSE_TRADE');
  if (has('DECLARE_BANKRUPTCY') && !canRaise) choices.push({ action: { t: 'DECLARE_BANKRUPTCY' }, score: 2 });

  // ---- trades ------------------------------------------------------------------------------
  if (has('ACCEPT_TRADE')) {
    for (const trade of s.trades) {
      if (trade.to !== bot.id) continue;
      // Never offer to accept a deal we cannot fund (the draft's cash term is written from the
      // proposer's side, so the recipient pays `getCash`).
      if (trade.getCash > me.cash) {
        choices.push({ action: { t: 'DECLINE_TRADE', id: trade.id }, score: 120 });
        continue;
      }
      const score = scoreTrade(s, board, bot, trade);
      choices.push({ action: { t: 'ACCEPT_TRADE', id: trade.id }, score });
      choices.push({ action: { t: 'DECLINE_TRADE', id: trade.id }, score: 120 });
    }
  }
  // An open offer is left to stand: a bot must never "decline" its own proposal (that used to cancel
  // every offer instantly), and withdrawing immediately makes trading impossible. Offers are validated
  // again when they are accepted, so a stale one simply gets cancelled then (docs/04 §11).

  return choices;
}

function scoreTrade(s: GameState, board: Board, bot: BotSeat, trade: import('./types.ts').Trade): number {
  // A draft is written from the proposer's point of view. When we are the recipient every term flips,
  // which is the bug that used to make bots decline their own good deals.
  const receiving = trade.to === bot.id;
  const incomingTiles = receiving ? trade.giveTiles : trade.getTiles;
  const outgoingTiles = receiving ? trade.getTiles : trade.giveTiles;
  const incomingCash = receiving ? trade.giveCash : trade.getCash;
  const outgoingCash = receiving ? trade.getCash : trade.giveCash;

  let gained = incomingCash;
  let lost = outgoingCash;
  // A tile that completes our set is worth a large premium; that is the whole point of trading.
  for (const t of incomingTiles) gained += tileValue(s, board, bot.id, t) * (completesSetFor(s, board, bot.id, t) ? 2.2 : 1);
  for (const t of outgoingTiles) lost += tileValue(s, board, bot.id, t) * (completesSetFor(s, board, bot.id, t) ? 2.2 : 1);
  gained += (receiving ? trade.giveJailCards : trade.getJailCards) * 40;
  lost += (receiving ? trade.getJailCards : trade.giveJailCards) * 40;

  const finishes = incomingTiles.some((t) => completesSetFor(s, board, bot.id, t));
  const accept = gained >= lost * (finishes ? 0.85 : 1.05);
  return accept ? 200 + (gained - lost) / 10 : 110;
}

/** A minimal, always-legal instance of an action type (used only as a last resort). */
function defaultActionFor(board: Board, s: GameState, id: PlayerId, t: ActionType): Action {
  switch (t) {
    case 'PAY_DEBT':
      return { t };
    case 'DECLARE_BANKRUPTCY':
      return { t };
    case 'CONCEDE':
      return { t };
    case 'END_TURN':
      return { t };
    case 'PASS_AUCTION':
      return { t };
    case 'DECLINE':
      return { t };
    case 'BID':
      return { t: 'BID', amount: Math.max(10, (s.auction?.high ?? 0) + 1) };
    default: {
      // Ask the guard what this seat can actually do and take the gentlest option.
      const allowed = legalActions(s, board, id);
      if (t === 'MORTGAGE' || allowed.includes('MORTGAGE')) {
        const tile = ownedTiles(s, id).find((i) => canMortgage(board, s, id, i).ok);
        if (t === 'MORTGAGE' && tile !== undefined) return { t: 'MORTGAGE', tile };
      }
      if (allowed.includes('SELL_HOUSE')) {
        const house = ownedTiles(s, id).find((i) => canSellHouse(board, s, id, i).ok);
        if (house !== undefined) return { t: 'SELL_HOUSE', tile: house };
      }
      if (s.debt && s.debt.debtor === id && allowed.includes('DECLARE_BANKRUPTCY')) return { t: 'DECLARE_BANKRUPTCY' };
      if (allowed.includes('PAY_DEBT')) return { t: 'PAY_DEBT' };
      if (allowed.includes('END_TURN')) return { t: 'END_TURN' };
      if (allowed.includes('DECLINE')) return { t: 'DECLINE' };
      if (allowed.includes('PASS_AUCTION')) return { t: 'PASS_AUCTION' };
      if (allowed.includes('ROLL')) return { t: 'ROLL' };
      return { t: 'CONCEDE' };
    }
  }
}

/** Would acquiring `tile` complete a colour set for `id`? */
export function completesSetFor(s: GameState, board: Board, id: PlayerId, tile: TileIndex): boolean {
  const space = ownable(board, tile);
  if (!space || space.type !== 'property') return false;
  const group = propertiesInGroup(board, space.group);
  const others = group.filter((p) => p.idx !== tile);
  return others.every((p) => at(s.tiles, p.idx).owner === id);
}

/** 0..1 measure of how developed the table is, used for the jail-card decision. */
function developed(board: Board, s: GameState): number {
  const total = board.spaces.filter((sp) => ownable(board, sp.idx) !== null).length;
  const builtOrOwned = s.tiles.filter((t, i) => ownable(board, i) && (t.owner || t.houses || t.hotel)).length;
  return total === 0 ? 0 : builtOrOwned / total;
}

/** A trade the bot would like to propose, or null. Kept separate so the reducer can stay simple. */
export function botTradeOffer(board: Board, s: GameState, bot: BotSeat): import('./types.ts').TradeDraft | null {
  const me = player(s, bot.id);
  const rivals = solvent(s).filter((p) => p.id !== bot.id);
  if (rivals.length === 0) return null;

  // A parcel is worth much more when it finishes a set, so the same two seats can often both gain from
  // a swap: each hands over the parcel the other one is missing.
  const premium = (id: PlayerId, tile: TileIndex) => (completesSetFor(s, board, id, tile) ? 2.5 : 1);

  let best: { draft: import('./types.ts').TradeDraft; score: number } | null = null;

  for (const group of Object.keys(board.groups)) {
    const tiles = groupTiles(board, group);
    if (groupHasBuildings(s, tiles)) continue; // buildings complicate a hand-over
    const mine = tiles.filter((i) => at(s.tiles, i).owner === bot.id);
    if (mine.length !== tiles.length - 1) continue;
    const missing = tiles.filter((i) => {
      const owner = at(s.tiles, i).owner;
      return owner !== null && owner !== bot.id;
    });
    if (missing.length !== 1) continue;

    const want = missing[0] as TileIndex;
    const owner = at(s.tiles, want).owner as PlayerId;
    const space = ownable(board, want);
    if (!space) continue;

    // What does the owner most want from us? A parcel that finishes one of their own sets.
    const tradeable = ownedTiles(s, bot.id).filter((i) => {
      const sp = ownable(board, i);
      return sp?.type === 'property' && !at(s.tiles, i).mortgaged && !groupHasBuildings(s, groupTiles(board, sp.group));
    });
    const gift = tradeable.filter((i) => completesSetFor(s, board, owner, i));

    // Cash: pay for the set, but never more than we can spare.
    const cash = Math.max(0, Math.min(me.cash - 20, Math.round(space.price * 1.6)));

    // Option 1: a swap — our gift for their missing piece, sweetened with a little cash.
    for (const give of gift) {
      const theirGain = tileValue(s, board, owner, give);
      const theirLoss = tileValue(s, board, owner, want) * premium(owner, want);
      const sweetener = Math.max(0, Math.min(me.cash - 20, Math.round(Math.max(0, theirLoss - theirGain) * 1.1 + space.price * 0.5)));
      const draft = {
        from: bot.id,
        to: owner,
        giveTiles: [give],
        getTiles: [want],
        giveCash: sweetener,
        getCash: 0,
        giveJailCards: 0,
        getJailCards: 0,
      };
      const score = theirGain - theirLoss + sweetener;
      if (!best || score > best.score) best = { draft, score };
    }

    // Option 2: cash only. The owner must still prefer the money to the set they could not complete.
    const theirHold = tiles.filter((i) => at(s.tiles, i).owner === owner).length;
    const realistic = theirHold <= 1; // they own little: cash is a fair trade
    if (realistic && cash >= 20) {
      const draft = {
        from: bot.id,
        to: owner,
        giveTiles: [],
        getTiles: [want],
        giveCash: cash,
        getCash: 0,
        giveJailCards: 0,
        getJailCards: 0,
      };
      const score = cash * 0.5;
      if (!best || score > best.score) best = { draft, score };
    }
  }
  return best?.draft ?? null;
}
