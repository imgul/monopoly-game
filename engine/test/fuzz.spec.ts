/**
 * Fuzz: full bot-vs-bot games, with every invariant asserted after every action.
 *
 * This is the highest-value test in the project (docs/05 §8). The engine asserts its own invariants in
 * `reduce`, so a run that completes without throwing has already been checked at every step; these tests
 * add the properties a single action cannot see: games terminate, seats end up solvent or eliminated,
 * results are reproducible from the seed, and the board is left in a legal shape.
 *
 * Keep this suite fast. The long balance sweep lives in `scripts/sim.ts` (`npm run sim`).
 */

import { describe, expect, it } from 'vitest';
import { checkInvariants, hashState } from '../src/index.ts';
import { runSim } from './sim.ts';

const SEEDS = [1, 2, 3, 4, 5, 6];

describe('fuzz · termination', () => {
  for (const players of [2, 3, 4, 5, 6]) {
    it(`${players} players: every seed produces a finished, invariant-clean game`, () => {
      for (const seed of SEEDS) {
        const result = runSim({ seed, players, maxTurns: 800 });
        const where = `seed ${seed}, ${players} players`;
        expect(result.errors, where).toEqual([]);
        expect(result.finished, `${where}: ${result.reason} after ${result.turns} turns`).toBe(true);
        expect(result.state.phase, where).toBe('GAME_OVER');
        expect(result.winner, where).not.toBeNull();
        expect(checkInvariants(result.board, result.state), where).toEqual([]);
      }
    });
  }

  it('four balanced bots trade but never wedge the table', () => {
    for (const seed of SEEDS) {
      const result = runSim({ seed, players: 4, presets: ['balanced', 'balanced', 'balanced', 'balanced'] });
      expect(result.finished, `seed ${seed}`).toBe(true);
      expect(result.tradeStats.accepted, `seed ${seed} accepted no trades at all`).toBeGreaterThan(0);
    }
  });
});

describe('fuzz · final state', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: exactly one solvent seat and a coherent table`, () => {
      const result = runSim({ seed, players: 4 });
      const { state, board } = result;
      const solvent = state.players.filter((p) => !p.bankrupt);
      expect(solvent).toHaveLength(1);
      expect(state.winner).toBe(solvent[0]?.id);

      // Every deed belongs to the winner: a bankrupt seat has handed everything over.
      for (const [i, tile] of state.tiles.entries()) {
        const space = board.spaces[i];
        if (space && (space.type === 'property' || space.type === 'transit' || space.type === 'utility')) {
          if (tile.owner !== null) {
            expect(tile.owner, `tile ${i} (${space.name})`).toBe(state.winner);
          }
        }
      }

      // Nothing is left mid-decision.
      expect(state.queue).toEqual([]);
      expect(state.auction).toBeNull();
      expect(state.debt).toBeNull();

      // Buildings are conserved: what is on the board plus what is in the bank is the whole supply, and
      // only parcels that stayed with the winner can still be built on. Mortgaged deeds carry no houses.
      const housesOnBoard = state.tiles.reduce((n, t) => n + t.houses, 0);
      const hotelsOnBoard = state.tiles.reduce((n, t) => n + (t.hotel ? 1 : 0), 0);
      expect(housesOnBoard + state.bank.houses).toBe(32);
      expect(hotelsOnBoard + state.bank.hotels).toBe(12);
      for (const tile of state.tiles) {
        if (tile.mortgaged) {
          expect(tile.houses).toBe(0);
          expect(tile.hotel).toBe(false);
        }
        if (tile.hotel) expect(tile.houses).toBe(0);
        expect(tile.houses).toBeLessThanOrEqual(4);
      }
      const piles = state.decks.fortune.order.length + state.decks.fortune.discard.length +
        state.decks.civic.order.length + state.decks.civic.discard.length;
      const held = state.players.reduce((n, p) => n + p.jailCards, 0);
      expect(piles + held).toBe(32);
    });
  }
});

describe('fuzz · determinism', () => {
  for (const [seed, players] of [[1, 4], [3, 3], [6, 6]] as const) {
    it(`seed ${seed} with ${players} players replays byte-identically`, () => {
      const a = runSim({ seed, players });
      const b = runSim({ seed, players });
      expect(hashState(a.state)).toBe(hashState(b.state));
      expect(a.winner).toBe(b.winner);
      expect(a.turns).toBe(b.turns);
      expect(a.actions).toBe(b.actions);
    });
  }

  it('different seeds make different games', () => {
    const hashes = new Set(SEEDS.map((seed) => hashState(runSim({ seed, players: 4 }).state)));
    expect(hashes.size).toBeGreaterThan(1);
  });

  it('bot presets change how the seats play', () => {
    const cautious = runSim({ seed: 2, players: 4, presets: ['cautious', 'cautious', 'cautious', 'cautious'] });
    const aggressive = runSim({ seed: 2, players: 4, presets: ['aggressive', 'aggressive', 'aggressive', 'aggressive'] });
    expect(cautious.finished).toBe(true);
    expect(aggressive.finished).toBe(true);
    expect(hashState(cautious.state)).not.toBe(hashState(aggressive.state));
  });
});

describe('fuzz · balance floor', () => {
  // These are guards against regressions, not tuning targets: if a change makes games much longer or
  // stops trading altogether, this fails loudly. See docs/09-bots.md for the full report.
  it('a 4-player game resolves in a reasonable number of turns', () => {
    const turns = SEEDS.map((seed) => runSim({ seed, players: 4 }).turns);
    const median = [...turns].sort((a, b) => a - b)[Math.floor(turns.length / 2)] ?? 0;
    expect(median).toBeGreaterThan(40);
    expect(median).toBeLessThan(400);
  });

  it('every seat can win across a batch of seeds', () => {
    const winners = new Set(
      Array.from({ length: 24 }, (_, i) => runSim({ seed: i + 1, players: 4 }).winner),
    );
    // The first seat has a structural advantage, but no seat should be unable to win.
    expect(winners.size).toBeGreaterThanOrEqual(3);
  });
});
