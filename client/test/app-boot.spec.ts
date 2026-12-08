/**
 * Whole-app boot test: the real entry point, the real board file, real DOM.
 *
 * This is the closest thing to opening the page that can run without a browser: it imports `main.ts`,
 * lets the setup screen render, clicks "Play", and then asserts the app mounted a board and a dock. If
 * a module throws at import time or the boot path breaks, this fails.
 */

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { boot } from '../src/main.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** jsdom has no layout engine, so give the app the two APIs it touches. */
beforeEach(() => {
  document.body.innerHTML = '<div id="app" class="boot"></div>';
  // Deferred, not synchronous: the dice simulation drives itself from animation frames, and calling
  // one back inline recurses until the stack dies. jsdom + fake timers make this deterministic.
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => window.setTimeout(() => fn(performance.now()), 16) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  localStorage.clear();
});

describe('app boot', () => {
  it('imports, validates the board and mounts the setup screen', async () => {
    // The module imports and boots on import, which is exactly the production path.
    await import('../src/main.ts');
    boot();

    const card = document.querySelector('.setup-card');
    expect(card).not.toBeNull();
    // The wordmark and the real economy appear on the first screen.
    expect(card?.textContent).toContain('VANTAGE CITY');
    expect(card?.textContent).toContain('$1,500');
    expect(card?.textContent).toContain('Play');
  });

  it('starts a game when Play is clicked and renders a board with a dock', async () => {
    vi.useFakeTimers();
    boot();

    const play = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Play');
    expect(play).toBeTruthy();
    play!.click();

    // The setup promise resolves on a microtask; the bot timers then need advancing.
    await Promise.resolve();
    await vi.runAllTimersAsync();

    expect(document.querySelector('.app')).not.toBeNull();
    expect(document.querySelectorAll('.tile')).toHaveLength(40);
    expect(document.querySelector('.dock')).not.toBeNull();
    expect(document.querySelectorAll('.chip').length).toBeGreaterThan(0);

    // The phone shell: the board sits in a camera viewport, the dice tray is in the middle of the
    // board, and the dock has a handle a thumb can find.
    expect(document.querySelector('.boardwrap > .board-scroll > .board')).not.toBeNull();
    expect(document.querySelector('.board .centre .dice-tray')).not.toBeNull();
    const handle = document.querySelector<HTMLButtonElement>('.dock .dock-handle');
    expect(handle).not.toBeNull();
    expect(handle!.getAttribute('aria-label')).toBe('Show or hide the extra actions');

    // The status bar names whose turn it is rather than saying "waiting".
    const status = document.querySelector('.status')?.textContent ?? '';
    expect(status.length).toBeGreaterThan(0);
    expect(status).toMatch(/turn|Auction|Debt|wins/i);
    vi.useRealTimers();
  });

  it('ships an original board: no commercial street names or branding', () => {
    const json = readFileSync(resolve(here, '../../board/vantage-city.json'), 'utf8');
    const banned = [
      'monopoly',
      'atlantic city',
      'boardwalk',
      'park place',
      'baltic',
      'mediterranean',
      'marvin gardens',
      'ventnor',
      'st. charles',
      'reading railroad',
      'pennsylvania railroad',
      'b. & o.',
      'water works',
      'chance',
      'community chest',
      'go to jail',
    ];
    const lower = json.toLowerCase();
    for (const word of banned) {
      expect(lower.includes(word), `board must not contain "${word}"`).toBe(false);
    }
  });
});

describe('a whole game, driven only through the interface', () => {
  /**
   * The strongest test in the client suite: no session API, no dock model — just a person clicking the
   * primary button and closing sheets, with the dice, the token walk and the camera in the path.
   * If the theatre ever wedges the turn loop, this hangs or stops advancing.
   */
  it('plays from Play to standings by clicking', async () => {
    vi.useFakeTimers();
    // One bot, so a complete game is a few hundred steps rather than a few thousand: this test is
    // about the interface never wedging, not about how long a six-seat game takes.
    localStorage.setItem('parcel.bots', '1');
    localStorage.setItem('parcel.preset', 'balanced');

    // A pinned seed. This test clicks the primary button forever, which is what an impatient player
    // does — and an impatient player never builds, so rents stay at base and two healthy players can
    // circle for 1,500 turns. Seed 4 is a game that a clicker does win (measured: 305 steps); the
    // property under test is the interface, not the length of a particular game.
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((arr) => {
      (arr as Uint32Array)[0] = 4;
      return arr;
    });
    boot();

    const play = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Play');
    play!.click();
    await Promise.resolve();

    let ended = false;
    let turns = 0;
    let lastRound = '';
    let stalledFor = 0;
    let stallReport = '';

    // A seed can deal a long game, so the budget is generous: 2500 steps × 1 s is 40 minutes of game
    // time. What must never happen is a game that stops *advancing* while a human keeps pressing.
    for (let step = 0; step < 2500 && !ended; step++) {
      stalledFor++;
      // One bot action costs at most ~940 ms of thinking; step past exactly one per iteration.
      await vi.advanceTimersByTimeAsync(1000);

      // The standings sheet opens on its own at the end; the dock's primary becomes "Play again",
      // so the loop must stop at the winner rather than starting a rematch.
      const status = document.querySelector('.status')?.textContent ?? '';
      if (status.includes('wins') || document.querySelector('.sheet[aria-label="Standings"]')) {
        ended = true;
        break;
      }

      const round = document.querySelector('.round')?.textContent ?? '';
      if (round !== lastRound) {
        lastRound = round;
        turns++;
        stalledFor = 0;
      } else if (stalledFor > 150) {
        const dock = document.querySelector('.dock')?.textContent ?? '';
        const sheet = document.querySelector('.sheet')?.getAttribute('aria-label') ?? 'none';
        stallReport = `stalled at ${round} · status "${status}" · dock "${dock}" · sheet ${sheet} · blocked=${document.querySelector('.board')?.className}`;
        break;
      }

      // The human plays the way a human does: press the accented button.
      const primary = document.querySelector<HTMLButtonElement>('.dock-actions > .btn.primary');
      if (primary && !primary.disabled) primary.click();

      // A sheet may be covering the dock (a deed, a card); close it and carry on.
      const close = document.querySelector<HTMLButtonElement>('.sheet .sheet-close');
      if (close && !document.querySelector('.sheet[aria-label="Standings"]')) close.click();
    }

    expect(stallReport, stallReport).toBe('');
    expect(turns, 'the game never advanced a turn').toBeGreaterThan(1);
    expect(ended, 'the game never reached a winner').toBe(true);
    vi.useRealTimers();
  }, 120_000);
});
