/**
 * Landing resolution (docs/04 §2.1) and card effects (docs/04 §12).
 *
 * `resolveLanding` is called after movement and is safe to recurse into: a card may move a player onto
 * another space, which resolves in turn. Depth is bounded (MAX_CHAIN) so a pathological board cannot
 * loop. All transient values the pipeline needs live in the state, never in module scope, because one
 * server process runs many games concurrently.
 */

import { nearestOfType, ownable } from './board.ts';
import { fmtMoney } from './format.ts';
import { transfer, type Ctx } from './ledger.ts';
import { computeRent } from './rules.ts';
import { cardOf } from './state.ts';
import {
  BOARD_SIZE,
  CORNER,
  type Board,
  type Cause,
  type DeckId,
  type GameState,
  type LandingOutcome,
  type PlayerId,
  type Space,
} from './types.ts';
import { at, player } from './util.ts';

const MAX_CHAIN = 4;

// ---------------------------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------------------------

/** Moves a player forward, crediting salary for each crossing of START. Returns the walked path. */
export function moveBy(ctx: Ctx, who: PlayerId, delta: number, opts: { salary?: boolean } = {}): number[] {
  const p = player(ctx.s, who);
  const from = p.pos;
  const steps = ((delta % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
  const path: number[] = [];
  for (let i = 1; i <= steps; i++) path.push((from + i) % BOARD_SIZE);

  const crossedStart = steps > 0 && from + steps >= BOARD_SIZE;
  if (path.length) p.pos = at(path, path.length - 1);

  if (path.length) {
    ctx.ev.push({
      type: 'MOVE',
      player: who,
      text: `${p.name} moves ${steps} to ${nameOf(ctx.board, p.pos)}.`,
      tags: ['turn'],
      path,
      tile: p.pos,
    });
  }
  if (crossedStart && opts.salary !== false) paySalary(ctx, who);
  return path;
}

/** Advances a player to a space (forward only), with salary only if START was actually passed. */
export function advanceTo(ctx: Ctx, who: PlayerId, tile: number, opts: { salary?: boolean } = {}): void {
  const p = player(ctx.s, who);
  const from = p.pos;
  const steps = ((tile - from) % BOARD_SIZE + BOARD_SIZE) % BOARD_SIZE;
  const crossedStart = steps > 0 && from + steps >= BOARD_SIZE;
  p.pos = tile;
  ctx.ev.push({
    type: 'MOVE',
    player: who,
    text: `${p.name} advances to ${nameOf(ctx.board, tile)}.`,
    tags: ['turn'],
    path: steps > 12 ? [tile] : Array.from({ length: steps }, (_, i) => (from + i + 1) % BOARD_SIZE),
    tile,
  });
  if (crossedStart && opts.salary !== false) paySalary(ctx, who);
}

/** Teleports a player (a summons), never paying salary. */
export function teleport(ctx: Ctx, who: PlayerId, tile: number): void {
  const p = player(ctx.s, who);
  p.pos = tile;
  ctx.ev.push({
    type: 'MOVE',
    player: who,
    text: `${p.name} moves directly to ${nameOf(ctx.board, tile)}.`,
    tags: ['turn'],
    path: [tile],
    tile,
  });
}

export function paySalary(ctx: Ctx, who: PlayerId): void {
  const name = player(ctx.s, who).name;
  transfer(ctx, 'bank', who, ctx.board.salary, { kind: 'salary' }, `${name} passes START and collects ${fmtMoney(ctx.board.salary)}.`);
}

function nameOf(board: Board, idx: number): string {
  return board.spaces[idx]?.name ?? `space ${idx}`;
}

// ---------------------------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------------------------

export function resolveLanding(ctx: Ctx): LandingOutcome {
  return resolveTile(ctx, 0);
}

/** The rent multiplier applied by a "nearest utility/transit" card, consumed by the next rent. */
function takeMultiplier(ctx: Ctx): number | null {
  const m = ctx.s.rentMultiplier;
  ctx.s.rentMultiplier = null;
  return m;
}

function resolveTile(ctx: Ctx, depth: number): LandingOutcome {
  if (depth > MAX_CHAIN) return { blocked: false };

  const { s, board } = ctx;
  const p = player(s, s.currentId as PlayerId);
  const space = at(board.spaces, p.pos);

  ctx.ev.push({ type: 'LAND', player: p.id, text: `${p.name} lands on ${space.name}.`, tags: ['turn'], tile: p.pos });

  switch (space.type) {
    case 'property':
    case 'transit':
    case 'utility':
      return resolveOwnable(ctx, space);

    case 'tax': {
      const amount = taxAmount(ctx, space.name, space.amount);
      return payBank(ctx, p.id, amount, { kind: 'tax', name: space.name }, `${p.name} pays the ${space.name} of ${fmtMoney(amount)}.`);
    }

    case 'deck':
      return drawCard(ctx, space.deck, depth);

    case 'corner':
      switch (space.corner) {
        case 'summons':
          sendToHolding(ctx, p.id, `${p.name} is summoned to HOLDING.`);
          return { blocked: false, endTurn: true };
        case 'park': {
          if (s.settings.freeParkingPot && s.freeParkingPot > 0) {
            const pot = s.freeParkingPot;
            s.freeParkingPot = 0;
            transfer(ctx, 'bank', p.id, pot, { kind: 'tax', name: 'PARK pot' }, `${p.name} takes the PARK pot of ${fmtMoney(pot)}.`);
          }
          return { blocked: false };
        }
        default:
          return { blocked: false };
      }

    default:
      return { blocked: false };
  }
}

function taxAmount(ctx: Ctx, name: string, flat: number): number {
  if (ctx.s.settings.incomeTax !== 'percent') return flat;
  // E33: the 10% option applies to the Income Tax space only, which boards name "City Levy".
  if (!/levy|income/i.test(name)) return flat;
  // Reuse netWorth without importing the rules module twice at the top for one call.
  return Math.min(flat * 4, Math.ceil(percentOfNetWorth(ctx, ctx.s.currentId as PlayerId) / 10) * 10);
}

function percentOfNetWorth(ctx: Ctx, who: PlayerId): number {
  let total = player(ctx.s, who).cash;
  for (const [idx, t] of ctx.s.tiles.entries()) {
    if (t.owner !== who) continue;
    const space = ownable(ctx.board, idx);
    if (!space) continue;
    total += t.mortgaged ? Math.floor(space.price / 2) : space.price;
    if (space.type === 'property') total += (t.hotel ? 5 : t.houses) * space.houseCost;
  }
  return Math.floor(total / 10);
}

function resolveOwnable(ctx: Ctx, space: Space): LandingOutcome {
  const { s } = ctx;
  const p = player(s, s.currentId as PlayerId);
  const t = at(s.tiles, space.idx);
  const own = ownable(ctx.board, space.idx);
  if (!own) return { blocked: false };

  if (!t.owner) {
    // E01: an unaffordable landing goes straight to auction rather than offering a purchase.
    s.pendingPurchase = { tile: space.idx, by: p.id };
    s.phase = 'PURCHASE';
    s.rentMultiplier = takeMultiplier(ctx);
    ctx.ev.push({
      type: 'PURCHASE_OFFERED',
      player: p.id,
      text: p.cash >= own.price
        ? `${p.name} may buy ${space.name} for ${fmtMoney(own.price)}.`
        : `${p.name} cannot afford ${space.name} (${fmtMoney(own.price)}), so it goes to auction.`,
      tags: ['property'],
      tile: space.idx,
      amount: own.price,
    });
    return { blocked: true };
  }

  if (t.owner === p.id) return { blocked: false };

  const multiplier = takeMultiplier(ctx);
  if (t.mortgaged) {
    if (multiplier !== null) ctx.ev.push({ type: 'LAND', player: p.id, text: `${space.name} is mortgaged — no rent.`, tags: ['money'], tile: space.idx });
    return { blocked: false };
  }

  const rent = computeRent(ctx.board, s, space.idx, p.id, s.lastRollForRent);
  let amount = rent.amount;
  let basis = rent.basis;
  if (multiplier !== null && rent.amount > 0) {
    // "Pay double rent" / "10 × dice" from a card overrides the printed rent.
    const space2 = ownable(ctx.board, space.idx);
    amount = space2?.type === 'utility' ? multiplier * s.lastRollForRent : rent.amount * multiplier;
    basis = `card: ${multiplier}×`;
  }
  if (amount <= 0) return { blocked: false };

  const owner = player(s, t.owner);
  if (p.cash >= amount) {
    transfer(ctx, p.id, owner.id, amount, { kind: 'rent', tile: space.idx }, `${p.name} pays ${fmtMoney(amount)} rent to ${owner.name} for ${space.name} (${basis}).`);
    return { blocked: false };
  }
  openDebt(ctx, p.id, owner.id, amount, { kind: 'rent', tile: space.idx });
  return { blocked: true };
}

// ---------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------

export function drawCard(ctx: Ctx, deck: DeckId, depth: number): LandingOutcome {
  const { s, board } = ctx;
  const p = player(s, s.currentId as PlayerId);
  const deckState = s.decks[deck];

  if (deckState.order.length === 0) {
    if (deckState.discard.length === 0) return { blocked: false };
    // Every card of a deck can be held by players (jail cards), so an empty deck is legal but rare.
    // Deterministic reshuffle: reuse the room cursor and write it back (docs/04 §12).
    const pool = [...deckState.order, ...deckState.discard];
    let cursor = s.rng;
    for (let i = pool.length - 1; i > 0; i--) {
      cursor = (Math.imul(cursor ^ (cursor >>> 13), 0x5bd1e995) + i) | 0;
      const j = Math.abs(cursor) % (i + 1);
      const tmp = at(pool, i);
      pool[i] = at(pool, j);
      pool[j] = tmp;
    }
    deckState.order = pool;
    deckState.discard = [];
    s.rng = cursor;
  }

  const index = deckState.order.shift();
  if (index === undefined) return { blocked: false };
  const card = cardOf(board, deck, index);

  ctx.ev.push({
    type: 'CARD_DRAWN',
    player: p.id,
    text: `${p.name} draws ${deck.toUpperCase()}: ${card.text}`,
    tags: ['cards'],
    card: { deck, id: card.id, text: card.text },
  });

  const cause: Cause = { kind: 'card', cardId: card.id, deck };
  const effect = card.effect;

  switch (effect.kind) {
    case 'cash': {
      if (effect.amount > 0) {
        transfer(ctx, 'bank', p.id, effect.amount, cause, `${p.name} collects ${fmtMoney(effect.amount)}.`, ['cards', 'money']);
        break;
      }
      const out = payBank(ctx, p.id, -effect.amount, cause, `${p.name} pays ${fmtMoney(-effect.amount)}.`, ['cards']);
      if (out.blocked) return finish(ctx, deck, index, out);
      break;
    }

    case 'eachPlayer': {
      const amt = Math.abs(effect.amount);
      // The drawer settles this card by themselves: every transfer here is between the drawer and one
      // other seat, so a payer who cannot cover it simply enters DEBT with the drawer and the card is
      // consumed (docs/04 §12). Only one debt can be open at a time, so the rest of the card waits with it.
      for (const other of s.players) {
        if (other.id === p.id || other.bankrupt) continue;
        const payer = effect.amount < 0 ? p : other;
        const payee = effect.amount < 0 ? other : p;
        if (payer.cash < amt) {
          openDebt(ctx, payer.id, payee.id, amt, cause);
          return finish(ctx, deck, index, { blocked: true });
        }
        const text = `${payer.name} pays ${payee.name} ${fmtMoney(amt)}.`;
        transfer(ctx, payer.id, payee.id, amt, cause, text, ['cards', 'money']);
      }
      break;
    }

    case 'jailCard': {
      p.jailCards += 1;
      const held = ctx.s.heldCards[p.id] ?? [];
      held.push({ deck, index });
      ctx.s.heldCards[p.id] = held;
      ctx.ev.push({ type: 'CARD_APPLIED', player: p.id, text: `${p.name} keeps a Get out of Holding card.`, tags: ['cards'] });
      return { blocked: false }; // leaves the deck, so it is not returned
    }

    case 'jail':
      sendToHolding(ctx, p.id, `${p.name} is sent to HOLDING.`);
      return finish(ctx, deck, index, { blocked: false, endTurn: true });

    case 'move':
      moveBy(ctx, p.id, effect.delta, { salary: false });
      return finish(ctx, deck, index, resolveTile(ctx, depth + 1));

    case 'moveTo':
      advanceTo(ctx, p.id, effect.tile, { salary: effect.collectSalary !== false });
      return finish(ctx, deck, index, resolveTile(ctx, depth + 1));

    case 'moveToNearest': {
      const target = nearestOfType(board, p.pos, effect.type);
      advanceTo(ctx, p.id, target, { salary: true });
      s.rentMultiplier = effect.rentMultiplier;
      return finish(ctx, deck, index, resolveTile(ctx, depth + 1));
    }

    case 'repairs': {
      const bill = repairBill(ctx, p.id, effect.perHouse, effect.perHotel);
      if (bill === 0) {
        ctx.ev.push({ type: 'CARD_APPLIED', player: p.id, text: `${p.name} has nothing to repair.`, tags: ['cards'] });
        break;
      }
      const out = payBank(ctx, p.id, bill, cause, `${p.name} pays ${fmtMoney(bill)} for repairs.`, ['cards']);
      if (out.blocked) return finish(ctx, deck, index, out);
      break;
    }
  }

  return finish(ctx, deck, index, { blocked: false });
}

/** Return a resolved card to the bottom of its deck and pass the outcome through. */
function finish(ctx: Ctx, deck: DeckId, index: number, outcome: LandingOutcome): LandingOutcome {
  ctx.s.decks[deck].discard.push(index);
  return outcome;
}

function repairBill(ctx: Ctx, who: PlayerId, perHouse: number, perHotel: number): number {
  let houses = 0;
  let hotels = 0;
  for (const t of ctx.s.tiles) {
    if (t.owner !== who) continue;
    if (t.hotel) hotels += 1;
    else houses += t.houses;
  }
  return houses * perHouse + hotels * perHotel;
}

// ---------------------------------------------------------------------------------------------
// Primitives shared with actions
// ---------------------------------------------------------------------------------------------

export function sendToHolding(ctx: Ctx, who: PlayerId, text: string): void {
  const p = player(ctx.s, who);
  p.pos = CORNER.HOLDING;
  p.held = true;
  p.heldTurns = 0;
  ctx.s.doubles = 0;
  ctx.ev.push({ type: 'JAILED', player: who, text, tags: ['turn'], tile: CORNER.HOLDING });
}

/** Pays the bank, opening a debt when the player cannot cover it. */
export function payBank(ctx: Ctx, who: PlayerId, amount: number, cause: Cause, text: string, tags: ['money'] | ['cards'] | ['cards', 'money'] = ['money']): LandingOutcome {
  const p = player(ctx.s, who);
  if (p.cash >= amount) {
    transfer(ctx, who, 'bank', amount, cause, text, tags);
    return { blocked: false };
  }
  openDebt(ctx, who, 'bank', amount, cause);
  return { blocked: true };
}

export function openDebt(ctx: Ctx, debtor: PlayerId, creditor: 'bank' | PlayerId, amount: number, cause: Cause): void {
  const s = ctx.s;
  s.debt = { debtor, creditor, amount, cause };
  s.phase = 'DEBT';
  const creditorName = creditor === 'bank' ? 'the bank' : player(s, creditor).name;
  ctx.ev.push({
    type: 'DEBT_OPENED',
    player: debtor,
    text: `${player(s, debtor).name} owes ${fmtMoney(amount)} to ${creditorName} and must raise it.`,
    tags: ['money'],
    amount,
  });
}

/** True when the given player is the one the game is awaiting. */
export function isActor(s: GameState, who: PlayerId): boolean {
  return s.currentId === who;
}
