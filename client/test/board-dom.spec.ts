/**
 * DOM tests for the board view, run in jsdom.
 *
 * These exist because the board is where the game is read: if a tile's accessible name is wrong, or a
 * token lands on the wrong space, a player is being lied to. The engine is not re-tested here.
 */

// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createGame, loadBoard, type Board, type GameState } from '../../engine/src/index.ts';
import { createBoardView } from '../src/ui/board-view.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const board: Board = loadBoard(JSON.parse(readFileSync(resolve(here, '../../board/vantage-city.json'), 'utf8')));

function fresh(): GameState {
  return createGame({
    board,
    seed: 11,
    players: [
      { id: 'p1', name: 'Ada', token: 'kite' },
      { id: 'p2', name: 'Bo', token: 'teapot' },
    ],
    autoStart: true,
  }).state;
}

describe('board view', () => {
  it('renders 40 tiles plus a centre panel in an 11 × 11 grid', () => {
    const view = createBoardView(board);
    expect(view.el.querySelectorAll('.tile')).toHaveLength(40);
    // The centre is a child element but not a `.tile`.
    expect(Array.from(view.el.children).some((c) => c.classList.contains('centre'))).toBe(true);
    expect(view.el.getAttribute('role')).toBe('grid');

    // Every tile is a real button, so the board is usable by keyboard by construction.
    for (const tile of view.el.querySelectorAll('.tile')) {
      expect(tile.tagName).toBe('BUTTON');
      expect(tile.getAttribute('aria-label')).toBeTruthy();
    }
  });

  it('shows names, prices and group tags as text, not only as colour', () => {
    const view = createBoardView(board);
    view.update(fresh(), null);
    const market = view.el.querySelector<HTMLElement>('.tile[data-idx="11"]');
    expect(market?.textContent).toContain('Spice Row');
    expect(market?.textContent).toContain('$140');
    // The group tag is the colour-blind-safe encoding (docs/07 §9).
    expect(market?.textContent).toContain('MW');
  });

  it('states ownership, mortgage and buildings in the accessible name', () => {
    const state = fresh();
    state.tiles[11]!.owner = 'p2';
    state.tiles[11]!.houses = 2;
    state.tiles[13]!.owner = 'p1';
    state.tiles[13]!.mortgaged = true;

    const view = createBoardView(board);
    view.update(state, null);

    const built = view.el.querySelector<HTMLElement>('.tile[data-idx="11"]');
    expect(built?.getAttribute('aria-label')).toMatch(/Spice Row, Market Ward/);
    expect(built?.getAttribute('aria-label')).toMatch(/owned by Bo/);
    expect(built?.getAttribute('aria-label')).toMatch(/2 houses/);
    // Two houses on Spice Row: 150 on the printed ladder.
    expect(built?.getAttribute('aria-label')).toMatch(/rent \$150/);

    const mortgaged = view.el.querySelector<HTMLElement>('.tile[data-idx="13"]');
    expect(mortgaged?.getAttribute('aria-label')).toMatch(/mortgaged/);
    expect(mortgaged?.classList.contains('mortgaged')).toBe(true);
    expect(mortgaged?.querySelector<HTMLElement>('.mchip')?.hidden).toBe(false);
  });

  it('draws houses as dots and a hotel as one bar, so count is readable as shape', () => {
    const state = fresh();
    state.tiles[11]!.owner = 'p1';
    state.tiles[11]!.houses = 3;
    state.tiles[13]!.owner = 'p1';
    state.tiles[13]!.hotel = true;

    const view = createBoardView(board);
    view.update(state, null);

    expect(view.el.querySelectorAll('.tile[data-idx="11"] .houses i')).toHaveLength(3);
    const hotel = view.el.querySelectorAll('.tile[data-idx="13"] .houses i.hotel');
    expect(hotel).toHaveLength(1);
  });

  it('puts every player token on that player’s space, haloing the current one', () => {
    const state = fresh();
    state.players[0]!.pos = 5;
    state.players[1]!.pos = 5;
    state.currentId = 'p2';

    const view = createBoardView(board);
    view.update(state, null);

    const tokens = view.el.querySelectorAll('.tile[data-idx="5"] .token');
    expect(tokens).toHaveLength(2);
    const active = view.el.querySelectorAll('.tile[data-idx="5"] .token.active');
    expect(active).toHaveLength(1);
    // Initials, not colour alone.
    const labels = [...tokens].map((t) => t.textContent).sort();
    expect(labels).toEqual(['A', 'B']);
  });

  it('marks the selected tile and announces it', () => {
    const view = createBoardView(board);
    view.update(fresh(), 11);
    const tile = view.el.querySelector<HTMLElement>('.tile[data-idx="11"]');
    expect(tile?.classList.contains('selected')).toBe(true);
    expect(tile?.getAttribute('aria-selected')).toBe('true');
  });

  it('reports the round and the deck counts in the centre', () => {
    const state = fresh();
    state.round = 7;
    const view = createBoardView(board);
    view.update(state, null);
    const centre = view.el.querySelector('.centre')?.textContent ?? '';
    expect(centre).toContain('Round 7');
    expect(centre).toMatch(/Fortune\s*16/);
    expect(centre).toMatch(/Civic\s*16/);
  });

  it('calls back with the tile index when a tile is activated', () => {
    const view = createBoardView(board);
    view.update(fresh(), null);
    const seen: number[] = [];
    view.onSelect((idx) => seen.push(idx));
    view.el.querySelector<HTMLElement>('.tile[data-idx="24"]')?.click();
    expect(seen).toEqual([24]);
  });

  it('places every tile in its own grid cell', () => {
    const view = createBoardView(board);
    const cells = new Set(
      [...view.el.querySelectorAll<HTMLElement>('.tile')].map((t) => `${t.style.gridColumn}/${t.style.gridRow}`),
    );
    expect(cells.size).toBe(40);
  });
});
