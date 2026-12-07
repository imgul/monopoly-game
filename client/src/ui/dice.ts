/**
 * Dice (docs/07 §12.1).
 *
 * The engine decides the roll; this module only *shows* it. That separation matters: the tumble is a
 * lie about timing, never about numbers — the faces it settles on are the ones the engine already
 * committed to, so a player can never be shown a six that lands as a three.
 *
 * Three details make it feel physical rather than decorative:
 *  · the pips are laid out like real dice, so a face is recognisable at a glance;
 *  · the dice leave and return (`is-tumbling`) instead of flickering in place;
 *  · doubles get their own beat, because doubles mean a second roll and the game should say so without
 *    a line of text.
 */

const PIPS: Record<number, [number, number][]> = {
  // positions on a 3 × 3 grid, 1-based, centre is [2, 2]
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};

export interface DiceView {
  el: HTMLElement;
  /**
   * Show a landed roll. `TUMBLE` first for the animation, then the real faces; returns a promise that
   * resolves when the dice have settled, so the caller can start the token moving afterwards.
   */
  roll(dice: readonly [number, number], opts?: { quiet?: boolean }): Promise<void>;
  /** Show faces with no animation (a page that mounts mid-turn). */
  show(dice: readonly [number, number] | null): void;
  /** Clear the tray back to its resting state. */
  reset(): void;
}

function dieEl(value: number): HTMLElement {
  const die = document.createElement('div');
  die.className = 'die';
  die.setAttribute('role', 'img');
  die.setAttribute('aria-label', `${value}`);
  const pips = PIPS[value] ?? PIPS[1]!;
  for (const [x, y] of pips) {
    const pip = document.createElement('i');
    pip.style.gridColumn = String(x);
    pip.style.gridRow = String(y);
    die.append(pip);
  }
  return die;
}

export function createDiceView(): DiceView {
  const el = document.createElement('div');
  el.className = 'dice';
  el.setAttribute('aria-hidden', 'true'); // the status line and the log carry the real information

  let settleTimer = 0;

  const show = (dice: readonly [number, number] | null) => {
    el.classList.toggle('has-roll', dice !== null);
    if (!dice) {
      el.replaceChildren();
      return;
    }
    const doubled = dice[0] === dice[1];
    el.classList.toggle('doubles', doubled);
    el.replaceChildren(dieEl(dice[0]), dieEl(dice[1]), doubled ? doublesBadge() : document.createDocumentFragment());
  };

  const doublesBadge = (): HTMLElement => {
    const b = document.createElement('span');
    b.className = 'dice-flag';
    b.textContent = 'again';
    return b;
  };

  const roll = (dice: readonly [number, number], opts: { quiet?: boolean } = {}): Promise<void> => {
    window.clearTimeout(settleTimer);

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (opts.quiet || reduce) {
      show(dice);
      el.classList.remove('is-tumbling');
      return Promise.resolve();
    }

    // Tumble on random faces for a beat, then settle on the engine's numbers.
    el.classList.add('is-tumbling');
    let ticks = 0;
    const spin = window.setInterval(() => {
      ticks++;
      show([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      if (ticks >= 5) window.clearInterval(spin);
    }, 70);

    return new Promise<void>((resolve) => {
      settleTimer = window.setTimeout(
        () => {
          window.clearInterval(spin);
          el.classList.remove('is-tumbling');
          show(dice);
          resolve();
        },
        reduce ? 0 : 420,
      );
    });
  };

  const reset = () => {
    window.clearTimeout(settleTimer);
    el.classList.remove('is-tumbling', 'doubles', 'has-roll');
    el.replaceChildren();
  };

  return { el, roll, show, reset };
}

/**
 * A short vibration on the beat where something lands. Silently absent on iOS Safari and on desktop,
 * which is why nothing depends on it: it is a garnish, never information.
 */
export function haptic(pattern: number | number[] = 12): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* some browsers throw on vibrate without a user gesture; a garnish must never break a turn */
  }
}
