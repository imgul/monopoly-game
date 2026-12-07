/**
 * Seeded randomness. The engine must be a pure fold over (seed, actions), so the RNG cursor lives in
 * the state and nothing here ever reads Math.random or the clock (docs/05 §7).
 */

/** mulberry32 — tiny, fast, good enough for dice and shuffles. */
function mulberry32(a: number): number {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Advances the cursor and returns a float in [0, 1). */
export function nextFloat(seed: number): { value: number; seed: number } {
  const seedNext = (seed + 0x6d2b79f5) | 0;
  return { value: mulberry32(seed), seed: seedNext };
}

/** Advances the cursor and returns an integer in [0, n). */
export function nextInt(seed: number, n: number): { value: number; seed: number } {
  const r = nextFloat(seed);
  return { value: Math.floor(r.value * n), seed: r.seed };
}

/** A fair six-sided die. */
export function nextDie(seed: number): { value: number; seed: number } {
  const r = nextInt(seed, 6);
  return { value: r.value + 1, seed: r.seed };
}

export function rollDice(seed: number): { dice: [number, number]; seed: number } {
  const a = nextDie(seed);
  const b = nextDie(a.seed);
  return { dice: [a.value, b.value], seed: b.seed };
}

/** Fisher–Yates, seeded. Returns a new array; never mutates the input. */
export function shuffle<T>(items: readonly T[], seed: number): { items: T[]; seed: number } {
  const out = items.slice();
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    const r = nextInt(s, i + 1);
    s = r.seed;
    const tmp = out[i] as T;
    out[i] = out[r.value] as T;
    out[r.value] = tmp;
  }
  return { items: out, seed: s };
}

/** Adds two 32-bit seeds so per-player streams are independent (seats never share a cursor). */
export function mixSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b9)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

/**
 * Deterministic dice source for tests, so a test can say `dice([3, 4], [6, 6])` instead of hunting
 * for a lucky seed. Not used in production.
 */
export function scriptedDice(script: [number, number][]): (seed: number) => { dice: [number, number]; seed: number } {
  let i = 0;
  return (seed: number) => {
    const next = script[i++] ?? [1, 1];
    return { dice: [next[0], next[1]], seed: seed + 1 };
  };
}
