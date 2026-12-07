import { describe, expect, it } from 'vitest';

import { computeRent, ownsGroup } from '../src/index.ts';
import { BOARD, give, newGame } from './harness.ts';

const SPICE = 11; // Market Ward $140, rent 10
const COPPER = 13;
const GUILD = 14;
const NORTHGATE = 5;
const POWER = 12;

describe('rent (docs/04 §3)', () => {
  it('charges base rent on a lone street', () => {
    const { state } = newGame();
    give(state, 'p2', SPICE);
    expect(computeRent(BOARD, state, SPICE, 'p1', 7)).toEqual({ amount: 10, basis: 'base rent' });
  });

  it('doubles rent when the owner holds the full set', () => {
    const { state } = newGame();
    for (const t of [SPICE, COPPER, GUILD]) give(state, 'p2', t);
    expect(ownsGroup(BOARD, state, 'p2', SPICE)).toBe(true);
    expect(computeRent(BOARD, state, SPICE, 'p1', 7).amount).toBe(20);
  });

  it('E04: a mortgaged sibling does not cancel the group double', () => {
    const { state } = newGame();
    for (const t of [SPICE, COPPER, GUILD]) give(state, 'p2', t);
    state.tiles[COPPER]!.mortgaged = true;
    expect(computeRent(BOARD, state, SPICE, 'p1', 7)).toMatchObject({ amount: 20, basis: 'full set' });
  });

  it('E05: an undeveloped street still charges double when a sibling is built', () => {
    // Rulebook: "double rent for any undeveloped property in that group" — buildings elsewhere in the
    // set do not remove it. Only the built street itself switches to its ladder.
    const { state } = newGame();
    for (const t of [SPICE, COPPER, GUILD]) give(state, 'p2', t);
    state.tiles[COPPER]!.houses = 1;
    expect(computeRent(BOARD, state, SPICE, 'p1', 7)).toMatchObject({ amount: 20, basis: 'full set' });
    expect(computeRent(BOARD, state, COPPER, 'p1', 7)).toMatchObject({ amount: 50, basis: '1 house' });
  });

  it('charges the printed ladder for houses', () => {
    const { state } = newGame();
    give(state, 'p2', SPICE);
    state.tiles[SPICE]!.houses = 3;
    expect(computeRent(BOARD, state, SPICE, 'p1', 7).amount).toBe(450);
  });

  it('charges hotel rent', () => {
    const { state } = newGame();
    give(state, 'p2', SPICE);
    state.tiles[SPICE]!.hotel = true;
    expect(computeRent(BOARD, state, SPICE, 'p1', 7)).toMatchObject({ amount: 750, basis: 'hotel' });
  });

  it('charges nothing on a mortgaged street', () => {
    const { state } = newGame();
    give(state, 'p2', SPICE);
    state.tiles[SPICE]!.mortgaged = true;
    expect(computeRent(BOARD, state, SPICE, 'p1', 7).amount).toBe(0);
  });

  it('charges nothing when you land on your own parcel', () => {
    const { state } = newGame();
    give(state, 'p1', SPICE);
    expect(computeRent(BOARD, state, SPICE, 'p1', 7).amount).toBe(0);
  });

  it('scales line rent 25 / 50 / 100 / 200', () => {
    const { state } = newGame();
    give(state, 'p2', NORTHGATE);
    expect(computeRent(BOARD, state, NORTHGATE, 'p1', 6).amount).toBe(25);
    give(state, 'p2', 15);
    expect(computeRent(BOARD, state, NORTHGATE, 'p1', 6).amount).toBe(50);
    give(state, 'p2', 25);
    expect(computeRent(BOARD, state, NORTHGATE, 'p1', 6).amount).toBe(100);
    give(state, 'p2', 35);
    expect(computeRent(BOARD, state, NORTHGATE, 'p1', 6).amount).toBe(200);
  });

  it('charges 4x then 10x the dice on utilities', () => {
    const { state } = newGame();
    give(state, 'p2', POWER);
    expect(computeRent(BOARD, state, POWER, 'p1', 9).amount).toBe(36);
    give(state, 'p2', 28);
    expect(computeRent(BOARD, state, POWER, 'p1', 9)).toMatchObject({ amount: 90, basis: '10 × dice (9)' });
  });

  it('uses the dice total of the roll that produced the landing', () => {
    const { state } = newGame();
    give(state, 'p2', POWER);
    expect(computeRent(BOARD, state, POWER, 'p1', 12).amount).toBe(48);
  });
});
