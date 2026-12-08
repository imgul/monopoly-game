/**
 * Canonical serialisation and hashing (docs/05 §9).
 *
 * Two runs of the same seed must produce byte-identical state, so objects are key-sorted before
 * stringifying. The hash is a cheap 64-bit FNV-1a fold rendered as hex — enough to detect divergence in
 * a replay or between server and client, and it needs no crypto dependency in the browser.
 */

/** JSON.stringify with object keys sorted at every depth, so equal states serialise identically. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** FNV-1a over the canonical form, as 16 hex characters. Stable across runs and platforms. */
export function hashState(value: unknown): string {
  const text = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}
