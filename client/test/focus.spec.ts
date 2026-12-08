/**
 * Camera maths. Pure, so it can be held to exact numbers: a camera bug is invisible in a unit test that
 * asks the DOM where things are, and jsdom has no layout at all.
 */

import { describe, expect, it } from 'vitest';
import {
  FITTED,
  cameraCss,
  cameraTarget,
  cellCentre,
  clampCamera,
  focusOn,
  lerpCamera,
  maxScaleFor,
  wantsFocus,
  type FocusGeometry,
} from '../src/state/focus.ts';

const phone: FocusGeometry = { boardSize: 374, viewW: 390, viewH: 430 };
const desktop: FocusGeometry = { boardSize: 760, viewW: 760, viewH: 760 };

describe('camera geometry', () => {
  it('puts tile centres in the middle of their grid cell', () => {
    const size = 110; // 10px cells
    // START is the bottom-right corner (column 11, row 11).
    expect(cellCentre(0, size)).toEqual({ x: 105, y: 105 });
    // Index 10 is the bottom-left corner.
    expect(cellCentre(10, size)).toEqual({ x: 5, y: 105 });
    // Index 5 is the middle of the bottom edge.
    expect(cellCentre(5, size)).toEqual({ x: 55, y: 105 });
  });

  it('does not zoom in when the whole board already fits', () => {
    expect(wantsFocus(desktop)).toBe(false);
    expect(maxScaleFor(desktop)).toBe(1);
    expect(focusOn(5, desktop)).toEqual(FITTED);
  });

  it('wants to zoom on a phone, where a tile is under 56px', () => {
    expect(wantsFocus(phone)).toBe(true);
    expect(maxScaleFor(phone)).toBeGreaterThan(1);
    // 34px tiles at 1×: it must lean in enough for a tile to be legible, but not so far that the
    // board disappears and the player loses the map.
    expect(maxScaleFor(phone)).toBeLessThanOrEqual(2.4);
  });

  it('puts the target tile inside the window, and dead centre when it can', () => {
    const g: FocusGeometry = { boardSize: 400, viewW: 400, viewH: 400, minTilePx: 80, maxScale: 2 };
    const centred = (screen: number, view: number) => Math.abs(screen - view / 2) < 0.001;

    for (const tile of [0, 5, 10, 17, 25, 33, 39]) {
      const cam = focusOn(tile, g);
      const c = cellCentre(tile, g.boardSize);
      const screenX = cam.tx + cam.scale * c.x;
      const screenY = cam.ty + cam.scale * c.y;

      // Always visible: a camera that points at a tile you cannot see is worse than no camera.
      expect(screenX).toBeGreaterThan(0);
      expect(screenX).toBeLessThan(g.viewW);
      expect(screenY).toBeGreaterThan(0);
      expect(screenY).toBeLessThan(g.viewH);
    }

    // An interior tile is centred on both axes; an edge tile cannot be, because centring it would
    // pull the board away from the edge and show empty space — so only the free axis is checked.
    const interior = focusOn(17, g); // left column, upper-middle: the right edge is free
    const ci = cellCentre(17, g.boardSize);
    expect(centred(interior.ty + interior.scale * ci.y, g.viewH)).toBe(true);

    const bottomEdge = focusOn(5, g); // bottom row: the x axis is free, y is pinned by the clamp
    const cb = cellCentre(5, g.boardSize);
    expect(centred(bottomEdge.tx + bottomEdge.scale * cb.x, g.viewW)).toBe(true);
  });

  it('never shows empty space beside the board', () => {
    const g: FocusGeometry = { boardSize: 400, viewW: 390, viewH: 430, minTilePx: 80, maxScale: 2 };
    for (const tile of [0, 4, 10, 22, 30, 39]) {
      const cam = focusOn(tile, g);
      const scaled = g.boardSize * cam.scale;
      expect(cam.tx).toBeLessThanOrEqual(0.0001);
      expect(cam.ty).toBeLessThanOrEqual(0.0001);
      expect(cam.tx + scaled).toBeGreaterThanOrEqual(g.viewW - 0.0001);
      expect(cam.ty + scaled).toBeGreaterThanOrEqual(g.viewH - 0.0001);
    }
  });

  it('centres a board that is smaller than its window instead of pinning it to a corner', () => {
    const g: FocusGeometry = { boardSize: 300, viewW: 500, viewH: 400 };
    expect(clampCamera({ tx: -999, ty: 999, scale: 1 }, g)).toEqual({ tx: 100, ty: 50, scale: 1 });
  });

  it('survives a board that has not been measured yet', () => {
    const g: FocusGeometry = { boardSize: 0, viewW: 0, viewH: 0 };
    expect(() => focusOn(7, g)).not.toThrow();
    expect(focusOn(7, g)).toEqual(FITTED);
    expect(wantsFocus(g)).toBe(false);
  });

  it('interpolates without overshooting', () => {
    const a = { tx: 0, ty: 0, scale: 1 };
    const b = { tx: -100, ty: -50, scale: 2 };
    expect(lerpCamera(a, b, 0)).toEqual(a);
    expect(lerpCamera(a, b, 1)).toEqual(b);
    expect(lerpCamera(a, b, 0.5)).toEqual({ tx: -50, ty: -25, scale: 1.5 });
    expect(lerpCamera(a, b, 5)).toEqual(b);
    expect(lerpCamera(a, b, -3)).toEqual(a);
  });

  it('writes a css transform with no sub-pixel noise', () => {
    expect(cameraCss({ tx: -12.3456, ty: 7.02, scale: 1.5 })).toBe('translate3d(-12.3px, 7px, 0) scale(1.5)');
  });
});

describe('what the camera looks at', () => {
  it('prefers the tile just landed on', () => {
    expect(cameraTarget({ landedTile: 12, actorPos: 3, viewerPos: 9 })).toBe(12);
  });

  it('falls back to the actor, then to the viewer', () => {
    expect(cameraTarget({ landedTile: null, actorPos: 3, viewerPos: 9 })).toBe(3);
    expect(cameraTarget({ landedTile: null, actorPos: null, viewerPos: 9 })).toBe(9);
    expect(cameraTarget({ landedTile: null, actorPos: null, viewerPos: null })).toBeNull();
  });
});
