/**
 * 3D physics dice (docs/07 §12.1, §13.1).
 *
 * The dice are real geometry — six faces, six pip layouts, a CSS `preserve-3d` box — thrown with a
 * throw that is *simulated*, not keyframed:
 *
 *   · each die gets a launch impulse in a random direction away from the thrower;
 *   · gravity pulls it down while friction and a bounce coefficient lose its energy;
 *   · it settles when its speed drops under a threshold, then clicks onto the nearest axis-aligned
 *     orientation, which is the moment it "lands".
 *
 * ## The trick that makes it feel right
 *
 * Monopoly Go's design lead spent months on this, and the lesson that transferred is **timing
 * inversion**: the *turn* should take the same time whatever you roll. A 2 has a long, teetering
 * settle — the die wobbles between two faces before giving up — because the token only has two tiles
 * to walk and the player would otherwise be left staring at nothing. A 12 lands fast and the token sets
 * off early, because there is a long way to go. So `settleTime(total)` runs the opposite way to
 * `walkTime(total)`, and the pair sums to roughly the same second and a half either way.
 *
 * ## What the engine owns
 *
 * The faces are decided by the engine (`state.roll`) before a frame is drawn. The animation picks the
 * orientation that *shows* those faces and never invents its own result, which is why the settle step
 * looks up the target quaternion from the value rather than reading it off the simulation.
 */

import { haptic } from './effects.ts';

export interface DiceView {
  el: HTMLElement;
  /**
   * Throw the dice and resolve when the last one lands. `opts.first` lets the caller start the token
   * moving before the dice have fully settled (the Monopoly Go timing trick); `onSettle` fires at
   * that moment.
   */
  roll(
    dice: readonly [number, number],
    opts?: { quiet?: boolean; onSettle?: () => void },
  ): Promise<void>;
  /** Show the final faces with no animation (mounting mid-turn, reduced motion). */
  show(dice: readonly [number, number] | null): void;
  reset(): void;
}

/** Which way each value must face: [axis, sign, degrees] to bring that face to the front. */
const FACE_ROTATION: Record<number, { x: number; y: number }> = {
  // Faces are placed at ±half on Z (front 1 / back 6), X (top 3 / bottom 4), Y (right 2 / left 5).
  // The rotation here brings the wanted face towards the viewer (+Z).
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

const FACE_NAMES = ['front', 'back', 'right', 'left', 'top', 'bottom'] as const;
/** value → which face of the cube carries it */
const FACE_FOR_VALUE: Record<number, (typeof FACE_NAMES)[number]> = {
  1: 'front',
  6: 'back',
  2: 'right',
  5: 'left',
  3: 'top',
  4: 'bottom',
};

export interface SettleTiming {
  /** ms of tumble before the dice stop */
  settle: number;
  /** how long the token walk should take for the same total */
  walk: number;
  /** true when the dice should teeter before giving up (low rolls) */
  teeter: boolean;
}

/**
 * The timing inversion. Total turn time is held near 1500 ms: a 2 gets a slow, doubting tumble and a
 * short walk; a 12 gets a quick throw and a long walk. Numbers are empirical, chosen to feel even.
 */
export function settleTime(total: number): SettleTiming {
  const t = Math.max(2, Math.min(12, total));
  const settle = Math.round(560 + (12 - t) * 42); // 2 → 980 ms, 12 → 560 ms
  const walk = Math.round(260 + t * 56); // 2 → 372 ms, 12 → 932 ms
  return { settle, walk, teeter: t <= 4 };
}

function dieEl(value: number): HTMLElement {
  const cube = document.createElement('div');
  cube.className = 'die-3d';
  cube.setAttribute('role', 'img');
  cube.setAttribute('aria-label', String(value));

  const inner = document.createElement('div');
  inner.className = 'die-cube';

  for (const face of FACE_NAMES) {
    const valueOnFace = Number(Object.keys(FACE_FOR_VALUE).find((v) => FACE_FOR_VALUE[Number(v)] === face));
    const faceEl = document.createElement('div');
    faceEl.className = `die-face die-${face}`;
    for (const [x, y] of PIPS[valueOnFace] ?? PIPS[1]!) {
      const pip = document.createElement('i');
      pip.style.gridColumn = String(x);
      pip.style.gridRow = String(y);
      faceEl.append(pip);
    }
    inner.append(faceEl);
  }

  cube.append(inner);
  return cube;
}

/** A throw: position, velocity, angular velocity, all in the die's own 3D space. */
interface Body {
  el: HTMLElement;
  inner: HTMLElement;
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
}

export function createDiceView(): DiceView {
  const el = document.createElement('div');
  // The tray is decorative to a screen reader: the status line and the log carry the result.
  el.className = 'dice-tray';
  el.setAttribute('aria-hidden', 'true');

  let bodies: Body[] = [];
  let raf = 0;
  let settleTimer = 0;
  let settleHandler: (() => void) | null = null;

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const available = () => typeof requestAnimationFrame === 'function';

  /** Build the tray for two dice with no motion. */
  const show = (dice: readonly [number, number] | null) => {
    if (!dice) {
      el.replaceChildren();
      el.classList.remove('has-roll', 'doubles');
      return;
    }
    el.classList.add('has-roll');
    el.classList.toggle('doubles', dice[0] === dice[1]);

    const made = dice.slice(0, 2).map((value) => {
      const cube = dieEl(value);
      const inner = cube.firstElementChild as HTMLElement;
      const rot = FACE_ROTATION[value] ?? FACE_ROTATION[1]!;
      inner.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`;
      return cube;
    });
    el.replaceChildren(hst(`<span class="dice-flag">again</span>`), ...made);
  };

  /** tiny helper so the flag markup stays readable */
  function hst(html: string): HTMLElement {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild as HTMLElement;
  }

  // The flag should only be present on doubles; `show` always includes it, so drop it otherwise.
  const normalise = () => {
    const flag = el.querySelector('.dice-flag');
    if (flag && !el.classList.contains('doubles')) flag.remove();
  };

  // ---------------------------------------------------------------------------------------------
  // Simulation
  // ---------------------------------------------------------------------------------------------

  const step = (body: Body, dt: number, floor: number): void => {
    // Integrate. Units are "percent of the tray", so this is resolution independent.
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.z += body.vz * dt;
    body.vy += 0.011 * dt; // gravity
    body.vx *= 0.985;
    body.vz *= 0.985;
    body.rx += body.wx * dt;
    body.ry += body.wy * dt;
    body.rz += body.wz * dt;

    // The floor is the middle of the tray; a die below it has hit the table.
    if (body.y > floor) {
      body.y = floor;
      if (body.vy > 0.02) {
        body.vy *= -0.42; // bounce
        body.vx *= 0.7;
        body.vz *= 0.7;
        body.wx *= 0.6;
        body.wy *= 0.6;
        body.wz *= 0.6;
        body.bounces++;
      } else {
        body.vy = 0;
        body.vx *= 0.86;
        body.vz *= 0.86;
        body.wx *= 0.82;
        body.wy *= 0.82;
        body.wz *= 0.82;
      }
    }

    // Keep them inside the tray.
    const limit = 34;
    if (Math.abs(body.x) > limit) {
      body.x = Math.sign(body.x) * limit;
      body.vx *= -0.5;
    }
    if (Math.abs(body.z) > limit) {
      body.z = Math.sign(body.z) * limit;
      body.vz *= -0.5;
    }
  };

  const paint = (body: Body) => {
    body.el.style.transform = `translate3d(${body.x.toFixed(2)}cqw, ${body.y.toFixed(2)}cqw, ${body.z.toFixed(2)}cqw)`;
    body.inner.style.transform = `rotateX(${body.rx.toFixed(1)}deg) rotateY(${body.ry.toFixed(1)}deg) rotateZ(${body.rz.toFixed(1)}deg)`;
  };

  const energy = (b: Body) => Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.vz) + (Math.abs(b.wx) + Math.abs(b.wy) + Math.abs(b.wz)) * 0.02;

  const roll = (dice: readonly [number, number], opts: { quiet?: boolean; onSettle?: () => void } = {}): Promise<void> => {
    window.clearTimeout(settleTimer);
    settleHandler = opts.onSettle ?? null;

    const total = dice[0] + dice[1];
    const timing = settleTime(total);
    el.classList.toggle('doubles', dice[0] === dice[1]);

    // Reduced motion, a quiet caller, or no animation frames: land immediately. Sound and haptics
    // still happen, because those are not motion.
    if (opts.quiet || reduced() || !available()) {
      show(dice);
      settleHandler?.();
      settleHandler = null;
      haptic(14);
      return Promise.resolve();
    }

    // Build the bodies.
    el.classList.remove('has-roll');
    el.replaceChildren();
    bodies = dice.slice(0, 2).map((value, i) => {
      const cube = dieEl(value);
      const inner = cube.firstElementChild as HTMLElement;
      const direction = i === 0 ? -1 : 1;
      const body: Body = {
        el: cube,
        inner,
        // Both dice start near the bottom of the tray, thrown "towards" the middle.
        x: direction * 6,
        y: 52,
        z: 0,
        vx: direction * (0.5 + Math.random() * 0.5) + (Math.random() - 0.5) * 0.3,
        vy: -(0.85 + Math.random() * 0.55),
        vz: (Math.random() - 0.5) * 0.5,
        rx: Math.random() * 180,
        ry: Math.random() * 180,
        rz: Math.random() * 90,
        wx: (5 + Math.random() * 9) * direction,
        wy: (6 + Math.random() * 12) * direction,
        wz: (2 + Math.random() * 5) * direction,
        bounces: 0,
        settled: false,
      };
      el.append(cube);
      paint(body);
      return body;
    });
    el.classList.add('throws');

    return new Promise<void>((resolve) => {
      const floor = 6;
      let last = performance.now();
      const started = last;

      const frame = (now: number) => {
        const dt = Math.min(3, (now - last) / 16.67);
        last = now;
        let allSettled = true;

        for (const b of bodies) {
          if (!b.settled) {
            step(b, dt, floor);
            // Gravity is gentle, so the run only counts as settled when it is genuinely slow AND has
            // touched the table: a die that has never bounced is still in the air.
            if (energy(b) < 0.06 && b.bounces > 0 && b.y >= floor - 0.5) {
              b.settled = true;
              snap(b);
            } else {
              allSettled = false;
              paint(b);
            }
          }
        }

        if (allSettled || now - started > timing.settle * 1.5) {
          for (const b of bodies) if (!b.settled) snap(b);
          finish();
          return;
        }
        // The teeter: on a low roll the simulation is damped, so the die visibly wobbles before it
        // gives up. This is the Monopoly Go trick, done honestly through physics rather than a
        // separate animation.
        if (timing.teeter && now - started > timing.settle * 0.55) {
          for (const b of bodies) {
            if (b.settled) continue;
            b.wx *= 1.004;
            b.wy *= 1.004;
          }
        }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);

      // The token may start walking before the dice have finished: that is the whole point of the
      // inversion, and on a high roll it is what keeps the turn from dragging.
      const settleAt = Math.max(220, timing.settle * 0.72);
      settleTimer = window.setTimeout(() => {
        settleHandler?.();
        settleHandler = null;
      }, settleAt);

      const finish = () => {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        el.classList.remove('throws');
        el.classList.add('has-roll', 'landed');
        if (dice[0] === dice[1]) {
          const flag = hst(`<span class="dice-flag">again</span>`);
          el.append(flag);
        }
        haptic(16);
        settleHandler?.();
        settleHandler = null;
        window.setTimeout(() => el.classList.remove('landed'), 420);
        resolve();
      };
    });
  };

  /** Click a die onto the nearest axis-aligned orientation that shows `value`... with a flourish. */
  const snap = (b: Body): void => {
    const rot = FACE_ROTATION[valueOf(b)] ?? FACE_ROTATION[1]!;
    // Land on the exact face, plus whatever number of whole turns is nearest — so it looks like it
    // happened to stop there rather than snapping from an arbitrary angle.
    const base = { x: rot.x, y: rot.y };
    const x = nearestTurn(b.rx, base.x);
    const y = nearestTurn(b.ry, base.y);
    b.el.style.transition = 'transform 160ms cubic-bezier(.2,1.4,.4,1)';
    b.inner.style.transition = 'transform 220ms cubic-bezier(.2,1.4,.4,1)';
    b.el.style.transform = `translate3d(${b.x.toFixed(2)}cqw, ${b.y.toFixed(2)}cqw, ${b.z.toFixed(2)}cqw)`;
    b.inner.style.transform = `rotateX(${x}deg) rotateY(${y}deg) rotateZ(0deg)`;
  };

  const valueOf = (b: Body): number => {
    const label = b.el.getAttribute('aria-label');
    return Number(label) || 1;
  };

  const nearestTurn = (current: number, target: number): number =>
    target + 360 * Math.round((current - target) / 360);

  const reset = () => {
    window.clearTimeout(settleTimer);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    bodies = [];
    settleHandler = null;
    el.replaceChildren();
    el.classList.remove('has-roll', 'doubles', 'throws', 'landed');
  };

  return {
    el,
    roll,
    show: (dice) => {
      show(dice);
      normalise();
    },
    reset,
  };
}
