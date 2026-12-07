/**
 * The money ledger.
 *
 * Every cash movement in the game goes through `transfer()`, which writes the balance and emits one
 * `CASH` event carrying a `cause`. That is what makes docs/02 P6 ("money must be legible") and
 * invariant 12 ("every delta has a log entry") structural rather than aspirational.
 */

import type { Cause, GameEvent, GameState, LogTag, PlayerId } from './types.ts';
import { player } from './util.ts';

export interface Ctx {
  board: import('./types.ts').Board;
  s: GameState;
  ev: GameEvent[];
  /**
   * Injectable dice source. Production omits it and the seeded RNG is used; tests pass a script so a
   * scenario can say `dice([3, 4])` instead of hunting for a lucky seed. It never changes the state
   * shape, so purity is preserved.
   */
  roll?: ((seed: number) => { dice: [number, number]; seed: number }) | undefined;
}

export type Payee = 'bank' | PlayerId;

/** Push an event and give it a log entry in one go. */
export function emit(ctx: Ctx, ev: GameEvent): void {
  ctx.ev.push(ev);
  ctx.s.logSeq += 1;
  ctx.s.log.push({
    n: ctx.s.logSeq,
    turn: ctx.s.turn,
    round: ctx.s.round,
    player: ev.player ?? null,
    text: ev.text,
    tags: ev.tags,
  });
}

export function say(ctx: Ctx, text: string, tags: LogTag[], playerId?: PlayerId, extra?: Partial<GameEvent>): GameEvent {
  const ev: GameEvent = { type: (extra?.type as GameEvent['type']) ?? 'CASH', text, tags, ...extra };
  if (playerId !== undefined) ev.player = playerId;
  emit(ctx, ev);
  return ev;
}

/**
 * Move `amount` from `from` to `to`.
 *
 * The caller must have already established that the payer *can* pay; a payment the payer cannot cover
 * must go through `charge()`, which opens a debt instead.
 */
export function transfer(ctx: Ctx, from: Payee, to: Payee, amount: number, cause: Cause, text: string, tags: LogTag[] = ['money']): void {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error(`transfer amount must be a positive integer, got ${amount}`);
  if (from === to) throw new Error('a transfer to itself is a bug');

  if (from !== 'bank') {
    const p = player(ctx.s, from);
    if (p.cash < amount) throw new Error(`${p.id} cannot afford ${amount} (has ${p.cash}) without a debt`);
    p.cash -= amount;
  }
  if (to !== 'bank') {
    player(ctx.s, to).cash += amount;
  } else if (from === 'bank') {
    throw new Error('a transfer cannot create money from the bank to the bank');
  }

  const subject: PlayerId | undefined = from !== 'bank' ? from : to !== 'bank' ? to : undefined;
  const ev: GameEvent = {
    type: 'CASH',
    text,
    tags,
    cash: { from, to, amount, cause },
  };
  if (subject !== undefined) ev.player = subject;
  emit(ctx, ev);
}

/** True when the payer can cover the amount without opening a debt. */
export function canPay(s: GameState, payer: Payee, amount: number): boolean {
  return payer === 'bank' ? true : player(s, payer).cash >= amount;
}
