/**
 * Entry point: load the board, show the setup screen, then start a game.
 *
 * The board is imported as data (Vite bundles the JSON) and validated by the engine's own loader
 * before anything renders, so an invalid board fails here with a readable message rather than halfway
 * through a game.
 */

import './styles.css';
import { loadBoard, BoardError, type Board } from '../../engine/src/index.ts';
import boardData from '../../board/vantage-city.json';
import { createSetupView, seatsToConfig } from './ui/setup-view.ts';
import { runGame } from './app.ts';

function fail(root: HTMLElement | null, message: string, detail?: string): void {
  if (!root) return;
  root.className = 'boot';
  root.replaceChildren();
  const box = document.createElement('div');
  box.style.cssText = 'max-width:46ch;text-align:center;padding:24px';
  const title = document.createElement('h1');
  title.textContent = 'PARCEL could not start';
  title.style.cssText = 'font:600 18px/1.3 system-ui,sans-serif;margin:0 0 8px';
  const body = document.createElement('p');
  body.textContent = message;
  body.style.cssText = 'font:14px/1.6 system-ui,sans-serif;color:#a3adba;margin:0 0 12px';
  box.append(title, body);
  if (detail) {
    const pre = document.createElement('pre');
    pre.textContent = detail;
    pre.style.cssText =
      'text-align:left;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;color:#6f7a88;margin:0';
    box.append(pre);
  }
  root.append(box);
}

/**
 * Boot the app into `#app`. Exported so tests can run it directly: a module that does its work on import
 * can only ever boot once per process, which makes the entry point untestable.
 */
export function boot(): void {
  // Resolved per call, not at module load: the element must exist when we boot, not when we import.
  const root = document.getElementById('app');
  let board: Board;
  try {
    board = loadBoard(boardData);
  } catch (err) {
    if (err instanceof BoardError) fail(root, 'The board file is invalid.', err.message);
    else fail(root, 'The board could not be read.', err instanceof Error ? err.message : String(err));
    return;
  }

  const setup = createSetupView(board);
  if (root) {
    root.className = '';
    root.replaceChildren(setup.el);
  }

  setup.done.then((choice) => {
    const seats = seatsToConfig(choice, board.tokens);
    runGame(board, seats);
  });
}

// Boot on import in the browser; the guard keeps a test import from running it by accident.
if (!import.meta.env?.VITEST) boot();
