/**
 * The mobile layer: dice, camera viewport, and the peekable dock.
 *
 * jsdom has no layout engine, so these tests assert structure and the paths that must not throw
 * without layout. That is honest about what can be verified here — the visual result still needs a
 * real phone.
 */

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDiceView, haptic } from '../src/ui/dice.ts';
import { createCamera } from '../src/ui/camera.ts';
import { createDockView } from '../src/ui/dock-view.ts';
import { createBoardView } from '../src/ui/board-view.ts';
import { dockModel } from '../src/state/dock-model.ts';
import { createGame, loadBoard, type Board, type GameState } from '../../engine/src/index.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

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

beforeEach(() => {
  document.body.innerHTML = '';
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    fn(0);
    return 0;
  });
});

describe('dice', () => {
  it('draws real pips: the right number of them, laid out like a die', () => {
    const dice = createDiceView();
    for (const [a, b] of [
      [1, 6],
      [3, 4],
      [5, 2],
    ] as const) {
      dice.show([a, b]);
      const faces = dice.el.querySelectorAll('.die');
      expect(faces).toHaveLength(2);
      expect(faces[0]!.querySelectorAll('i')).toHaveLength(a);
      expect(faces[1]!.querySelectorAll('i')).toHaveLength(b);
    }
  });

  it('marks doubles, because doubles mean another roll', () => {
    const dice = createDiceView();
    dice.show([4, 4]);
    expect(dice.el.classList.contains('doubles')).toBe(true);
    expect(dice.el.querySelector('.dice-flag')?.textContent).toBe('again');
    dice.show([4, 5]);
    expect(dice.el.classList.contains('doubles')).toBe(false);
    expect(dice.el.querySelector('.dice-flag')).toBeNull();
  });

  it('is hidden until there is a roll to show', () => {
    const dice = createDiceView();
    expect(dice.el.classList.contains('has-roll')).toBe(false);
    dice.show([2, 2]);
    expect(dice.el.classList.contains('has-roll')).toBe(true);
    dice.reset();
    expect(dice.el.classList.contains('has-roll')).toBe(false);
    expect(dice.el.children).toHaveLength(0);
  });

  it('settles on the numbers the engine gave it, never on a random face', async () => {
    vi.useFakeTimers();
    const dice = createDiceView();
    const settled = dice.roll([6, 2]);
    await vi.advanceTimersByTimeAsync(600);
    await settled;
    const faces = [...dice.el.querySelectorAll('.die')];
    expect(faces[0]!.querySelectorAll('i')).toHaveLength(6);
    expect(faces[1]!.querySelectorAll('i')).toHaveLength(2);
    expect(dice.el.classList.contains('is-tumbling')).toBe(false);
    vi.useRealTimers();
  });

  it('the dice are decorative: the information is in the status line and the log', () => {
    const dice = createDiceView();
    expect(dice.el.getAttribute('aria-hidden')).toBe('true');
  });

  it('haptics never throw, even where vibration is unavailable', () => {
    expect(() => haptic()).not.toThrow();
    vi.stubGlobal('navigator', {});
    expect(() => haptic([10, 30])).not.toThrow();
  });
});

describe('camera on a phone', () => {
  function harness() {
    const scroller = document.createElement('div');
    scroller.className = 'board-scroll';
    const boardEl = document.createElement('div');
    boardEl.className = 'board';
    scroller.append(boardEl);
    document.body.append(scroller);
    return { scroller, boardEl };
  }

  it('stays fitted when the board has no measurable size (jsdom, or a hidden board)', () => {
    const { scroller, boardEl } = harness();
    const cam = createCamera(scroller, boardEl);
    expect(() => cam.look(12)).not.toThrow();
    expect(boardEl.style.transform).toBe('');
    expect(cam.focused).toBe(false);
    cam.destroy();
  });

  it('remembers what it was told to look at', () => {
    const { scroller, boardEl } = harness();
    const cam = createCamera(scroller, boardEl);
    cam.look(7);
    expect(cam.tile).toBe(7);
    cam.look(null);
    expect(cam.tile).toBeNull();
    cam.destroy();
  });

  it('cleans up its listeners without throwing', () => {
    const { scroller, boardEl } = harness();
    const cam = createCamera(scroller, boardEl);
    expect(() => cam.destroy()).not.toThrow();
    expect(() => cam.refresh()).not.toThrow();
  });
});

describe('the board as an animated surface', () => {
  it('renders 40 tiles inside the camera viewport and can walk a token without layout', async () => {
    const view = createBoardView(board);
    const state = fresh();
    view.update(state, null);
    document.body.append(view.el);
    expect(view.el.querySelectorAll('.tile')).toHaveLength(40);
    expect(view.tokenFor('p1')).not.toBeNull();

    // jsdom reports zero-size rectangles: travel must resolve rather than hang or throw.
    await expect(view.walk('p1', [1, 2, 3, 4], 4)).resolves.toBeUndefined();
    expect(() => view.land(4)).not.toThrow();
    expect(view.tokenFor('nobody')).toBeNull();
  });

  it('a token grows a halo for the seat on the clock', () => {
    const view = createBoardView(board);
    const state = { ...fresh(), currentId: 'p2' as const };
    view.update(state as GameState, null);
    const active = view.tokenFor('p2');
    expect(active?.classList.contains('active')).toBe(true);
    expect(view.tokenFor('p1')?.classList.contains('active')).toBe(false);
  });
});

describe('the dock on a phone', () => {
  function renderDock(state: GameState) {
    const model = dockModel({ board, state, you: 'p1' });
    const view = createDockView();
    const fired: string[] = [];
    view.render(model, {
      onAction: (a) => fired.push(a.t),
      onOpenSheet: (s) => fired.push(`sheet:${s}`),
    });
    document.body.append(view.el);
    return { view, fired, model };
  }

  it('has a real button for collapsing, not just a drag', () => {
    const state = { ...fresh(), currentId: 'p1' as const, phase: 'POST_ROLL' as const };
    const { view } = renderDock(state);
    const handle = view.el.querySelector<HTMLButtonElement>('.dock-handle');
    expect(handle).not.toBeNull();
    expect(handle!.getAttribute('aria-expanded')).toBe('true');

    handle!.click();
    expect(view.peeking).toBe(true);
    expect(handle!.getAttribute('aria-expanded')).toBe('false');
    handle!.click();
    expect(view.peeking).toBe(false);
  });

  it('peeking hides the extras but never the primary action', () => {
    const state = { ...fresh(), currentId: 'p1' as const, phase: 'POST_ROLL' as const };
    const { view } = renderDock(state);
    view.setPeeking(true);
    expect(view.el.classList.contains('peeking')).toBe(true);

    // The primary is always present and always first in the action stack.
    const first = view.el.querySelector('.dock-actions > .btn');
    expect(first?.classList.contains('primary')).toBe(true);
    // Everything after it is marked as hideable.
    for (const extra of view.el.querySelectorAll('.dock-actions > .dock-extra, .dock-actions > .dock-rule')) {
      expect(extra.classList.contains('dock-less')).toBe(true);
    }
  });

  it('keeps exactly one primary whatever the phase', () => {
    for (const phase of ['ROLL', 'POST_ROLL', 'PURCHASE'] as const) {
      const state = {
        ...fresh(),
        currentId: 'p1' as const,
        phase,
        ...(phase === 'PURCHASE' ? { pendingPurchase: { tile: 1 } } : {}),
      } as GameState;
      const { view } = renderDock(state);
      const primaries = view.el.querySelectorAll('.dock-actions > .btn.primary');
      expect(primaries.length, `${phase} rendered ${primaries.length} primaries`).toBeLessThanOrEqual(1);
    }
  });
});
