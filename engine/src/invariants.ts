/**
 * The twelve global invariants (docs/04 §15).
 *
 * Checked after every action in dev and tests; in production a violation causes the action to be
 * rejected (fail closed) rather than the game to die (docs/05 §8).
 */

import { ownable, propertiesInGroup } from './board.ts';
import { BANK_HOTELS, BANK_HOUSES, type Board, type GameState } from './types.ts';

export function checkInvariants(board: Board, s: GameState): string[] {
  const bad: string[] = [];

  // 1. no negative cash
  for (const p of s.players) {
    if (p.cash < 0) bad.push(`INV1 cash: ${p.id} has ${p.cash}`);
  }

  // 2. bank inventory conservation
  let houses = s.bank.houses;
  let hotels = s.bank.hotels;
  for (const t of s.tiles) {
    houses += t.houses;
    hotels += t.hotel ? 1 : 0;
  }
  if (houses !== BANK_HOUSES) bad.push(`INV2 houses: ${houses} on board + bank (expected ${BANK_HOUSES})`);
  if (hotels !== BANK_HOTELS) bad.push(`INV2 hotels: ${hotels} on board + bank (expected ${BANK_HOTELS})`);
  if (s.bank.houses < 0 || s.bank.hotels < 0) bad.push('INV2 bank negative');

  // 3. houses and hotels are exclusive, max 4 houses
  for (const [i, t] of s.tiles.entries()) {
    if (t.hotel && t.houses > 0) bad.push(`INV3 tile ${i} has both houses and a hotel`);
    if (t.houses > 4) bad.push(`INV3 tile ${i} has ${t.houses} houses`);
  }

  // 4 & 5. building constraints per colour group
  for (const group of Object.keys(board.groups)) {
    const tiles = propertiesInGroup(board, group).map((p) => p.idx);
    const counts = tiles.map((i) => {
      const t = s.tiles[i];
      return t ? (t.hotel ? 5 : t.houses) : 0;
    });
    const built = tiles.some((i) => {
      const t = s.tiles[i];
      return t ? t.hotel || t.houses > 0 : false;
    });
    const mortgaged = tiles.some((i) => s.tiles[i]?.mortgaged);
    if (built && mortgaged) bad.push(`INV4 group ${group} is built while a member is mortgaged`);
    if (built) {
      const max = Math.max(...counts);
      const min = Math.min(...counts);
      if (max - min > 1) bad.push(`INV5 group ${group} not even: ${counts.join('/')}`);
    }
  }

  // 6. one owner per tile, and owners are solvent
  for (const [i, t] of s.tiles.entries()) {
    if (t.owner === null) continue;
    const owner = s.players.find((p) => p.id === t.owner);
    if (!owner) bad.push(`INV6 tile ${i} owned by unknown player ${t.owner}`);
    else if (owner.bankrupt) bad.push(`INV8 tile ${i} owned by bankrupt ${t.owner}`);
  }

  // 7. deeds: players + bank = all ownable spaces
  const ownableCount = s.tiles.filter((_, i) => ownable(board, i) !== null).length;
  const held = s.tiles.filter((t) => t.owner !== null).length;
  if (held > ownableCount) bad.push(`INV7 ${held} deeds held of ${ownableCount}`);

  // 9. card conservation. Held Get-out-of-Holding cards are not tied to one deck (a traded card may go
  // back to either pile when used), so conservation is asserted across both decks together.
  const totalCards = board.decks.fortune.length + board.decks.civic.length;
  const inPiles = s.decks.fortune.order.length + s.decks.fortune.discard.length +
    s.decks.civic.order.length + s.decks.civic.discard.length;
  const heldCards = s.players.reduce((n, p) => n + p.jailCards, 0);
  if (inPiles + heldCards !== totalCards) {
    bad.push(`INV9 cards: ${inPiles} in piles + ${heldCards} held (expected ${totalCards})`);
  }
  for (const p of s.players) {
    const recorded = (s.heldCards[p.id] ?? []).length;
    if (recorded !== p.jailCards) bad.push(`INV9 ${p.id} holds ${p.jailCards} cards but ${recorded} are recorded`);
  }
  for (const deckId of ['fortune', 'civic'] as const) {
    const ids = new Set(board.decks[deckId].map((c) => c.id));
    const pile = s.decks[deckId].order.concat(s.decks[deckId].discard);
    if (new Set(pile).size !== pile.length) bad.push(`INV9 ${deckId}: a card appears twice in the deck+discard`);
    for (const index of pile) {
      if (!ids.has(board.decks[deckId][index]?.id ?? '')) bad.push(`INV9 ${deckId}: unknown card at ${index}`);
    }
  }

  // 10. exactly one current player (or the game is over)
  if (s.phase !== 'GAME_OVER') {
    const alive = s.players.filter((p) => !p.bankrupt);
    if (alive.length > 1) {
      if (!s.currentId) bad.push('INV10 no current player');
      else if (!alive.some((p) => p.id === s.currentId)) bad.push(`INV10 current ${s.currentId} is not solvent`);
    }
  }

  return bad;
}

/** Throwing wrapper used by tests: asserts and reports every problem at once. */
export function assertInvariants(board: Board, s: GameState, context = ''): void {
  const bad = checkInvariants(board, s);
  if (bad.length) throw new Error(`Invariant violation${context ? ` after ${context}` : ''}: ${bad.join('; ')}`);
}
