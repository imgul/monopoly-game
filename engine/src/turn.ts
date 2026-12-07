/**
 * Turn flow: rolling, doubles, Holding, and advancing to the next seat (docs/04 §2, §9, §11).
 */

import { fmtMoney } from './format.ts';
import type { Ctx } from './ledger.ts';
import { moveBy, openDebt, paySalary, resolveLanding, sendToHolding } from './resolve.ts';
import { netWorth } from './rules.ts';
import { rollDice } from './rng.ts';
import { GO_FINE, type GameState, type PlayerId } from './types.ts';
import { aliveCount, at, current, player, solvent } from './util.ts';

export const MAX_DOUBLES = 3;

export function lastRollWasDouble(s: GameState): boolean {
  return s.roll !== null && s.roll[0] === s.roll[1];
}

/**
 * The phase a decision returns to: a pending double grants another roll, otherwise the player is in
 * POST_ROLL (free to build/trade/mortgage, then end the turn). One function so every decision path
 * agrees — buying on a double must not silently eat the extra roll.
 */
export function phaseAfterDecision(s: GameState): 'ROLL' | 'POST_ROLL' {
  const p = current(s);
  if (!p) return 'POST_ROLL';
  if (p.held) return 'POST_ROLL';
  return s.doubles > 0 ? 'ROLL' : 'POST_ROLL';
}

/** Called whenever the phase settles after a landing. */
export function settleAfterLanding(ctx: Ctx, opts: { extraRollAllowed: boolean }): void {
  const s = ctx.s;
  const p = current(s);
  if (!p) return;
  if (s.phase !== 'POST_ROLL' && s.phase !== 'PURCHASE' && s.phase !== 'AUCTION' && s.phase !== 'DEBT') {
    // the landing opened a blocking decision; leave the phase as set
  }
  if (s.phase === 'PURCHASE' || s.phase === 'AUCTION' || s.phase === 'DEBT') return;
  s.phase = opts.extraRollAllowed && s.doubles > 0 && !p.held ? 'ROLL' : 'POST_ROLL';
}

// ---------------------------------------------------------------------------------------------
// Roll
// ---------------------------------------------------------------------------------------------

export function handleRoll(ctx: Ctx): void {
  const s = ctx.s;
  const p = current(s) as ReturnType<typeof player>;

  const { dice, seed } = (ctx.roll ?? rollDice)(s.rng);
  s.rng = seed;
  s.roll = dice;
  s.lastRollForRent = dice[0] + dice[1];
  const isDouble = dice[0] === dice[1];

  s.doubles = isDouble ? s.doubles + 1 : 0;

  ctx.ev.push({
    type: 'ROLL',
    player: p.id,
    text: `${p.name} rolls ${dice[0]} + ${dice[1]} = ${s.lastRollForRent}${isDouble ? ' (doubles)' : ''}.`,
    tags: ['turn'],
    amount: s.lastRollForRent,
  });

  // Third double in a row sends the player to Holding before moving (docs/04 §11, E19).
  if (s.doubles >= MAX_DOUBLES) {
    s.doubles = 0;
    sendToHolding(ctx, p.id, `${p.name} rolls a third double and is sent to HOLDING.`);
    s.phase = 'END_TURN';
    return;
  }

  moveBy(ctx, p.id, s.lastRollForRent);
  const outcome = resolveLanding(ctx);

  if (outcome.blocked) return;
  if (outcome.endTurn) {
    s.phase = 'END_TURN';
    return;
  }
  s.phase = isDouble ? 'ROLL' : 'POST_ROLL';
}

/** ROLL_FOR_DOUBLES while in Holding (docs/04 §9). */
export function handleRollForDoubles(ctx: Ctx): void {
  const s = ctx.s;
  const p = current(s) as ReturnType<typeof player>;

  const { dice, seed } = (ctx.roll ?? rollDice)(s.rng);
  s.rng = seed;
  s.roll = dice;
  s.lastRollForRent = dice[0] + dice[1];
  const isDouble = dice[0] === dice[1];

  ctx.ev.push({
    type: 'ROLL',
    player: p.id,
    text: `${p.name} rolls ${dice[0]} + ${dice[1]} = ${s.lastRollForRent}${isDouble ? ' (doubles)' : ''}.`,
    tags: ['turn'],
    amount: s.lastRollForRent,
  });

  if (isDouble) {
    p.held = false;
    p.heldTurns = 0;
    ctx.ev.push({ type: 'RELEASED', player: p.id, text: `${p.name} rolls doubles and leaves HOLDING.`, tags: ['turn'] });
    // Doubles that free you do not earn another roll (E20).
    s.doubles = 0;
    moveBy(ctx, p.id, s.lastRollForRent);
    const out = resolveLanding(ctx);
    if (out.blocked) return;
    s.phase = out.endTurn ? 'END_TURN' : 'POST_ROLL';
    return;
  }

  p.heldTurns += 1;
  if (p.heldTurns >= 3) {
    // Third failed attempt: the fine is mandatory and the player moves by the roll (E21).
    releaseWithFine(ctx, p.id);
    moveBy(ctx, p.id, s.lastRollForRent);
    const out = resolveLanding(ctx);
    if (out.blocked) return;
    s.phase = out.endTurn ? 'END_TURN' : 'POST_ROLL';
    return;
  }

  ctx.ev.push({ type: 'RELEASED', player: p.id, text: `${p.name} stays in HOLDING (attempt ${p.heldTurns} of 3).`, tags: ['turn'] });
  s.phase = 'END_TURN';
}

function releaseWithFine(ctx: Ctx, who: PlayerId): void {
  const p = player(ctx.s, who);
  p.held = false;
  p.heldTurns = 0;
  if (p.cash >= GO_FINE) {
    p.cash -= GO_FINE;
    ctx.ev.push({
      type: 'RELEASED',
      player: who,
      text: `${p.name} pays ${fmtMoney(GO_FINE)} on the third attempt and moves.`,
      tags: ['turn', 'money'],
      cash: { from: who, to: 'bank', amount: GO_FINE, cause: { kind: 'holdingFine' } },
    });
  } else {
    ctx.ev.push({ type: 'RELEASED', player: who, text: `${p.name} cannot pay the ${fmtMoney(GO_FINE)} fine and owes the bank.`, tags: ['turn', 'money'] });
    openDebt(ctx, who, 'bank', GO_FINE, { kind: 'holdingFine' });
  }
}

/** Pays the $50 fine at the start of a held turn, then rolls normally (docs/04 §9). */
export function handlePayFine(ctx: Ctx): void {
  const s = ctx.s;
  const p = current(s) as ReturnType<typeof player>;
  p.cash -= GO_FINE;
  p.held = false;
  p.heldTurns = 0;
  ctx.ev.push({
    type: 'RELEASED',
    player: p.id,
    text: `${p.name} pays ${fmtMoney(GO_FINE)} and leaves HOLDING.`,
    tags: ['turn', 'money'],
    cash: { from: p.id, to: 'bank', amount: GO_FINE, cause: { kind: 'holdingFine' } },
  });
  s.phase = 'ROLL';
}

/** Return one held Get-out-of-Holding card to the bottom of the pile it came from (docs/04 §9). */
export function returnHeldCard(ctx: Ctx, who: PlayerId): void {
  const s = ctx.s;
  const held = s.heldCards[who] ?? [];
  const card = held.pop();
  s.heldCards[who] = held;
  if (card) {
    s.decks[card.deck].order.push(card.index);
    return;
  }
  // A card acquired through a trade from a seat that forgot its index: return it to the civic pile, but
  // only if that pile is genuinely missing a card, so conservation is never broken by the fallback.
  const localJail = ctx.board.decks.civic.findIndex((c) => c.effect.kind === 'jailCard');
  if (localJail >= 0 && !s.decks.civic.order.includes(localJail) && !s.decks.civic.discard.includes(localJail)) {
    s.decks.civic.order.push(localJail);
  }
}

export function handleUseJailCard(ctx: Ctx): void {
  const s = ctx.s;
  const p = current(s) as ReturnType<typeof player>;
  if (p.jailCards < 1) throw new Error('You have no Get out of Holding card.');

  p.jailCards -= 1;
  p.held = false;
  p.heldTurns = 0;

  // The card goes to the bottom of the pile it came from, which is why the seat remembers the index.
  returnHeldCard(ctx, p.id);

  ctx.ev.push({
    type: 'RELEASED',
    player: p.id,
    text: `${p.name} uses a Get out of Holding card and leaves HOLDING.`,
    tags: ['turn'],
  });
  s.phase = 'ROLL';
}

// ---------------------------------------------------------------------------------------------
// Ending a turn
// ---------------------------------------------------------------------------------------------

export function handleEndTurn(ctx: Ctx): void {
  ctx.s.phase = 'END_TURN';
}

/**
 * Advances to the next solvent player. Called by the reducer when the phase is END_TURN, and by
 * settling code after bankruptcy. Returns the new current player id.
 */
export function advanceTurn(ctx: Ctx): void {
  const s = ctx.s;
  const finishedId = s.currentId;
  const finished = finishedId ? player(s, finishedId) : null;
  if (finished) {
    // A player who ended the turn in Holding stays held; otherwise clear spot flags.
    s.doubles = 0;
    s.roll = null;
  }

  const order = s.players;
  const start = finishedId ? order.findIndex((p) => p.id === finishedId) : -1;
  let nextId: PlayerId | null = null;
  for (let step = 1; step <= order.length; step++) {
    const cand = at(order, (start + step + order.length) % order.length);
    if (!cand.bankrupt) {
      nextId = cand.id;
      break;
    }
  }
  if (!nextId) {
    finishGame(ctx);
    return;
  }

  // Round counter: every time the turn passes back to (or beyond) the first seat.
  if (finishedId) {
    const nextIdx = order.findIndex((p) => p.id === nextId);
    if (nextIdx <= start) s.round += 1;
  }

  s.turn += 1;
  s.currentId = nextId;
  s.pendingPurchase = null;
  s.roll = null;
  s.doubles = 0;
  const next = player(s, nextId);
  s.phase = next.held ? 'HELD' : 'ROLL';

  ctx.ev.push({
    type: 'TURN_ENDED',
    player: nextId,
    text: `It is ${next.name}'s turn.`,
    tags: ['turn'],
  });

  if (s.settings.roundCap !== null && s.round > s.settings.roundCap) {
    finishByNetWorth(ctx);
  }
}

// ---------------------------------------------------------------------------------------------
// Game over
// ---------------------------------------------------------------------------------------------

export function checkGameOver(ctx: Ctx): boolean {
  if (ctx.s.phase === 'GAME_OVER') return true;
  if (aliveCount(ctx.s) <= 1) {
    finishGame(ctx);
    return true;
  }
  return false;
}

export function finishGame(ctx: Ctx): void {
  const s = ctx.s;
  const alive = solvent(s);
  const winner = alive.length === 1 ? (alive[0] as { id: PlayerId }).id : (alive[0]?.id ?? null);
  s.winner = winner;
  s.phase = 'GAME_OVER';
  s.standings = standings(ctx);
  const name = winner ? player(s, winner).name : 'nobody';
  ctx.ev.push({ type: 'GAME_OVER', player: winner ?? undefined, text: `${name} wins the city.`, tags: ['turn'] });
}

export function finishByNetWorth(ctx: Ctx): void {
  const s = ctx.s;
  const table = standings(ctx);
  s.standings = table;
  s.winner = table[0]?.id ?? null;
  s.phase = 'GAME_OVER';
  const name = s.winner ? player(s, s.winner).name : 'nobody';
  ctx.ev.push({ type: 'GAME_OVER', player: s.winner ?? undefined, text: `${name} wins on net worth after ${s.settings.roundCap} rounds.`, tags: ['turn'] });
}

export function standings(ctx: Ctx): { id: PlayerId; netWorth: number }[] {
  return solvent(ctx.s)
    .map((p) => ({ id: p.id, netWorth: netWorth(ctx.board, ctx.s, p.id) }))
    .sort((a, b) => b.netWorth - a.netWorth);
}

export { paySalary };
