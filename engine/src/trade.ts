/**
 * Trading (docs/04 §10).
 *
 * Offers are drafts validated at proposal time and re-validated atomically at acceptance. Buildings are
 * never tradable; a mortgaged property may be traded and keeps its mortgage.
 */

import { ownable } from './board.ts';
import { fmtMoney } from './format.ts';
import { transfer, type Ctx } from './ledger.ts';
import { groupHasBuildings, groupTiles } from './rules.ts';
import type { PlayerId, TileIndex, Trade, TradeDraft } from './types.ts';
import { at, player } from './util.ts';

export type TradeCheck = { ok: true } | { ok: false; code: string; message: string };

export function validateTradeDraft(ctx: Ctx, draft: TradeDraft): TradeCheck {
  const { s } = ctx;
  const from = s.players.find((p) => p.id === draft.from);
  const to = s.players.find((p) => p.id === draft.to);
  if (!from || !to) return fail('TRADE_PLAYERS', 'That player is not at the table.');
  if (from.bankrupt || to.bankrupt) return fail('TRADE_BANKRUPT', 'A player who is out cannot trade.');
  if (from.id === to.id) return fail('TRADE_SELF', 'You cannot trade with yourself.');
  if (!Number.isInteger(draft.giveCash) || !Number.isInteger(draft.getCash)) return fail('TRADE_CASH', 'Cash amounts must be whole dollars.');
  if (draft.giveCash < 0 || draft.getCash < 0) return fail('TRADE_CASH', 'Cash amounts cannot be negative.');
  if (draft.giveCash > from.cash) return fail('TRADE_CASH', `You only have ${fmtMoney(from.cash)}.`);
  if (draft.getCash > to.cash) return fail('TRADE_CASH', `${to.name} only has ${fmtMoney(to.cash)}.`);

  const ownAll = (ids: TileIndex[], who: PlayerId): TradeCheck => {
    for (const id of ids) {
      const t = at(s.tiles, id);
      if (t.owner !== who) return fail('TRADE_NOT_OWNER', `You do not own ${ctx.board.spaces[id]?.name ?? 'that parcel'}.`);
      const space = ownable(ctx.board, id);
      if (space?.type === 'property' && groupHasBuildings(s, groupTiles(ctx.board, space.group))) {
        return fail('TRADE_BUILDINGS', `Sell the buildings in ${ctx.board.groups[space.group]?.name ?? 'that neighbourhood'} first.`);
      }
    }
    return { ok: true };
  };

  const a = ownAll(draft.giveTiles, from.id);
  if (!a.ok) return a;
  const b = ownAll(draft.getTiles, to.id);
  if (!b.ok) return b;

  if (new Set([...draft.giveTiles, ...draft.getTiles]).size !== draft.giveTiles.length + draft.getTiles.length) {
    return fail('TRADE_DUPLICATE', 'A parcel appears twice in this offer.');
  }
  if (draft.giveJailCards > from.jailCards) return fail('TRADE_CARDS', 'You do not hold that many cards.');
  if (draft.getJailCards > to.jailCards) return fail('TRADE_CARDS', `${to.name} does not hold that many cards.`);

  const empty =
    draft.giveTiles.length === 0 && draft.getTiles.length === 0 && draft.giveCash === 0 && draft.getCash === 0 &&
    draft.giveJailCards === 0 && draft.getJailCards === 0;
  if (empty) return fail('TRADE_EMPTY', 'An offer needs at least one thing in it.');

  return { ok: true };
}

export function handleProposeTrade(ctx: Ctx, draft: TradeDraft): void {
  const { s } = ctx;
  const check = validateTradeDraft(ctx, draft);
  if (!check.ok) throw new Error(check.message);

  // One pending offer per pair; a new offer replaces the old one.
  s.trades = s.trades.filter((t) => !(t.from === draft.from && t.to === draft.to));
  const trade: Trade = { ...draft, id: `t${s.logSeq + 1}-${draft.from}-${draft.to}`, turn: s.turn };
  s.trades.push(trade);

  const from = player(s, draft.from);
  const to = player(s, draft.to);
  ctx.ev.push({
    type: 'TRADE_PROPOSED',
    player: from.id,
    text: `${from.name} proposes a trade to ${to.name}: ${summarise(ctx, draft)}.`,
    tags: ['trades'],
  });
}

export function handleAcceptTrade(ctx: Ctx, id: string, actor: PlayerId): void {
  const { s } = ctx;
  const trade = s.trades.find((t) => t.id === id);
  if (!trade) throw new Error('that offer no longer exists');

  // Re-validate atomically: cash and ownership may have changed since the proposal.
  const draft: TradeDraft = {
    from: trade.from,
    to: trade.to,
    giveTiles: trade.giveTiles,
    getTiles: trade.getTiles,
    giveCash: trade.giveCash,
    getCash: trade.getCash,
    giveJailCards: trade.giveJailCards,
    getJailCards: trade.getJailCards,
  };
  const check = validateTradeDraft(ctx, draft);
  s.trades = s.trades.filter((t) => t.id !== id);
  if (!check.ok) {
    // Offers go stale because a player spent the cash or traded the parcel away. That is a normal
    // outcome, not an error: cancel the offer and tell the table (docs/04 §11).
    ctx.ev.push({ type: 'TRADE_REJECTED', player: actor, text: `The offer is cancelled: ${check.message}`, tags: ['trades'] });
    return;
  }

  const from = player(s, trade.from);
  const to = player(s, trade.to);

  if (trade.giveCash > 0) transfer(ctx, from.id, to.id, trade.giveCash, { kind: 'trade', id }, `${from.name} pays ${to.name} ${fmtMoney(trade.giveCash)} as part of the trade.`, ['trades', 'money']);
  if (trade.getCash > 0) transfer(ctx, to.id, from.id, trade.getCash, { kind: 'trade', id }, `${to.name} pays ${from.name} ${fmtMoney(trade.getCash)} as part of the trade.`, ['trades', 'money']);

  for (const tile of trade.giveTiles) at(s.tiles, tile).owner = to.id;
  for (const tile of trade.getTiles) at(s.tiles, tile).owner = from.id;

  // Move the physical cards too, so a used card returns to the right pile (docs/04 §12).
  const fromHeld = s.heldCards[from.id] ?? [];
  const toHeld = s.heldCards[to.id] ?? [];
  const given = fromHeld.splice(0, trade.giveJailCards);
  const taken = toHeld.splice(0, trade.getJailCards);
  toHeld.push(...given);
  fromHeld.push(...taken);
  s.heldCards[from.id] = fromHeld;
  s.heldCards[to.id] = toHeld;

  from.jailCards -= trade.giveJailCards;
  to.jailCards += trade.giveJailCards;
  to.jailCards -= trade.getJailCards;
  from.jailCards += trade.getJailCards;

  ctx.ev.push({
    type: 'TRADE_ACCEPTED',
    player: actor,
    text: `${to.name} accepts. ${summarise(ctx, draft)}.`,
    tags: ['trades', 'property'],
  });
}

export function handleRejectTrade(ctx: Ctx, id: string, actor: PlayerId): void {
  const { s } = ctx;
  const trade = s.trades.find((t) => t.id === id);
  s.trades = s.trades.filter((t) => t.id !== id);
  if (trade) {
    ctx.ev.push({ type: 'TRADE_REJECTED', player: actor, text: `${player(s, actor).name} declines the trade.`, tags: ['trades'] });
  }
}

export function handleWithdrawTrade(ctx: Ctx, id: string, actor: PlayerId): void {
  const { s } = ctx;
  s.trades = s.trades.filter((t) => t.id !== id);
  ctx.ev.push({ type: 'TRADE_WITHDRAWN', player: actor, text: `${player(s, actor).name} withdraws their offer.`, tags: ['trades'] });
}

function summarise(ctx: Ctx, d: TradeDraft): string {
  const parts: string[] = [];
  const name = (i: number) => ctx.board.spaces[i]?.name ?? `space ${i}`;
  if (d.giveTiles.length) parts.push(d.giveTiles.map(name).join(', '));
  if (d.giveCash) parts.push(fmtMoney(d.giveCash));
  if (d.giveJailCards) parts.push(`${d.giveJailCards} card${d.giveJailCards > 1 ? 's' : ''}`);
  const give = parts.length ? parts.join(' + ') : 'nothing';
  const get: string[] = [];
  if (d.getTiles.length) get.push(d.getTiles.map(name).join(', '));
  if (d.getCash) get.push(fmtMoney(d.getCash));
  if (d.getJailCards) get.push(`${d.getJailCards} card${d.getJailCards > 1 ? 's' : ''}`);
  return `${give} for ${get.length ? get.join(' + ') : 'nothing'}`;
}

function fail(code: string, message: string): TradeCheck {
  return { ok: false, code, message };
}
