/**
 * Visual effects and haptics (docs/07 §13.3).
 *
 * A sealed-off effects layer on purpose: every function here appends an element, animates it, and
 * removes it. Nothing in the game state depends on an effect having run, so an effect can fail, be
 * skipped for reduced motion, or be absent entirely (jsdom) without changing a single rule.
 *
 * The rule of restraint still applies — this is a game for people who found the commercial ones too
 * busy. Effects are therefore reserved for the four moments that deserve one: money changing hands,
 * a property changing owner, a card being turned, and the end of the game. Everything else is a state
 * change with a sound and no fireworks.
 */

const MAX_PARTICLES = 40;

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** A short vibration. Silent where unsupported; never throws. */
export function haptic(pattern: number | number[] = 12): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* garnish, never information */
  }
}

/** Is this document actually laid out? jsdom says no, and effects should then do nothing at all. */
function laidOut(): boolean {
  return typeof document !== 'undefined' && document.body.getBoundingClientRect().width > 0;
}

function spawn(host: HTMLElement, el: HTMLElement, lifeMs: number): void {
  host.append(el);
  window.setTimeout(() => el.remove(), lifeMs);
}

// ---------------------------------------------------------------------------------------------
// Confetti: for a win, and for a completed set
// ---------------------------------------------------------------------------------------------

const CONFETTI_COLORS = ['#6ea8fe', '#f2a65a', '#9ad17a', '#d78ad1', '#62c9c3', '#e8c85a'];

/**
 * A burst of paper from a point on screen. `count` is clamped hard: confetti is a punctuation mark,
 * not weather.
 */
export function confetti(at: { x: number; y: number }, opts: { count?: number; spread?: number } = {}): void {
  if (prefersReducedMotion() || !laidOut()) return;
  const count = Math.min(MAX_PARTICLES, opts.count ?? 26);
  const host = document.createElement('div');
  host.className = 'fx-layer';
  host.setAttribute('aria-hidden', 'true');

  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i');
    bit.className = 'fx-confetti';
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * (opts.spread ?? 2.2);
    const power = 70 + Math.random() * 130;
    bit.style.background = color;
    bit.style.left = `${at.x}px`;
    bit.style.top = `${at.y}px`;
    bit.style.setProperty('--dx', `${Math.cos(angle) * power}px`);
    bit.style.setProperty('--dy', `${Math.sin(angle) * power}px`);
    bit.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    bit.style.animationDelay = `${Math.random() * 90}ms`;
    spawn(host, bit, 1400);
  }
  spawn(document.body, host, 1500);
}

// ---------------------------------------------------------------------------------------------
// Coins: money moving, in the direction it moved
// ---------------------------------------------------------------------------------------------

/**
 * Coins flying between two elements: the honest arcade reading of "+$140". `from` is where the money
 * was (a tile, a player chip) and `to` is where it went; pass the same element twice for the bank.
 */
export function coins(from: HTMLElement, to: HTMLElement, opts: { count?: number; gain?: boolean } = {}): void {
  if (prefersReducedMotion() || !laidOut()) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (a.width === 0 || b.width === 0) return;

  const count = Math.min(14, opts.count ?? 8);
  const host = document.createElement('div');
  host.className = 'fx-layer';
  host.setAttribute('aria-hidden', 'true');

  for (let i = 0; i < count; i++) {
    const coin = document.createElement('b');
    coin.className = `fx-coin${opts.gain ? ' gain' : ''}`;
    coin.textContent = '$';
    const sx = a.left + a.width / 2 + (Math.random() - 0.5) * a.width * 0.6;
    const sy = a.top + a.height / 2 + (Math.random() - 0.5) * a.height * 0.6;
    const dx = b.left + b.width / 2 - sx;
    const dy = b.top + b.height / 2 - sy;
    coin.style.left = `${sx}px`;
    coin.style.top = `${sy}px`;
    coin.style.setProperty('--dx', `${dx}px`);
    coin.style.setProperty('--dy', `${dy}px`);
    // A little arc: the lift is a fraction of the distance, so short hops stay short.
    coin.style.setProperty('--lift', `${-Math.min(120, Math.hypot(dx, dy) * 0.35) - 20}px`);
    coin.style.animationDelay = `${i * 26}ms`;
    spawn(host, coin, 1100);
  }
  spawn(document.body, host, 1200);
}

// ---------------------------------------------------------------------------------------------
// Screen-level punctuation
// ---------------------------------------------------------------------------------------------

/** A very small shake of the board. Reserved for paying rent and going broke. */
export function shake(el: HTMLElement, strength: 'soft' | 'hard' = 'soft'): void {
  if (prefersReducedMotion() || !laidOut()) return;
  el.classList.remove('fx-shake', 'fx-shake-hard');
  void el.offsetWidth; // restart the animation if it is already running
  el.classList.add(strength === 'hard' ? 'fx-shake-hard' : 'fx-shake');
  window.setTimeout(() => el.classList.remove('fx-shake', 'fx-shake-hard'), 520);
  haptic(strength === 'hard' ? [14, 40, 22] : 10);
}

/**
 * A radial flash of light behind the dice, so a big number feels big. A direct child of the tray, not
 * of the body: it must be clipped by the board's camera viewport like everything else on the board.
 */
export function flash(host: HTMLElement): void {
  if (prefersReducedMotion() || !laidOut()) return;
  const ring = document.createElement('span');
  ring.className = 'fx-flash';
  spawn(host, ring, 700);
}

/**
 * A floating line of text that rises and fades: "+$200", "Rent $625". Appended to the board rather
 * than to the body, so it lands in the board's coordinate space and the camera clips it correctly.
 */
export function floatText(host: HTMLElement, anchor: HTMLElement, text: string, tone: 'pos' | 'neg' | 'plain' = 'plain'): void {
  if (!laidOut()) return;
  const h = host.getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  if (r.width === 0 || h.width === 0) return;
  const el = document.createElement('span');
  el.className = `fx-float ${tone}`;
  el.textContent = text;
  el.style.left = `${r.left - h.left + r.width / 2}px`;
  el.style.top = `${r.top - h.top + r.height / 2}px`;
  el.setAttribute('aria-hidden', 'true');
  spawn(host, el, 1000);
}
