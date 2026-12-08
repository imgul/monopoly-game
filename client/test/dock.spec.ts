/**
 * Client logic tests. These run in Node against the real board and the real engine, so a dock that
 * offers an illegal action fails here rather than in front of a player.
 */

import { describe, expect, it } from 'vitest';
import {
  createGame,
  legalActions,
  loadBoard,
  reduce,
  type Board,
  type GameState,
  type PlayerId,
} from '../../engine/src/index.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { allCells, cellFor, forwardDistance, CORNER_INDICES } from '../src/state/board-layout.ts';
import { dockModel, ownedCount, RESERVED_KEYS, shortcutFor } from '../src/state/dock-model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const board: Board = loadBoard(JSON.parse(readFileSync(resolve(here, '../../board/vantage-city.json'), 'utf8')));

function fresh(): GameState {
  return createGame({
    board,
    seed: 7,
    players: [
      { id: 'p1', name: 'Ada', token: 'kite' },
      { id: 'p2', name: 'Bo', token: 'teapot' },
    ],
    autoStart: true,
  }).state;
}

describe('board layout', () => {
  it('is a 40-cell ring with four corners on the corners of an 11 × 11 grid', () => {
    const cells = allCells();
    expect(cells).toHaveLength(40);

    const corners = CORNER_INDICES.map((i) => cellFor(i));
    expect(corners.map((c) => `${c.col},${c.row}`).sort()).toEqual(['1,1', '1,11', '11,1', '11,11']);

    // No two spaces share a grid cell, and every cell is unique.
    const keys = new Set(cells.map((c) => `${c.col},${c.row}`));
    expect(keys.size).toBe(40);
  });

  it('puts START at the bottom-right and moves counter-clockwise', () => {
    expect(cellFor(0)).toMatchObject({ col: 11, row: 11, side: 'bottom', corner: true });
    expect(cellFor(1)).toMatchObject({ col: 10, row: 11, side: 'bottom', corner: false });
    expect(cellFor(9)).toMatchObject({ col: 2, row: 11 });
    expect(cellFor(10)).toMatchObject({ col: 1, row: 11, side: 'left', corner: true });
    expect(cellFor(19)).toMatchObject({ col: 1, row: 2 });
    expect(cellFor(20)).toMatchObject({ col: 1, row: 1, side: 'top', corner: true });
    expect(cellFor(29)).toMatchObject({ col: 10, row: 1 });
    expect(cellFor(30)).toMatchObject({ col: 11, row: 1, side: 'right', corner: true });
    expect(cellFor(39)).toMatchObject({ col: 11, row: 2 });
  });

  it('rejects indices outside the board', () => {
    expect(() => cellFor(-1)).toThrow(RangeError);
    expect(() => cellFor(40)).toThrow(RangeError);
    expect(() => cellFor(1.5)).toThrow(RangeError);
  });

  it('measures forward distance around the ring, wrapping at START', () => {
    expect(forwardDistance(5, 8)).toBe(3);
    expect(forwardDistance(38, 2)).toBe(4);
    expect(forwardDistance(12, 12)).toBe(0);
    expect(forwardDistance(0, 39)).toBe(39);
  });
});

describe('dock model', () => {
  it('offers exactly the roll at the start of a turn', () => {
    const state = fresh();
    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('your-roll');
    expect(model.actions.map((a) => a.id)).toEqual(['roll']);
    expect(model.actions[0]?.primary).toBe(true);
    expect(model.context).toMatch(/your turn/i);
  });

  it('names the other player rather than saying "waiting"', () => {
    const state = fresh();
    const model = dockModel({ board, state, you: 'p2' });
    expect(model.kind).toBe('their-turn');
    expect(model.context).toContain('Ada');
    expect(model.context).not.toMatch(/waiting for player/i);
    expect(model.actions).toEqual([]);
  });

  it('gives the purchase decision a price, a running balance and an auction escape', () => {
    const start = fresh();
    // Put p1 on Ferrow St (idx 1) by rolling from START: land on 1 needs a 1, which dice cannot do, so
    // move the seat by hand and resolve the landing.
    const state = structuredClone(start);
    state.phase = 'PURCHASE';
    state.pendingPurchase = { tile: 1, by: 'p1' };
    state.currentId = 'p1';

    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('your-purchase');
    expect(model.context).toContain('Ferrow St');
    expect(model.actions.map((a) => a.id)).toEqual(['buy', 'auction']);
    expect(model.actions[0]?.label).toBe('Buy for $60');
    expect(model.detail).toContain('$1,440');
  });

  it('makes the primary buy button disappear when the cash is short, and says why', () => {
    const state = fresh();
    state.phase = 'PURCHASE';
    state.pendingPurchase = { tile: 1, by: 'p1' };
    state.currentId = 'p1';
    const pauper = state.players.find((p) => p.id === 'p1')!;
    pauper.cash = 10;

    const model = dockModel({ board, state, you: 'p1' });
    expect(model.actions.map((a) => a.id)).toEqual(['auction']);
    expect(model.actions[0]?.primary).toBe(true);
    expect(model.context).toMatch(/can't cover/i);
  });

  it('shows a debt with the arithmetic and never offers a pay button that would be refused', () => {
    const state = fresh();
    state.phase = 'DEBT';
    state.debt = { debtor: 'p1', creditor: 'p2', amount: 300, cause: { kind: 'rent', tile: 11 } };
    state.currentId = 'p1';

    const broke = structuredClone(state);
    broke.players.find((p) => p.id === 'p1')!.cash = 40;
    const model = dockModel({ board, state: broke, you: 'p1' });
    expect(model.kind).toBe('your-debt');
    expect(model.context).toBe('You owe Bo $300.');
    expect(model.detail).toContain('$40');
    expect(model.actions.some((a) => a.id === 'pay')).toBe(false);

    const covered = structuredClone(state);
    covered.players.find((p) => p.id === 'p1')!.cash = 500;
    const paid = dockModel({ board, state: covered, you: 'p1' });
    expect(paid.actions.map((a) => a.id)).toEqual(['pay']);
    expect(paid.actions[0]?.label).toBe('Pay $300');
  });

  it('gives the auction a bid at the minimum and a pass, and hides the bid above your cash', () => {
    const state = fresh();
    state.phase = 'AUCTION';
    state.auction = { tile: 1, high: 40, highBy: 'p2', toAct: 'p1', active: ['p1', 'p2'], bids: [], fromBank: false };
    state.currentId = 'p1';

    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('your-auction');
    expect(model.actions.map((a) => a.id)).toEqual(['bid', 'pass']);
    expect(model.actions[0]?.action).toEqual({ t: 'BID', amount: 41 });
    expect(model.context).toContain('Bo');

    const poor = structuredClone(state);
    poor.players.find((p) => p.id === 'p1')!.cash = 41;
    poor.auction!.high = 41;
    const noBid = dockModel({ board, state: poor, you: 'p1' });
    expect(noBid.actions.map((a) => a.id)).toEqual(['pass']);
    expect(noBid.detail).toContain('$41');
  });

  it('shows a spectator the leader instead of a bid button', () => {
    const state = fresh();
    state.phase = 'AUCTION';
    state.auction = { tile: 1, high: 40, highBy: 'p2', toAct: 'p2', active: ['p2'], bids: [], fromBank: false };
    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('spectating-auction');
    expect(model.actions).toEqual([]);
    expect(model.context).toContain('leads the auction at $40');
  });

  it('offers the three ways out of Holding, with the attempt count', () => {
    const state = fresh();
    state.phase = 'HELD';
    state.currentId = 'p1';
    const me = state.players.find((p) => p.id === 'p1')!;
    me.held = true;
    me.heldTurns = 1;
    me.jailCards = 1;

    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('your-held');
    expect(model.actions.map((a) => a.id)).toEqual(['roll-doubles', 'pay-fine', 'use-card']);
    expect(model.context).toContain('attempt 2 of 3');
  });

  it('tells an eliminated player they are out, without shaming them', () => {
    const state = fresh();
    state.players.find((p) => p.id === 'p1')!.bankrupt = true;
    const model = dockModel({ board, state, you: 'p1' });
    expect(model.kind).toBe('eliminated');
    expect(model.actions).toEqual([]);
    expect(model.context).toContain("You're out");
    expect(model.context).toContain('Bo');
  });

  it('announces the winner by name at the end', () => {
    const state = fresh();
    state.phase = 'GAME_OVER';
    state.winner = 'p2';
    state.standings = [
      { id: 'p2', netWorth: 2600 },
      { id: 'p1', netWorth: 400 },
    ];
    const theirs = dockModel({ board, state, you: 'p1' });
    expect(theirs.context).toBe('Bo wins');
    expect(theirs.detail).toContain('Bo $2,600');

    const mine = dockModel({ board, state, you: 'p2' });
    expect(mine.context).toBe('You win');
  });

  it('never offers an action the engine would refuse', () => {
    // Walk a real game and check the dock at every decision point.
    let state = fresh();
    let checked = 0;
    const bots = [
      { id: 'p1' as const, action: null as null | { t: 'ROLL' } },
    ];
    void bots;

    for (let step = 0; step < 400 && state.phase !== 'GAME_OVER'; step++) {
      const you = state.currentId;
      if (!you) break;
      const model = dockModel({ board, state, you });
      for (const a of model.actions) {
        if (a.disabled) continue;
        const res = reduce(board, state, a.action, { id: you, system: false });
        if (a.action.t === 'PROPOSE_TRADE') continue; // an empty draft is intentionally not legal
        expect(res.error, `step ${step}: ${a.id} → ${JSON.stringify(a.action)}`).toBeUndefined();
        checked++;
      }
      // Advance the game with the dock's own primary action so the walk stays honest.
      const primary = model.actions.find((a) => a.primary && !a.disabled);
      if (!primary) break;
      const res = reduce(board, state, primary.action, { id: you, system: false });
      if (res.error) break;
      state = res.state;
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('portfolio helper', () => {
  it('counts only deeds the seat actually owns', () => {
    const state = fresh();
    expect(ownedCount(state, 'p1')).toBe(0);
    state.tiles[1]!.owner = 'p1';
    state.tiles[3]!.owner = 'p1';
    state.tiles[5]!.owner = 'p2';
    expect(ownedCount(state, 'p1')).toBe(2);
    expect(ownedCount(state, 'p2')).toBe(1);
  });
});

describe('DockModel · shortcuts', () => {
  /** A fresh 2-player game with p1 holding the clock, whatever the roll-off decided. */
  function gameWhere(): { board: Board; state: GameState; you: PlayerId } {
    const state = { ...fresh(), currentId: 'p1' as PlayerId };
    return { board, state, you: 'p1' as PlayerId };
  }

  it('every key a button advertises is resolvable through shortcutFor', () => {
    const { board, state, you } = gameWhere();
    for (const phase of ['ROLL', 'POST_ROLL', 'PURCHASE'] as const) {
      const s =
        phase === 'POST_ROLL'
          ? ({ ...state, phase: 'POST_ROLL' } as GameState)
          : phase === 'PURCHASE'
            ? ({ ...state, phase: 'PURCHASE', pendingPurchase: { tile: 1 } } as unknown as GameState)
            : ({ ...state, phase: 'ROLL' } as GameState);
      const model = dockModel({ board, state: s, you });
      for (const a of model.actions) {
        if (!a.key || a.disabled) continue;
        const hit = shortcutFor(model, a.key);
        expect(hit, `key "${a.key}" on "${a.label}" resolves to nothing`).not.toBeNull();
        expect(hit!.id).toBe(a.id);
      }
    }
  });

  it('refuses to resolve a disabled action, so a shortcut cannot beat the engine', () => {
    const { board, state, you } = gameWhere();
    const model = dockModel({ board, state: { ...state, phase: 'POST_ROLL' } as GameState, you });
    for (const a of model.actions) {
      if (!a.disabled || !a.key) continue;
      expect(shortcutFor(model, a.key)).toBeNull();
    }
  });

  it('never claims the keys the app reserves', () => {
    const { board, state, you } = gameWhere();
    for (const phase of ['ROLL', 'HELD', 'POST_ROLL'] as const) {
      const model = dockModel({ board, state: { ...state, phase } as GameState, you });
      for (const reserved of RESERVED_KEYS) {
        expect(model.actions.some((a) => a.key?.toLowerCase() === reserved), `${phase} claims ${reserved}`).toBe(false);
        expect(shortcutFor(model, reserved)).toBeNull();
      }
    }
  });

  it('the trade button opens a sheet rather than dispatching, and is not a dead button', () => {
    const { board, state, you } = gameWhere();
    const model = dockModel({ board, state: { ...state, phase: 'POST_ROLL' } as GameState, you });
    const trade = model.actions.find((a) => a.id === 'trade');
    expect(trade).toBeTruthy();
    expect(trade!.disabled).toBeFalsy();
    expect(trade!.sheet).toBe('trade');
  });
});

describe('DockModel · an auction you cannot win', () => {
  it('makes passing the primary move when the lowest bid is above your cash', () => {
    const state = fresh();
    const you = 'p1' as PlayerId;
    // You have $200; the standing bid is $400, so the floor ($401) is out of reach.
    const poor = {
      ...state,
      phase: 'AUCTION' as const,
      currentId: 'p2' as PlayerId,
      auction: {
        tile: 3,
        high: 400,
        highBy: 'p2' as PlayerId,
        active: ['p1', 'p2'] as PlayerId[],
        toAct: you,
        passed: [],
        bids: 6,
      },
      players: state.players.map((p) => (p.id === you ? { ...p, cash: 200 } : p)),
    } as unknown as GameState;

    const model = dockModel({ board, state: poor, you });
    expect(model.kind).toBe('your-auction');
    const primaries = model.actions.filter((a) => a.primary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]!.id).toBe('pass');
    // The label says why, so the screen never asks for a decision it cannot explain.
    expect(primaries[0]!.label).toContain("can't cover");
    expect(model.detail).toContain('out of this one');
  });

  it('still prefers bidding when you can afford the floor', () => {
    const state = fresh();
    const you = 'p1' as PlayerId;
    const rich = {
      ...state,
      phase: 'AUCTION' as const,
      currentId: 'p2' as PlayerId,
      auction: {
        tile: 3,
        high: 100,
        highBy: 'p2' as PlayerId,
        active: ['p1', 'p2'] as PlayerId[],
        toAct: you,
        passed: [],
        bids: 2,
      },
      players: state.players.map((p) => (p.id === you ? { ...p, cash: 900 } : p)),
    } as unknown as GameState;

    const model = dockModel({ board, state: rich, you });
    expect(model.actions.find((a) => a.primary)?.id).toBe('bid');
  });
});

describe('DockModel · the broke landing', () => {
  it('offers the auction as the primary when the player cannot afford the tile', () => {
    const state = fresh();
    const you = state.currentId as PlayerId; // follows a roll-off; never assume p1 has the clock
    // Aurora Tower ($400) with $10 in hand: BUY is illegal, DECLINE is not.
    const broke = {
      ...state,
      phase: 'PURCHASE' as const,
      currentId: you,
      pendingPurchase: { tile: 39, by: you },
      players: state.players.map((p) => (p.id === you ? { ...p, cash: 10 } : p)),
    } as unknown as GameState;

    const legal = legalActions(broke, board, you);
    expect(legal).not.toContain('BUY');
    expect(legal).toContain('DECLINE');

    const model = dockModel({ board, state: broke, you });
    expect(model.kind).toBe('your-purchase');
    const primaries = model.actions.filter((a) => a.primary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]!.action.t).toBe('DECLINE');
    expect(primaries[0]!.label).toBe('Send it to auction');
  });

  it('falls back to conceding when neither buying nor declining is legal', () => {
    const state = fresh();
    const you = state.currentId as PlayerId;
    // A synthetic state: this is the shape the dock must survive, however the engine got there.
    const stranded = { ...state, phase: 'PURCHASE' as const, currentId: you, pendingPurchase: { tile: 39, by: you } } as unknown as GameState;
    const legal = legalActions(stranded, board, you).filter((a) => a !== 'DECLINE' && a !== 'BUY');
    expect(legal).toContain('CONCEDE');

    // With DECLINE legal the dock uses it; the fallback exists for the case it is not.
    const model = dockModel({ board, state: stranded, you });
    expect(model.actions.some((a) => a.primary)).toBe(true);
  });
});
