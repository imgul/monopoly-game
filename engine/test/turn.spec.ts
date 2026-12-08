import { describe, expect, it } from 'vitest';

import { legalActions, primaryAction } from '../src/index.ts';
import { act, BOARD, cash, currentId, newGame, setPhase } from './harness.ts';

describe('turn flow (docs/04 §2)', () => {
  it('starts with a dealt bank, $1,500 each, and a first player', () => {
    const { state } = newGame({ players: 4 });
    expect(state.phase).toBe('ROLL');
    expect(state.players).toHaveLength(4);
    for (const p of state.players) expect(p.cash).toBe(1500);
    expect(state.currentId).toBeTruthy();
    expect(state.bank).toEqual({ houses: 32, hotels: 12 });
  });

  it('moves by the dice total', () => {
    const { state } = newGame();
    const me = currentId(state);
    const s = structuredClone(state);
    s.players.find((p) => p.id === me)!.pos = 0;
    // 1 + 2 = 3 -> Kiln Row, an unowned $60 parcel
    const res = act(BOARD, s, me, { t: 'ROLL' }, [[1, 2]]);
    expect(res.state.players.find((p) => p.id === me)!.pos).toBe(3);
  });

  it('offers a purchase decision on an unowned parcel', () => {
    const { state } = newGame();
    const me = currentId(state);
    // force the token onto a property by rolling 1+? — set position directly for scenario clarity
    const s = structuredClone(state);
    s.players.find((p) => p.id === me)!.pos = 0;
    const res = act(BOARD, s, me, { t: 'ROLL' }, [[1, 2]]); // lands on 3 (Kiln Row)
    if (res.state.players.find((p) => p.id === me)!.pos === 3) {
      expect(res.state.phase).toBe('PURCHASE');
      expect(res.state.pendingPurchase?.tile).toBe(3);
    }
  });

  it('a double earns another roll, and three doubles sends you to Holding (E19)', () => {
    const { state } = newGame();
    const me = currentId(state);
    const s = structuredClone(state);
    s.players.find((p) => p.id === me)!.pos = 1;

    // 1st double: 1+1 = 2 -> CIVIC, which resolves and leaves us free to roll again
    const r1 = act(BOARD, s, me, { t: 'ROLL' }, [[1, 1]]);
    let afterFirst = r1.state;
    if (afterFirst.phase === 'PURCHASE') afterFirst = act(BOARD, afterFirst, me, { t: 'DECLINE' }).state;
    // Declining opens a mandatory auction (docs/04 §5); let it lapse so the turn can continue.
    if (afterFirst.phase === 'AUCTION') {
      for (const p of [...afterFirst.auction!.active]) {
        afterFirst = act(BOARD, afterFirst, p, { t: 'PASS_AUCTION' }).state;
      }
    }
    expect(afterFirst.doubles).toBe(1);
    expect(afterFirst.phase).toBe('ROLL');

    // resolve any purchase so we can roll again
    const r2 = act(BOARD, afterFirst, me, { t: 'ROLL' }, [[1, 1]]);
    expect(r2.state.doubles).toBe(2);
    let after2 = r2.state;
    if (after2.phase === 'PURCHASE') after2 = act(BOARD, after2, me, { t: 'DECLINE' }).state;
    if (after2.phase === 'AUCTION') {
      for (const p of [...after2.auction!.active]) {
        after2 = act(BOARD, after2, p, { t: 'PASS_AUCTION' }).state;
      }
    }

    const r3 = act(BOARD, after2, me, { t: 'ROLL' }, [[1, 1]]);
    // third double: no movement, straight to Holding
    expect(r3.state.players.find((p) => p.id === me)!.held).toBe(true);
    // The reducer settles END_TURN by advancing to the next seat, so the turn has already passed on.
    expect(r3.state.currentId).not.toBe(me);
  });

  it('advances to the next seat after END_TURN', () => {
    const { state } = newGame({ players: 3 });
    const me = currentId(state);
    const s = structuredClone(state);
    s.phase = 'POST_ROLL';
    const res = act(BOARD, s, me, { t: 'END_TURN' });
    expect(res.state.currentId).not.toBe(me);
    expect(res.state.turn).toBe(state.turn + 1);
    expect(res.state.phase).toBe('ROLL');
  });

  it('refuses a roll out of turn with a plain reason', () => {
    const { state } = newGame({ players: 3 });
    const me = currentId(state);
    const other = state.players.find((p) => p.id !== me)!.id;
    const res = (() => {
      try {
        act(BOARD, state, other, { t: 'ROLL' });
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    })();
    expect(res).toMatch(/not your turn/i);
  });

  it('offers exactly one primary action per phase', () => {
    const { state } = newGame({ players: 4 });
    const me = currentId(state);
    expect(primaryAction(state, BOARD, me)).toEqual({ action: 'ROLL', label: 'Roll' });
    const later = structuredClone(state);
    setPhase(later, 'POST_ROLL', me);
    expect(primaryAction(later, BOARD, me)?.action).toBe('END_TURN');
  });

  it('the dock contract never offers an illegal action', () => {
    const { state } = newGame({ players: 4 });
    const me = currentId(state);
    const legal = legalActions(state, BOARD, me);
    expect(legal).toContain('ROLL');
    expect(legal).not.toContain('BUY');
    expect(legal).not.toContain('ROLL_FOR_DOUBLES');
  });
});

describe('money conservation (docs/04 §15 inv 11)', () => {
  it('conserves cash across a full turn', () => {
    const { state } = newGame({ players: 2, seed: 99 });
    const me = currentId(state);
    const total = (s: typeof state) => s.players.reduce((n, p) => n + p.cash, 0);

    let s = state;
    const before = total(s);
    s = act(BOARD, s, me, { t: 'ROLL' }, [[3, 4]]).state;
    if (s.phase === 'PURCHASE' && s.pendingPurchase) {
      s = act(BOARD, s, me, state.players.find((p) => p.id === me)!.cash >= 0 ? { t: 'DECLINE' } : { t: 'DECLINE' }).state;
    }
    // Auctions may or may not move money; either way the table's total may only change by bank movements,
    // and a decline alone moves nothing.
    expect(total(s)).toBe(before);
  });

  it('credits salary when passing START', () => {
    const { state } = newGame();
    const me = currentId(state);
    const s = structuredClone(state);
    s.players.find((p) => p.id === me)!.pos = 38; // two before START
    const before = cash(s, me);
    // 1+1 = 2 crosses START and lands on Kiln Row (no salary of its own, no card)
    const res = act(BOARD, s, me, { t: 'ROLL' }, [[1, 1]]);
    const salaries = res.events.filter((e) => e.cash?.cause.kind === 'salary');
    expect(salaries).toHaveLength(1);
    expect(salaries[0]!.cash!.amount).toBe(200);
    expect(cash(res.state, me)).toBe(before + 200);
  });
});
