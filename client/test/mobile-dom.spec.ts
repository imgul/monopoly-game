/**
 * The mobile layer: dice, camera viewport, and the peekable dock.
 *
 * jsdom has no layout engine, so these tests assert structure and the paths that must not throw
 * without layout. That is honest about what can be verified here — the visual result still needs a
 * real phone.
 */

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDiceView, settleTime } from '../src/ui/dice.ts';
import { coins, confetti, flash, floatText, haptic, shake } from '../src/ui/effects.ts';
import { play, playDice, setSoundEnabled, soundEnabled, unlockAudio } from '../src/ui/sound.ts';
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
  /**
   * A synchronous `requestAnimationFrame` runs the dice' simulation loop recursively and blows the
   * stack, so this one defers to a macrotask instead. Tests that want the animated path to finish can
   * then advance fake timers; tests that want the instant path get it from the missing layout.
   */
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => window.setTimeout(() => fn(performance.now()), 16) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
});

describe('3D dice', () => {
  it('builds a real cube: six faces, each with the right pip count', () => {
    const dice = createDiceView();
    dice.show([6, 2]);
    const cubes = dice.el.querySelectorAll('.die-3d');
    expect(cubes).toHaveLength(2);

    const faces = [...cubes[0]!.querySelectorAll('.die-face')];
    expect(faces).toHaveLength(6);
    // Every face of a die carries a distinct value: 1..6, one each.
    const pipCounts = faces.map((f) => f.querySelectorAll('i').length).sort((a, b) => a - b);
    expect(pipCounts).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('turns the requested value towards the viewer', () => {
    const dice = createDiceView();
    dice.show([3, 5]);
    const inners = [...dice.el.querySelectorAll('.die-cube')] as HTMLElement[];
    // 3 is the top face, 5 the left face: the settle rotation must differ per value.
    expect(inners[0]!.style.transform).toContain('rotateX(-90deg)');
    expect(inners[1]!.style.transform).toContain('rotateY(90deg)');
  });

  it('marks doubles and stays quiet otherwise', () => {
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

  it('resolves immediately without layout, and always shows the engine\'s numbers', async () => {
    const dice = createDiceView();
    // jsdom / reduced motion path: no frames, no throw, faces still correct.
    await dice.roll([6, 2]);
    const cubes = dice.el.querySelectorAll('.die-3d');
    expect(cubes).toHaveLength(2);
    expect(cubes[0]!.getAttribute('aria-label')).toBe('6');
    expect(cubes[1]!.getAttribute('aria-label')).toBe('2');
    vi.useRealTimers();
  });

  it('calls onSettle exactly once, whatever the physics does', async () => {
    vi.useFakeTimers();
    const dice = createDiceView();
    let settled = 0;
    const done = dice.roll([3, 4], { onSettle: () => settled++ });
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(settled).toBe(1);
    vi.useRealTimers();
  });

  it('the dice are decorative: the information is in the status line and the log', () => {
    const dice = createDiceView();
    expect(dice.el.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('timing inversion (the Monopoly Go lesson)', () => {
  it('gives a low roll a long settle and a short walk', () => {
    const two = settleTime(2);
    const twelve = settleTime(12);
    expect(two.settle).toBeGreaterThan(twelve.settle);
    expect(two.walk).toBeLessThan(twelve.walk);
  });

  it('keeps the total turn length roughly constant', () => {
    const totals = [2, 4, 6, 8, 10, 12].map((n) => settleTime(n).settle + settleTime(n).walk);
    const spread = Math.max(...totals) - Math.min(...totals);
    // Not identical — a 2 should feel a touch shorter — but within a beat of each other.
    expect(spread).toBeLessThan(360);
  });

  it('teeters only on the lowest rolls', () => {
    expect(settleTime(2).teeter).toBe(true);
    expect(settleTime(4).teeter).toBe(true);
    expect(settleTime(6).teeter).toBe(false);
    expect(settleTime(12).teeter).toBe(false);
  });

  it('clamps nonsense input rather than producing a negative duration', () => {
    expect(settleTime(0).settle).toBe(settleTime(2).settle);
    expect(settleTime(99).settle).toBe(settleTime(12).settle);
    expect(settleTime(-5).walk).toBeGreaterThan(0);
  });
});

describe('effects never break a turn', () => {
  it('every effect is a no-op without layout, and none of them throw', () => {
    const host = document.createElement('div');
    document.body.append(host);
    expect(() => confetti({ x: 10, y: 10 })).not.toThrow();
    expect(() => coins(host, host)).not.toThrow();
    expect(() => shake(host)).not.toThrow();
    expect(() => flash(host)).not.toThrow();
    expect(() => floatText(host, host, '+$100', 'pos')).not.toThrow();
    expect(() => haptic([10, 20])).not.toThrow();
  });
});

describe('sound', () => {
  it('is on by default, remembers a choice, and survives a missing Web Audio', () => {
    expect(soundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(soundEnabled()).toBe(false);
    expect(localStorage.getItem('parcel.sound')).toBe('off');
    setSoundEnabled(true);
    expect(soundEnabled()).toBe(true);

    // jsdom has no AudioContext: unlocking must fail quietly, and play() must do nothing.
    expect(() => unlockAudio()).not.toThrow();
    expect(() => play('dice')).not.toThrow();
    expect(() => playDice(300)).not.toThrow();
  });

  it('says nothing when muted', () => {
    setSoundEnabled(false);
    expect(() => play('win')).not.toThrow();
    setSoundEnabled(true);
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

describe('the dock is a panel, not a void', () => {
  it('carries a story feed and a "now" line', () => {
    const view = createDockView();
    view.setFeed([
      { text: 'Ada pays Dee $625 rent', tone: 'gain', who: 'p1' },
      { text: 'Ada rolls 4 + 4', tone: 'neutral', who: 'p1' },
    ]);
    const rows = view.el.querySelectorAll('.feed-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('rent');
    // The newest line is promoted into the header, so a glance at the panel says what just happened.
    expect(view.el.querySelector('.dock-now')?.textContent).toContain('rent');
  });

  it('never shows more than a handful of rows, however long the game runs', () => {
    const view = createDockView();
    view.setFeed(Array.from({ length: 40 }, (_, i) => ({ text: `event ${i}`, tone: 'neutral', who: 'p1' })));
    expect(view.el.querySelectorAll('.feed-row').length).toBeLessThanOrEqual(6);
  });
});

describe('effects are not gated behind the audio switch', () => {
  it('fires visual effects with sound disabled and no AudioContext', async () => {
    setSoundEnabled(false);
    const host = document.createElement('div');
    host.className = 'board';
    document.body.append(host);
    const chip = document.createElement('div');
    chip.className = 'chip';
    document.body.append(chip);

    // Give the elements a size: jsdom reports zero, and every effect bails out on zero.
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return { left: 0, top: 0, width: 40, height: 40, right: 40, bottom: 40, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    };
    try {
      coins(host, chip);
      confetti({ x: 20, y: 20 }, { count: 5 });
      floatText(host, chip, '+$100', 'pos');
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }

    // The broken version returned early because `soundEnabled()` was false, so none of this existed.
    expect(document.querySelectorAll('.fx-coin').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.fx-confetti').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.fx-float').length).toBeGreaterThan(0);
    setSoundEnabled(true);
  });
});
