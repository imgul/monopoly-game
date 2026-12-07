/**
 * The board camera for a phone (docs/07 §12.2).
 *
 * Deliberately small: it owns one transform on one element and nothing else. The rules about *what* to
 * look at live in `state/focus.ts` (pure, tested); this file only measures the board, decides whether a
 * camera is worth having, and drives the transition.
 *
 * Two failure modes are handled explicitly:
 *  · jsdom and any browser without layout report a 0-pixel board — the camera then stays at 1× rather
 *    than dividing by zero and throwing the board off screen;
 *  · a pointer drag interrupts a transition cleanly instead of fighting it.
 */

import { FITTED, cameraCss, focusOn, wantsFocus, type Camera, type FocusGeometry } from '../state/focus.ts';

export interface BoardCamera {
  /** ask to hold a tile, or `null` to show the whole board */
  look(tile: number | null): void;
  /** true while the camera is leaning in, so the UI can dim what it covers */
  readonly focused: boolean;
  /** the current target tile, or null when fitted */
  readonly tile: number | null;
  /** re-measure after a resize or rotation and re-apply */
  refresh(): void;
  destroy(): void;
}

export function createCamera(scroller: HTMLElement, board: HTMLElement): BoardCamera {
  let tile: number | null = null;
  let cam: Camera = FITTED;
  let raf = 0;
  let userMoved = false;

  const geometry = (): FocusGeometry => {
    const r = board.getBoundingClientRect();
    const v = scroller.getBoundingClientRect();
    return { boardSize: Math.round(r.width), viewW: Math.round(v.width), viewH: Math.round(v.height) };
  };

  const apply = (next: Camera) => {
    cam = next;
    board.style.transform = next.scale === 1 ? '' : cameraCss(next);
    // The zoomed board is clipped, not overflowing, so a drag can never yank the page sideways.
    board.style.transformOrigin = '0 0';
    scroller.classList.toggle('zoomed', next.scale > 1.001);
  };

  const target = (): Camera => {
    const g = geometry();
    if (tile === null || g.boardSize <= 0 || g.viewW <= 0) return FITTED;
    if (!wantsFocus(g)) return FITTED;
    return focusOn(tile, g);
  };

  const render = () => {
    raf = 0;
    apply(target());
  };

  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(render);
  };

  const look = (next: number | null) => {
    const changed = next !== tile;
    tile = next;
    if (!changed) return;
    scroller.classList.add('easing');
    userMoved = false;
    schedule();
    window.setTimeout(() => scroller.classList.remove('easing'), 420);
  };

  const refresh = () => {
    schedule();
  };

  const onResize = () => {
    userMoved = false;
    schedule();
  };

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  ro?.observe(scroller);
  ro?.observe(board);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  // A drag means "I am looking at something else now": stop re-centring under the finger.
  const onDragStart = () => {
    if (!userMoved) scroller.classList.remove('easing');
    userMoved = true;
  };
  scroller.addEventListener('pointerdown', onDragStart, { passive: true });

  return {
    look,
    refresh,
    get focused() {
      return cam.scale > 1.001;
    },
    get tile() {
      return tile;
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      scroller.removeEventListener('pointerdown', onDragStart);
      apply(FITTED);
    },
  };
}
