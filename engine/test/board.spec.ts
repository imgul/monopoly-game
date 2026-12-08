import { describe, expect, it } from 'vitest';

import { BOARD, loadVantage } from './harness.ts';
import { loadBoard, BoardError, ownableIndices, propertiesInGroup } from '../src/index.ts';
import { readFileSync } from 'node:fs';
import { boardPath } from './harness.ts';

const raw = () => JSON.parse(readFileSync(boardPath, 'utf8'));

describe('board data (docs/03)', () => {
  it('loads the canonical board', () => {
    const b = loadVantage();
    expect(b.id).toBe('vantage-city');
    expect(b.spaces).toHaveLength(40);
    expect(b.startCash).toBe(1500);
    expect(b.salary).toBe(200);
  });

  it('has 22 properties in groups of 2,3,3,3,3,3,3,2', () => {
    const sizes = Object.keys(BOARD.groups).map((g) => propertiesInGroup(BOARD, g).length).sort((a, b) => a - b);
    expect(sizes).toEqual([2, 2, 3, 3, 3, 3, 3, 3]);
  });

  it('has 28 ownable spaces: 22 streets, 4 lines, 2 utilities', () => {
    expect(ownableIndices(BOARD)).toHaveLength(28);
  });

  it('places the corners where the engine expects them', () => {
    expect(BOARD.spaces[0]?.type === 'corner' && BOARD.spaces[0].corner).toBe('start');
    expect(BOARD.spaces[10]?.type === 'corner' && BOARD.spaces[10].corner).toBe('holding');
    expect(BOARD.spaces[20]?.type === 'corner' && BOARD.spaces[20].corner).toBe('park');
    expect(BOARD.spaces[30]?.type === 'corner' && BOARD.spaces[30].corner).toBe('summons');
  });

  it('has two complete decks of 16 with exactly one jail card each', () => {
    for (const deck of ['fortune', 'civic'] as const) {
      expect(BOARD.decks[deck]).toHaveLength(16);
      expect(BOARD.decks[deck].filter((c) => c.effect.kind === 'jailCard')).toHaveLength(1);
    }
  });

  it('keeps every property name short enough for a tile', () => {
    for (const s of BOARD.spaces) expect(s.name.length).toBeLessThanOrEqual(16);
  });

  // ---- validator rejections (the board is data, so it must be defended) ----------------------
  const bad = (mutate: (b: ReturnType<typeof raw>) => void): string[] => {
    const b = raw();
    mutate(b);
    try {
      loadBoard(b);
      return [];
    } catch (err) {
      expect(err).toBeInstanceOf(BoardError);
      return (err as BoardError).problems;
    }
  };

  it('rejects a board with the wrong space count', () => {
    expect(bad((b) => b.spaces.pop())).not.toEqual([]);
  });

  it('rejects a non-contiguous idx', () => {
    expect(bad((b) => { b.spaces[5].idx = 6; })).not.toEqual([]);
  });

  it('rejects a mortgage that is not half the price', () => {
    const problems = bad((b) => { b.spaces[1].mortgage = 99; });
    expect(problems.join(' ')).toMatch(/mortgage must be floor/);
  });

  it('rejects a rent ladder that goes down', () => {
    const problems = bad((b) => { b.spaces[1].rent[2] = 1; });
    expect(problems.join(' ')).toMatch(/rent\[2\] decreases/);
  });

  it('rejects a duplicated property name', () => {
    const problems = bad((b) => { b.spaces[3].name = b.spaces[1].name; });
    expect(problems.join(' ')).toMatch(/duplicate property name/);
  });

  it('rejects a deck without a Get out of Holding card', () => {
    const problems = bad((b) => { b.decks.civic[4].effect = { kind: 'cash', amount: 10 }; });
    expect(problems.join(' ')).toMatch(/exactly one Get-out-of-Holding/);
  });

  it('rejects an unknown effect', () => {
    const problems = bad((b) => { b.decks.fortune[0].effect = { kind: 'teleport' }; });
    expect(problems.join(' ')).toMatch(/unknown effect/);
  });
});
