/**
 * Purchase, auctions, building, and mortgage (docs/04 §4–§7).
 */

import { ownable } from './board.ts';
import { fmtMoney } from './format.ts';
import { transfer, type Ctx } from './ledger.ts';
import {
  canBuild,
  canMortgage,
  canSellHotel,
  canSellHouse,
  canUnmortgage,
  hotelRefund,
  houseRefund,
  unmortgageCost,
} from './rules.ts';
import type { Auction, PlayerId, TileIndex } from './types.ts';
import { at, player, solvent } from './util.ts';
import { phaseAfterDecision } from './turn.ts';

// ---------------------------------------------------------------------------------------------
// Purchase
// ---------------------------------------------------------------------------------------------

export function handleBuy(ctx: Ctx): void {
  const s = ctx.s;
  const pending = s.pendingPurchase;
  if (!pending) throw new Error('no purchase pending');
  const space = ownable(ctx.board, pending.tile);
  const p = player(s, pending.by);
  if (!space) throw new Error('pending purchase is not an ownable space');
  if (p.cash < space.price) throw new Error('cannot afford');
  if (at(s.tiles, pending.tile).owner) throw new Error('already owned');

  transfer(ctx, p.id, 'bank', space.price, { kind: 'purchase', tile: pending.tile }, `${p.name} buys ${space.name} for ${fmtMoney(space.price)}.`, ['money', 'property']);
  at(s.tiles, pending.tile).owner = p.id;
  s.pendingPurchase = null;
  s.phase = phaseAfterDecision(s);
  ctx.ev.push({ type: 'PURCHASE', player: p.id, text: `${p.name} now owns ${space.name}.`, tags: ['property'], tile: pending.tile });
}

export function handleDecline(ctx: Ctx): void {
  const s = ctx.s;
  const pending = s.pendingPurchase;
  if (!pending) throw new Error('no purchase pending');
  const p = player(s, pending.by);
  const space = ctx.board.spaces[pending.tile];
  s.pendingPurchase = null;

  ctx.ev.push({ type: 'DECLINED', player: p.id, text: `${p.name} declines ${space?.name ?? 'the parcel'}.`, tags: ['property'], tile: pending.tile });

  if (s.settings.auctions) {
    startAuction(ctx, pending.tile, false);
  } else {
    // Explicit house rule (docs/04 §14): the parcel stays with the bank.
    ctx.ev.push({ type: 'DECLINED', player: p.id, text: `${space?.name ?? 'The parcel'} stays with the bank.`, tags: ['property'], tile: pending.tile });
    s.phase = phaseAfterDecision(s);
  }
}

// ---------------------------------------------------------------------------------------------
// Auctions
// ---------------------------------------------------------------------------------------------

export function startAuction(ctx: Ctx, tile: TileIndex, fromBank: boolean): void {
  const s = ctx.s;
  const space = ownable(ctx.board, tile);
  if (!space) throw new Error('cannot auction a non-ownable space');
  const eligible = solvent(s)
    .filter((p) => p.cash >= 1)
    .map((p) => p.id);

  s.auction = { tile, high: 0, highBy: null, toAct: eligible[0] ?? null, active: eligible, bids: [], fromBank };
  s.phase = 'AUCTION';
  s.rentMultiplier = null;
  ctx.ev.push({ type: 'AUCTION_START', text: `Auction: ${space.name}. Bidding opens at $10.`, tags: ['auction'], tile });
}

export function handleBid(ctx: Ctx, who: PlayerId, amount: number): void {
  const s = ctx.s;
  const auction = s.auction;
  if (!auction) throw new Error('no auction');
  if (!auction.active.includes(who)) throw new Error('you have passed');
  const p = player(s, who);
  if (!Number.isInteger(amount)) throw new Error('bids are whole dollars');
  if (amount < Math.max(10, auction.high + 1)) throw new Error(`the bid must be at least ${Math.max(10, auction.high + 1)}`);
  if (amount > p.cash) throw new Error('that is more cash than you have');

  auction.high = amount;
  auction.highBy = who;
  auction.bids.push({ by: who, amount });
  auction.toAct = nextBidder(auction, who);
  ctx.ev.push({ type: 'BID', player: who, text: `${p.name} bids ${fmtMoney(amount)}.`, tags: ['auction'], amount, tile: auction.tile });
}

/**
 * The next seat that may act in an auction, after `from`. Turn-based bidding keeps an auction short and
 * fair: without it a single player can raise by $1 indefinitely and the table watches one person click.
 */
export function nextBidder(auction: Auction, from: PlayerId | null): PlayerId | null {
  if (auction.active.length === 0) return null;
  if (!from) return auction.active[0] ?? null;
  const start = auction.active.indexOf(from);
  if (start < 0) return auction.active[0] ?? null;
  // The clock moves to the *next* seat after the bidder, wrapping once around the active bidders.
  for (let step = 1; step <= auction.active.length; step++) {
    const cand = auction.active[(start + step) % auction.active.length];
    if (cand) return cand;
  }
  return null;
}

export function handlePassAuction(ctx: Ctx, who: PlayerId): void {
  const s = ctx.s;
  const auction = s.auction;
  if (!auction) throw new Error('no auction');
  auction.active = auction.active.filter((x) => x !== who);
  if (auction.toAct === who) auction.toAct = nextBidder(auction, who);
  ctx.ev.push({ type: 'PASS_AUCTION', player: who, text: `${player(s, who).name} passes.`, tags: ['auction'], tile: auction.tile });

  // Settle when nobody is left, or when only the leader remains (no rival can outbid them).
  if (shouldSettle(auction)) settleAuction(ctx);
}

/** One definition of "the auction is over", shared with the reducer. */
export function shouldSettle(auction: { high: number; highBy: PlayerId | null; active: PlayerId[] }): boolean {
  if (auction.active.length === 0) return true;
  if (auction.highBy === null) return false; // still open at the floor
  return !auction.active.some((id) => id !== auction.highBy);
}

export function settleAuction(ctx: Ctx): void {
  const s = ctx.s;
  const auction = s.auction;
  if (!auction) return;
  const space = ownable(ctx.board, auction.tile);
  s.auction = null;
  if (!space) {
    s.phase = 'POST_ROLL';
    return;
  }

  if (auction.highBy === null || auction.high === 0) {
    ctx.ev.push({ type: 'AUCTION_WON', text: `${space.name} goes unsold.`, tags: ['auction'], tile: auction.tile });
  } else {
    const winner = player(s, auction.highBy);
    // An auction always pays the bank (docs/04 §5).
    transfer(ctx, winner.id, 'bank', auction.high, { kind: 'auction', tile: auction.tile }, `${winner.name} wins ${space.name} at auction for ${fmtMoney(auction.high)}.`, ['auction', 'money']);
    at(s.tiles, auction.tile).owner = winner.id;
    ctx.ev.push({ type: 'AUCTION_WON', player: winner.id, text: `${winner.name} now owns ${space.name}.`, tags: ['property'], tile: auction.tile });
  }

  // Bank seizures are auctioned in board order before play continues (docs/04 §8.3, E17).
  const next = s.queue.shift();
  if (next !== undefined) {
    startAuction(ctx, next, true);
    return;
  }
  s.phase = phaseAfterDecision(s);
}

// ---------------------------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------------------------

export function handleBuild(ctx: Ctx, who: PlayerId, tile: TileIndex): void {
  const s = ctx.s;
  const check = canBuild(ctx.board, s, who, tile);
  if (!check.ok) throw new Error(check.message);
  const space = ownable(ctx.board, tile);
  if (!space || space.type !== 'property') throw new Error('not a street');

  const t = at(s.tiles, tile);
  const p = player(s, who);
  const cost = space.houseCost;

  if (p.cash < cost) {
    // Building while short of cash is allowed only by opening a debt — which the rulebook forbids.
    throw new Error(`You need ${fmtMoney(cost)} in cash.`);
  }

  const isHotel = t.houses === 4;
  if (isHotel) {
    if (s.bank.hotels <= 0) throw new Error('The bank has no hotels left.');
    s.bank.hotels -= 1;
    s.bank.houses += 4; // the four houses return to the bank
    t.houses = 0;
    t.hotel = true;
  } else {
    if (s.bank.houses <= 0) throw new Error('The bank has no houses left.');
    s.bank.houses -= 1;
    t.houses = (t.houses + 1) as 1 | 2 | 3 | 4;
  }

  transfer(ctx, who, 'bank', cost, { kind: 'build', tile, count: 1 }, `${p.name} ${isHotel ? 'builds a hotel' : `builds house ${t.houses}`} on ${space.name} for ${fmtMoney(cost)}.`, ['money', 'property']);
  ctx.ev.push({ type: 'BUILD', player: who, text: `${space.name}: ${isHotel ? '1 hotel' : `${t.houses} house${t.houses > 1 ? 's' : ''}`}.`, tags: ['property'], tile });
}

export function handleSellHouse(ctx: Ctx, who: PlayerId, tile: TileIndex): void {
  const s = ctx.s;
  const check = canSellHouse(ctx.board, s, who, tile);
  if (!check.ok) throw new Error(check.message);
  const space = ownable(ctx.board, tile);
  if (!space || space.type !== 'property') throw new Error('not a street');
  const t = at(s.tiles, tile);
  const refund = houseRefund(ctx.board, tile);

  t.houses = (t.houses - 1) as 0 | 1 | 2 | 3;
  s.bank.houses += 1;
  credit(ctx, who, refund, { kind: 'sell', tile, count: 1 }, `${player(s, who).name} sells a house on ${space.name} for ${fmtMoney(refund)}.`);
  ctx.ev.push({ type: 'SELL', player: who, text: `${space.name}: ${t.houses} house${t.houses === 1 ? '' : 's'} left.`, tags: ['property'], tile });
}

export function handleSellHotel(ctx: Ctx, who: PlayerId, tile: TileIndex): void {
  const s = ctx.s;
  const check = canSellHotel(ctx.board, s, who, tile);
  if (!check.ok) throw new Error(check.message);
  const space = ownable(ctx.board, tile);
  if (!space || space.type !== 'property') throw new Error('not a street');
  const t = at(s.tiles, tile);

  const refund = hotelRefund(ctx.board, tile);
  const wanted = 4;
  const available = Math.min(wanted, s.bank.houses);
  const shortfall = wanted - available;
  // E09: the shortfall is credited at the house refund rate instead of being placed on the board.
  const bonus = shortfall * houseRefund(ctx.board, tile);

  s.bank.hotels += 1;
  s.bank.houses -= available;
  t.hotel = false;
  t.houses = available as 0 | 1 | 2 | 3 | 4;

  credit(ctx, who, refund + bonus, { kind: 'sell', tile, count: 5 }, `${player(s, who).name} sells the hotel on ${space.name} for ${fmtMoney(refund)}${bonus ? ` plus ${fmtMoney(bonus)} for houses the bank cannot supply` : ''}.`);
  ctx.ev.push({ type: 'SELL', player: who, text: `${space.name}: hotel returns ${available} house${available === 1 ? '' : 's'}.`, tags: ['property'], tile });
}

// ---------------------------------------------------------------------------------------------
// Mortgage
// ---------------------------------------------------------------------------------------------

export function handleMortgage(ctx: Ctx, who: PlayerId, tile: TileIndex): void {
  const s = ctx.s;
  const check = canMortgage(ctx.board, s, who, tile);
  if (!check.ok) throw new Error(check.message);
  const space = ownable(ctx.board, tile);
  if (!space) throw new Error('not ownable');
  at(s.tiles, tile).mortgaged = true;
  credit(ctx, who, space.mortgage, { kind: 'mortgage', tile }, `${player(s, who).name} mortgages ${space.name} for ${fmtMoney(space.mortgage)}.`);
  ctx.ev.push({ type: 'MORTGAGE', player: who, text: `${space.name} is mortgaged.`, tags: ['property'], tile });
}

export function handleUnmortgage(ctx: Ctx, who: PlayerId, tile: TileIndex): void {
  const s = ctx.s;
  const check = canUnmortgage(ctx.board, s, who, tile);
  if (!check.ok) throw new Error(check.message);
  const space = ownable(ctx.board, tile);
  if (!space) throw new Error('not ownable');
  const cost = unmortgageCost(space.mortgage);
  at(s.tiles, tile).mortgaged = false;
  transfer(ctx, who, 'bank', cost, { kind: 'unmortgage', tile }, `${player(s, who).name} lifts the mortgage on ${space.name} for ${fmtMoney(cost)}.`);
  ctx.ev.push({ type: 'UNMORTGAGE', player: who, text: `${space.name} is clear.`, tags: ['property'], tile });
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Credits cash from the bank (sale refunds, mortgages) with a log line. */
export function credit(ctx: Ctx, who: PlayerId, amount: number, cause: Parameters<typeof transfer>[4], text: string): void {
  transfer(ctx, 'bank', who, amount, cause, text, ['money']);
}
