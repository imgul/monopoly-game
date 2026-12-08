/**
 * 3D physics dice (docs/07 §12.1, §13.1).
 *
 * The dice are real geometry — six faces, six pip layouts, a CSS `preserve-3d` box — thrown with a
 * simulation rather than a keyframe:
 *
 *   · each die gets a launch impulse away from the thrower, plus spin on all three axes;
 *   · gravity pulls it down while friction and a bounce coefficient lose its energy;
 *   · it settles when its speed drops under a threshold, then *clicks* onto the nearest whole-turn
 *     orientation that shows its face.
 *
 * ## Two things this file is careful about
 *
 * **The engine owns the result.** The faces come from `state.roll`; the animation picks the
 * orientation that shows them. A player can never be shown a six that lands as a three.
 *
 * **Timing inversion.** Monopoly Go's design lead spent months learning that the *turn* should last
 * the same time whatever you roll: a 2 gets a long, doubting settle (the token only has two tiles to
 * walk) and a 12 lands fast so the token can set off early. `settleTime` and the walk duration are
 * deliberately opposite, and sum to roughly the same second and a half.
 */

import { haptic } from './effects.ts';

export interface DiceView {
  el: HTMLElement;
  /**
   * Throw the dice and resolve when they have come to rest. `onSettle` fires earlier than that — the
   * moment the result is "known" — so a long roll's token can start walking while the dice settle.
   */
  roll(dice: readonly [number, number], opts?: { quiet?: boolean; onSettle?: () => void }): Promise<void>;
  show(dice: readonly [number, number] | null): void;
  reset(): void;
}

/** The rotation that brings a given face towards the viewer (+Z). */
const FACE_ROTATION: Record<number, { x: number; y: number }> = {
  // Faces: 1 front, 6 back, 2 right, 5 left, 3 top, 4 bottom.
  1: { x: 0, y: 0 },
  2: { x: 0, y: -90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
  5: { x: 0, y: 90 },
  6: { x: 0, y: 180 },
};

const PIPS: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};

const FACES = ['front', 'back', 'right', 'left', 'top', 'bottom'] as const;
const VALUE_OF_FACE: Record<(typeof FACES)[number], number> = {
  front: 1,
  back: 6,
  right: 2,
  left: 5,
  top: 3,
  bottom: 4,
};

export interface SettleTiming {
  settle: number;
  walk: number;
  teeter: boolean;
}

/**
 * The timing inversion. The turn is held near 1500 ms either way: a 2 gets a slow, doubting tumble
 * and a short walk; a 12 gets a quick throw and a long walk.
 */
export function settleTime(total: number): SettleTiming {
  const t = Math.max(2, Math.min(12, total));
  return {
    settle: Math.round(560 + (12 - t) * 42), // 2 → 980, 12 → 560
    walk: Math.round(260 + t * 56), // 2 → 372, 12 → 932
    teeter: t <= 4,
  };
}

function buildDie(value: number): { el: HTMLElement; inner: HTMLElement } {
  const cube = document.createElement('div');
  cube.className = 'die-3d';
  cube.setAttribute('role', 'img');
  cube.setAttribute('aria-label', String(value));

  const inner = document.createElement('div');
  inner.className = 'die-cube';

  for (const face of FACES) {
    const faceEl = document.createElement('div');
    faceEl.className = `die-face die-${face}`;
    for (const [x, y] of PIPS[VALUE_OF_FACE[face]] ?? PIPS[1]!) {
      const pip = document.createElement('i');
      pip.style.gridColumn = String(x);
      pip.style.gridRow = String(y);
      faceEl.append(pip);
    }
    inner.append(faceEl);
  }

  cube.append(inner);
  return { el: cube, inner };
}

interface Body {
  el: HTMLElement;
  inner: HTMLElement;
  value: number;
  /** position in tray-percent, from the tray centre */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  bounces: number;
  settled: boolean;
  /** which resting slot this die belongs to: -1 left, +1 right */
  slot: 1 | -1;
}

export function createDiceView(): DiceView {
  const el = document.createElement('div');
  el.className = 'dice-tray';
  // Decorative: the status line and the log carry the result. Screen readers never lose a fact.
  el.setAttribute('aria-hidden', 'true');

  let bodies: Body[] = [];
  let raf = 0;
  let settleTimer = 0;
  let settled = false;

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /**
   * Positions are expressed in *die diameters*, converted to pixels against the die itself.
   *
   * This was a real bug: the transform was written in `cqw`, and inside the board that unit resolves
   * against the 880px board rather than the 200px tray. A simulated `17cqw` was therefore 150px, not
   * 34px — the dice flew out to opposite edges of the board instead of resting side by side.
   */
  const unit = () => {
    const first = el.querySelector<HTMLElement>('.die-3d');
    const measured = first?.getBoundingClientRect().width ?? 0;
    return measured > 0 ? measured : 42;
  };

  const paint = (b: Body) => {
    const u = unit();
    b.el.style.transform = `translate3d(${(b.x * u).toFixed(1)}px, ${(b.y * u).toFixed(1)}px, ${(b.z * u).toFixed(1)}px)`;
    b.inner.style.transform = `rotateX(${b.rx.toFixed(1)}deg) rotateY(${b.ry.toFixed(1)}deg) rotateZ(${b.rz.toFixed(1)}deg)`;
  };

  const face = (b: Body) => {
    const rot = FACE_ROTATION[b.value] ?? FACE_ROTATION[1]!;
    return {
      x: rot.x + 360 * Math.round((b.rx - rot.x) / 360),
      y: rot.y + 360 * Math.round((b.ry - rot.y) / 360),
    };
  };

  /** Click a die onto the face it must show, adding whole turns so it looks like luck, not a snap. */
  /** The two resting slots, in die-diameters from the tray centre: a symmetric pair. */
  const SLOT = 0.62;

  const snap = (b: Body) => {
    const f = face(b);
    const u = unit();
    const slot = b.slot * SLOT;
    b.el.style.transition = 'transform 260ms cubic-bezier(.2,1.2,.4,1)';
    b.inner.style.transition = 'transform 220ms cubic-bezier(.2,1.3,.4,1)';
    b.el.style.transform = `translate3d(${(slot * u).toFixed(1)}px, ${(0.34 * u).toFixed(1)}px, 0px)`;
    b.inner.style.transform = `rotateX(${f.x}deg) rotateY(${f.y}deg) rotateZ(0deg)`;
    b.settled = true;
  };

  /** The resting state: no motion, both faces shown. */
  const show = (dice: readonly [number, number] | null) => {
    if (!dice) {
      el.replaceChildren();
      el.classList.remove('has-roll', 'doubles');
      return;
    }
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.clearTimeout(settleTimer);

    el.classList.add('has-roll');
    el.classList.toggle('doubles', dice[0] === dice[1]);
    el.classList.remove('throws');

    const made = dice.slice(0, 2).map((value) => {
      const die = buildDie(value);
      const rot = FACE_ROTATION[value] ?? FACE_ROTATION[1]!;
      die.inner.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`;
      // Resting positions: side by side on the table, not stacked in the middle.
      die.el.style.transform = `translate3d(0, 0, 0)`;
      return die.el;
    });

    const nodes: HTMLElement[] = [...made];
    if (dice[0] === dice[1]) {
      const flag = document.createElement('span');
      flag.className = 'dice-flag';
      flag.textContent = 'again';
      nodes.push(flag);
    }
    el.replaceChildren(...nodes);
    // Two resting dice sit apart; the tray's flex layout does that.
    el.classList.add('resting');
  };

  const step = (b: Body, dt: number, floor: number) => {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.vy += 0.00095 * dt; // gravity, in die-diameters per frame²
    b.vx *= 0.972;
    b.vz *= 0.972;
    b.rx += b.wx * dt;
    b.ry += b.wy * dt;
    b.rz += b.wz * dt;

    if (b.y > floor) {
      b.y = floor;
      if (b.vy > 0.02) {
        b.vy *= -0.44;
        b.vx *= 0.72;
        b.vz *= 0.72;
        b.wx *= 0.62;
        b.wy *= 0.62;
        b.wz *= 0.6;
        b.bounces++;
      } else {
        b.vy = 0;
        b.vx *= 0.84;
        b.vz *= 0.84;
        b.wx *= 0.8;
        b.wy *= 0.8;
        b.wz *= 0.78;
      }
    }

    // The tray is ~4.6 die-widths wide, so ±1.9 keeps a die fully inside it.
    const limit = 1.9;
    if (Math.abs(b.x) > limit) {
      b.x = Math.sign(b.x) * limit;
      b.vx *= -0.5;
    }
    if (Math.abs(b.z) > 1.2) {
      b.z = Math.sign(b.z) * 1.2;
      b.vz *= -0.5;
    }
  };

  const energy = (b: Body) =>
    Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.vz) + (Math.abs(b.wx) + Math.abs(b.wy) + Math.abs(b.wz)) * 0.0006;

  const roll = (dice: readonly [number, number], opts: { quiet?: boolean; onSettle?: () => void } = {}): Promise<void> => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.clearTimeout(settleTimer);
    settled = false;

    const total = dice[0] + dice[1];
    const timing = settleTime(total);

    // The result is "known" at 0.7 of the tumble: early enough for a long walk to start, late enough
    // that the player has seen the dice decide.
    const announce = () => {
      if (settled) return;
      settled = true;
      opts.onSettle?.();
    };

    if (opts.quiet || reduced() || typeof requestAnimationFrame !== 'function') {
      show(dice);
      announce();
      haptic(14);
      return Promise.resolve();
    }

    // ---- the throw -----------------------------------------------------------------------------
    el.classList.remove('has-roll', 'resting');
    el.classList.add('throws');
    el.classList.toggle('doubles', dice[0] === dice[1]);
    el.replaceChildren();

    bodies = dice.slice(0, 2).map((value, i) => {
      const die = buildDie(value);
      const dir = i === 0 ? -1 : 1;
      const b: Body = {
        el: die.el,
        inner: die.inner,
        value,
        // Start just outside the middle, thrown towards it: the pair crosses and parts.
        // A short throw with the pair starting apart and drifting *inwards*: they cross close to the
        // middle and settle as a pair, which is what a casual throw looks like.
        x: dir * 0.72,
        y: 0.1,
        z: 0,
        vx: dir * (0.004 + Math.random() * 0.004),
        vy: -(0.024 + Math.random() * 0.01),
        vz: (Math.random() - 0.5) * 0.006,
        rx: Math.random() * 360,
        ry: Math.random() * 360,
        rz: Math.random() * 180,
        wx: (3.4 + Math.random() * 5) * dir,
        wy: (4.2 + Math.random() * 6) * dir,
        wz: (1.4 + Math.random() * 3) * dir,
        bounces: 0,
        settled: false,
        slot: (i === 0 ? -1 : 1) as 1 | -1,
      };
      el.append(die.el);
      paint(b);
      return b;
    });

    return new Promise<void>((resolve) => {
      const floor = 0.5;
      const started = performance.now();
      let last = started;

      const finish = () => {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        for (const b of bodies) if (!b.settled) snap(b);
        el.classList.remove('throws');
        el.classList.add('has-roll', 'landed');
        if (dice[0] === dice[1]) {
          const flag = document.createElement('span');
          flag.className = 'dice-flag';
          flag.textContent = 'again';
          el.append(flag);
        }
        haptic(16);
        announce();
        window.setTimeout(() => el.classList.remove('landed'), 420);
        resolve();
      };

      const frame = (now: number) => {
        const dt = Math.min(2.6, (now - last) / 16.67);
        last = now;
        let done = true;

        for (const b of bodies) {
          if (b.settled) continue;
          step(b, dt, floor);
          if (energy(b) < 0.0016 && b.bounces > 0 && b.y >= floor - 0.02) {
            snap(b);
          } else {
            done = false;
            paint(b);
          }
        }

        // The teeter: on a low roll the dice keep a little wobble going, so they visibly doubt
        // themselves before giving up. Physics doing the acting, rather than a second animation.
        if (timing.teeter && now - started > timing.settle * 0.5) {
          for (const b of bodies) {
            if (b.settled) continue;
            b.wx *= 1.006;
            b.wy *= 1.006;
          }
        }

        if (done || now - started > timing.settle * 1.45) {
          finish();
          return;
        }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);
      settleTimer = window.setTimeout(announce, Math.max(240, timing.settle * 0.7));
    });
  };

  const reset = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.clearTimeout(settleTimer);
    bodies = [];
    el.replaceChildren();
    el.classList.remove('has-roll', 'doubles', 'throws', 'landed', 'resting');
  };

  return { el, roll, show, reset };
}
