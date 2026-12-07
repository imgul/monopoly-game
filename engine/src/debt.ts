/**
 * Debt and bankruptcy (docs/04 §8).
 *
 * The engine never liquidates for a player. Debt is only cleared by an explicit PAY_DEBT once the
 * debtor can cover it, or by DECLARE_BANKRUPTCY when they provably cannot (P9, E15).
 */

import { ownable } from './board.ts';
import { fmtMoney } from './format.ts';
import { transfer, type Ctx } from './ledger.ts';
import { canMortgage, canSellHotel, canSellHouse, hotelRefund, houseRefund } from './rules.ts';
import { startAuction } from './property.ts';
import { advanceTurn, checkGameOver, phaseAfterDecision } from './turn.ts';
import type { PlayerId } from './types.ts';
import { at, ownedTiles, player } from './util.ts';

/**
 * Take a seat out of the game and return everything it holds to the bank (docs/04 §8.3). Used by a
 * bankruptcy to the bank and by CONCEDE; a bankruptcy to a player transfers to that player instead.
 */
export function seizeToBank(ctx: Ctx, who: PlayerId): void {
  const s = ctx.s;
  for (const idx of ownedTiles(s, who)) {
    const space = ownable(ctx.board, idx);
    const t = at(s.tiles, idx);
    if (!space) continue;
    if (space.type === 'property') {
      if (t.hotel) s.bank.hotels += 1;
      else s.bank.houses += t.houses;
    }
    t.owner = null;
    t.mortgaged = false;
    t.houses = 0;
    t.hotel = false;
    s.queue.push(idx);
  }
  for (const card of s.heldCards[who] ?? []) s.decks[card.deck].order.push(card.index);
  const p = player(s, who);
  p.jailCards = 0;
  s.heldCards[who] = [];
  p.cash = 0;
}

export function handlePayDebt(ctx: Ctx): void {
  const s = ctx.s;
  const debt = s.debt;
  if (!debt) throw new Error('there is no debt to pay');
  const payer = player(s, debt.debtor);
  if (payer.cash < debt.amount) {
    throw new Error(`You still need ${fmtMoney(debt.amount - payer.cash)}.`);
  }

  const creditorName = debt.creditor === 'bank' ? 'the bank' : player(s, debt.creditor).name;
  transfer(ctx, payer.id, debt.creditor, debt.amount, debt.cause, `${payer.name} pays ${fmtMoney(debt.amount)} to ${creditorName}.`, ['money']);
  ctx.ev.push({ type: 'DEBT_PAID', player: payer.id, text: `${payer.name} clears the debt.`, tags: ['money'] });

  s.debt = null;
  s.phase = phaseAfterDecision(s);
}

/**
 * May the debtor declare bankruptcy yet? Only when they cannot possibly raise the money (E15).
 * The UI uses the same function to decide whether to enable the button and what to explain.
 */
export function canDeclareBankruptcy(ctx: Ctx): { ok: boolean; message: string; raised?: number } {
  const s = ctx.s;
  const debt = s.debt;
  if (!debt) return { ok: false, message: 'There is no debt.' };
  const canRaise = liquidationCeiling(ctx, debt.debtor);
  if (canRaise >= debt.amount) {
    return {
      ok: false,
      message: `You can still raise ${fmtMoney(canRaise)} — sell or mortgage first.`,
      raised: canRaise,
    };
  }
  return { ok: true, message: 'You cannot cover this.', raised: canRaise };
}

/** Everything the debtor could raise by selling every building and mortgaging every parcel. */
export function liquidationCeiling(ctx: Ctx, who: PlayerId): number {
  let total = player(ctx.s, who).cash;
  for (const idx of ownedTiles(ctx.s, who)) {
    const space = ownable(ctx.board, idx);
    if (!space) continue;
    const t = at(ctx.s.tiles, idx);
    if (!t.mortgaged) total += space.mortgage;
    if (space.type === 'property') {
      if (t.hotel) total += hotelRefund(ctx.board, idx);
      else total += t.houses * houseRefund(ctx.board, idx);
    }
  }
  return total;
}

export function handleDeclareBankruptcy(ctx: Ctx): void {
  const s = ctx.s;
  const debt = s.debt;
  if (!debt) throw new Error('there is no debt');
  const verdict = canDeclareBankruptcy(ctx);
  if (!verdict.ok) throw new Error(verdict.message);

  const debtor = player(s, debt.debtor);

  if (debt.creditor === 'bank') {
    // Everything returns to the bank; mortgages are cancelled; the parcels are auctioned (docs/04 §8.3).
    seizeToBank(ctx, debt.debtor);
    ctx.ev.push({ type: 'BANKRUPT', player: debtor.id, text: `${debtor.name} is bankrupt to the bank.`, tags: ['money'] });
  } else {
    // Everything of value goes to the creditor (docs/04 §8.2).
    const creditor = player(s, debt.creditor);
    for (const idx of ownedTiles(s, debt.debtor)) {
      const space = ownable(ctx.board, idx);
      const t = at(s.tiles, idx);
      if (space?.type === 'property') {
        if (t.hotel) {
          s.bank.hotels += 1;
          creditor.cash += hotelRefund(ctx.board, idx);
        } else if (t.houses > 0) {
          s.bank.houses += t.houses;
          creditor.cash += t.houses * houseRefund(ctx.board, idx);
        }
        t.houses = 0;
        t.hotel = false;
      }
      t.owner = creditor.id;
    }
    creditor.jailCards += debtor.jailCards;
    debtor.jailCards = 0;
    const moved = s.heldCards[debtor.id] ?? [];
    s.heldCards[creditor.id] = [...(s.heldCards[creditor.id] ?? []), ...moved];
    s.heldCards[debtor.id] = [];
    creditor.cash += debtor.cash;
    debtor.cash = 0;
    ctx.ev.push({
      type: 'BANKRUPT',
      player: debtor.id,
      text: `${debtor.name} is bankrupt; everything passes to ${creditor.name}.`,
      tags: ['money', 'property'],
    });
  }

  debtor.bankrupt = true;
  debtor.pos = 0;
  debtor.held = false;
  s.debt = null;
  s.trades = s.trades.filter((t) => t.from !== debtor.id && t.to !== debtor.id);

  // If it was the debtor's turn, the turn must pass on. Doing this before the game-over check keeps
  // "exactly one solvent current player" true at every point in the sequence.
  const wasTheirTurn = s.currentId === debtor.id;

  // Bank-seized parcels are auctioned before play continues.
  const next = s.queue.shift();
  if (next !== undefined) {
    startAuction(ctx, next, true);
  } else {
    s.phase = next_phase_after_bankruptcy(ctx) as typeof s.phase;
  }

  if (checkGameOver(ctx)) {
    ctx.ev.push({ type: 'GAME_OVER', text: 'The game is over.', tags: ['turn'] });
    return;
  }

  if (wasTheirTurn && s.phase !== 'AUCTION' && s.phase !== 'DEBT') {
    advanceTurn(ctx);
  }
}

function next_phase_after_bankruptcy(ctx: Ctx): 'POST_ROLL' | 'END_TURN' | 'ROLL' {
  const s = ctx.s;
  const cur = s.currentId ? player(s, s.currentId) : null;
  if (!cur || cur.bankrupt) return 'END_TURN';
  return phaseAfterDecision(s);
}

/**
 * When a debtor cannot raise a single dollar by selling, there may still be a legal move (a trade), so
 * the engine never short-circuits. This helper exists for the dock: it lists the quickest three ways to
 * close the gap, which is what docs/07 §4.2 asks the debt panel to show.
 */
export function raiseSuggestions(ctx: Ctx, who: PlayerId): string[] {
  const out: { cash: number; text: string }[] = [];
  for (const idx of ownedTiles(ctx.s, who)) {
    const space = ownable(ctx.board, idx);
    if (!space) continue;
    const name = ctx.board.spaces[idx]?.name ?? 'a parcel';
    if (space.type === 'property') {
      if (canSellHotel(ctx.board, ctx.s, who, idx).ok) out.push({ cash: hotelRefund(ctx.board, idx), text: `Sell the hotel on ${name}` });
      if (canSellHouse(ctx.board, ctx.s, who, idx).ok) out.push({ cash: houseRefund(ctx.board, idx), text: `Sell a house on ${name}` });
    }
    if (canMortgage(ctx.board, ctx.s, who, idx).ok) out.push({ cash: space.mortgage, text: `Mortgage ${name}` });
  }
  return out
    .sort((a, b) => b.cash - a.cash)
    .slice(0, 3)
    .map((s) => `${s.text} (+${fmtMoney(s.cash)})`);
}
