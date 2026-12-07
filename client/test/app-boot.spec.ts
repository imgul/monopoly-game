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
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    fn(0);
    return 0;
  });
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
