/**
 * Derived rules: rents, building legality, mortgage arithmetic, net worth, and the group helpers that
 * both the engine and the client (for inspection and previews) ask for. Pure functions over state.
 */

import { groupOf, nearestOfType, ownable, propertiesInGroup } from './board.ts';
import type { Board, GameState, GroupId, PlayerId, TileIndex } from './types.ts';
import { UNMORTGAGE_INTEREST } from './types.ts';
import { at, levelOf, ownedTiles, player } from './util.ts';

// ---------------------------------------------------------------------------------------------
// Group helpers
// ---------------------------------------------------------------------------------------------

/** Does `owner` hold every property in the tile's colour group? */
export function ownsGroup(board: Board, s: GameState, owner: PlayerId, tileIdx: TileIndex): boolean {
  const group = groupOf(board, tileIdx);
  if (!group) return false;
  return propertiesInGroup(board, group).every((p) => at(s.tiles, p.idx).owner === owner);
}

export function groupTiles(board: Board, group: GroupId): TileIndex[] {
  return propertiesInGroup(board, group).map((p) => p.idx);
}

export function groupBuildings(s: GameState, tiles: TileIndex[]): number {
  return tiles.reduce((n, i) => {
    const t = at(s.tiles, i);
    return n + (t.hotel ? 5 : t.houses);
  }, 0);
}

/** Any mortgaged member of the group blocks building for the whole group. */
export function groupHasMortgage(s: GameState, tiles: TileIndex[]): boolean {
  return tiles.some((i) => at(s.tiles, i).mortgaged);
}

export function groupHasBuildings(s: GameState, tiles: TileIndex[]): boolean {
  return tiles.some((i) => {
    const t = at(s.tiles, i);
    return t.hotel || t.houses > 0;
  });
}

// ---------------------------------------------------------------------------------------------
// Rent (docs/04 §3)
// ---------------------------------------------------------------------------------------------

export interface RentResult {
  amount: number;
  /** why, in the words the UI shows */
  basis: string;
}

/**
 * Rent owed for landing on `tileIdx`. Returns `{ amount: 0 }` when nothing is due (mortgaged, owned by
 * the lander, unowned, or not an ownable space).
 */
export function computeRent(
  board: Board,
  s: GameState,
  tileIdx: TileIndex,
  lander: PlayerId,
  diceForRent: number,
): RentResult {
  const space = ownable(board, tileIdx);
  const t = at(s.tiles, tileIdx);
  if (!space || !t.owner || t.owner === lander || t.mortgaged) return { amount: 0, basis: 'nothing due' };

  if (space.type === 'property') {
    const owner = t.owner;
    if (t.hotel) return { amount: space.hotelRent, basis: 'hotel' };
    if (t.houses > 0) return { amount: at(space.rent, t.houses), basis: `${t.houses} house${t.houses > 1 ? 's' : ''}` };
    // Note: a mortgaged *sibling* does not cancel the group double (docs/04 §3, E04).
    if (ownsGroup(board, s, owner, tileIdx)) return { amount: space.rent[0] * 2, basis: 'full set' };
    return { amount: space.rent[0], basis: 'base rent' };
  }

  if (space.type === 'transit') {
    const held = board.spaces.filter(
      (sp) => sp.type === 'transit' && at(s.tiles, sp.idx).owner === t.owner,
    ).length;
    const amount = at(space.rent, Math.max(0, Math.min(3, held - 1)));
    return { amount, basis: `${held} line${held > 1 ? 's' : ''}` };
  }

  // utility
  const held = board.spaces.filter(
    (sp) => sp.type === 'utility' && at(s.tiles, sp.idx).owner === t.owner,
  ).length;
  const mult = held >= 2 ? space.multiplier[1] : space.multiplier[0];
  return { amount: mult * diceForRent, basis: `${mult} × dice (${diceForRent})` };
}

// ---------------------------------------------------------------------------------------------
// Building (docs/04 §6)
// ---------------------------------------------------------------------------------------------

export type BuildCheck =
  | { ok: true }
  | { ok: false; code: string; message: string };

export function canBuild(board: Board, s: GameState, who: PlayerId, tileIdx: TileIndex): BuildCheck {
  const space = ownable(board, tileIdx);
  if (!space || space.type !== 'property') return no('BUILD_NOT_PROPERTY', 'Only streets can take houses.');
  const t = at(s.tiles, tileIdx);
  if (t.owner !== who) return no('BUILD_NOT_OWNER', 'You do not own that parcel.');
  const tiles = groupTiles(board, space.group);
  if (!tiles.every((i) => at(s.tiles, i).owner === who)) {
    return no('BUILD_NO_SET', 'You need every parcel in the neighbourhood to build.');
  }
  if (groupHasMortgage(s, tiles)) return no('BUILD_MORTGAGED', 'Lift the mortgage on this neighbourhood first.');
  if (t.hotel) return no('BUILD_HOTEL_MAX', 'A hotel is the maximum on one parcel.');

  // even build: never more than +1 ahead of the group's lowest, and hotels only from 4 houses
  const counts = tiles.map((i) => levelOf(s, i));
  const min = Math.min(...counts);
  if (t.houses + 1 > min + 1) {
    return no('BUILD_EVEN', 'Build evenly — the other parcels in this neighbourhood are behind.');
  }
  const cost = space.houseCost;
  if (player(s, who).cash < cost) return no('BUILD_CASH', `You need $${cost} in cash.`);

  const wantsHotel = t.houses === 4;
  if (wantsHotel) {
    if (s.bank.hotels <= 0) return no('BUILD_NO_HOTELS', 'The bank has no hotels left.');
  } else if (s.bank.houses <= 0) {
    return no('BUILD_NO_HOUSES', 'The bank has no houses left — 32 are in play.');
  }
  return { ok: true };
}

export function canSellHouse(board: Board, s: GameState, who: PlayerId, tileIdx: TileIndex): BuildCheck {
  const space = ownable(board, tileIdx);
  if (!space || space.type !== 'property') return no('SELL_NOT_PROPERTY', 'Only streets can hold houses.');
  const t = at(s.tiles, tileIdx);
  if (t.owner !== who) return no('SELL_NOT_OWNER', 'You do not own that parcel.');
  if (t.hotel) return no('SELL_IS_HOTEL', 'Sell the hotel first.');
  if (t.houses === 0) return no('SELL_NONE', 'There are no houses on that parcel.');
  const tiles = groupTiles(board, space.group);
  const counts = tiles.map((i) => levelOf(s, i));
  const max = Math.max(...counts);
  if (levelOf(s, tileIdx) < max) return no('SELL_EVEN', 'Sell evenly — take a house from a fuller parcel first.');
  return { ok: true };
}

export function canSellHotel(board: Board, s: GameState, who: PlayerId, tileIdx: TileIndex): BuildCheck {
  const space = ownable(board, tileIdx);
  if (!space || space.type !== 'property') return no('SELL_NOT_PROPERTY', 'Only streets can hold hotels.');
  const t = at(s.tiles, tileIdx);
  if (t.owner !== who) return no('SELL_NOT_OWNER', 'You do not own that parcel.');
  if (!t.hotel) return no('SELL_NO_HOTEL', 'There is no hotel on that parcel.');

  // Selling a hotel converts it back to four houses, so the selling rule applies exactly as it does to
  // houses: the street must not end up more than one ahead of its siblings. If the bank cannot supply
  // four houses the conversion is capped, which can itself break even-build, so it is refused instead.
  const tiles = groupTiles(board, space.group);
  const others = tiles.filter((i) => i !== tileIdx).map((i) => levelOf(s, i));
  const highestOther = others.length ? Math.max(...others) : 0;
  const available = Math.min(4, s.bank.houses);
  // A short bank forces a partial conversion to `available` houses (the shortfall is paid in cash), so the
  // neighbourhood must stay even either way: the result may not be more than one off its siblings.
  if (Math.abs(available - highestOther) > 1) {
    return no('SELL_EVEN', 'Sell houses on the other parcels in this neighbourhood first.');
  }
  return { ok: true };
}

/** Half the purchase price, rounded down (docs/04 §6.2). */
export function houseRefund(board: Board, tileIdx: TileIndex): number {
  const space = ownable(board, tileIdx);
  return space && space.type === 'property' ? Math.floor(space.houseCost / 2) : 0;
}

export function hotelRefund(board: Board, tileIdx: TileIndex): number {
  const space = ownable(board, tileIdx);
  return space && space.type === 'property' ? Math.floor((space.houseCost * 4) / 2) : 0;
}

// ---------------------------------------------------------------------------------------------
// Mortgage (docs/04 §7)
// ---------------------------------------------------------------------------------------------

export function canMortgage(board: Board, s: GameState, who: PlayerId, tileIdx: TileIndex): BuildCheck {
  const space = ownable(board, tileIdx);
  if (!space) return no('MORT_NOT_OWNABLE', 'That space cannot be mortgaged.');
  const t = at(s.tiles, tileIdx);
  if (t.owner !== who) return no('MORT_NOT_OWNER', 'You do not own that parcel.');
  if (t.mortgaged) return no('MORT_ALREADY', 'That parcel is already mortgaged.');
  if (space.type === 'property') {
    const tiles = groupTiles(board, space.group);
    if (groupHasBuildings(s, tiles)) return no('MORT_BUILDINGS', 'Sell the buildings in this neighbourhood first.');
  }
  return { ok: true };
}

export function canUnmortgage(board: Board, s: GameState, who: PlayerId, tileIdx: TileIndex): BuildCheck {
  const space = ownable(board, tileIdx);
  if (!space) return no('UNMORT_OWNABLE', 'That space cannot be mortgaged.');
  const t = at(s.tiles, tileIdx);
  if (t.owner !== who) return no('UNMORT_NOT_OWNER', 'You do not own that parcel.');
  if (!t.mortgaged) return no('UNMORT_NOT_MORTGAGED', 'That parcel is not mortgaged.');
  const cost = unmortgageCost(space.mortgage);
  if (player(s, who).cash < cost) return no('UNMORT_CASH', `You need $${cost} to lift this mortgage.`);
  return { ok: true };
}

export function unmortgageCost(mortgage: number): number {
  return mortgage + Math.ceil(mortgage * UNMORTGAGE_INTEREST);
}

/** Cash a player could raise right now by selling buildings and mortgaging everything. */
export function liquidationValue(board: Board, s: GameState, who: PlayerId): number {
  let total = player(s, who).cash;
  for (const idx of ownedTiles(s, who)) {
    const space = ownable(board, idx);
    const t = at(s.tiles, idx);
    if (!space) continue;
    if (!t.mortgaged) total += space.mortgage;
    if (space.type === 'property') {
      if (t.hotel) total += hotelRefund(board, idx);
      else total += t.houses * houseRefund(board, idx);
    }
  }
  return total;
}

/** Net worth for standings and the percent-tax option (docs/04 §8.5). */
export function netWorth(board: Board, s: GameState, who: PlayerId): number {
  let total = player(s, who).cash;
  for (const idx of ownedTiles(s, who)) {
    const space = ownable(board, idx);
    const t = at(s.tiles, idx);
    if (!space) continue;
    total += t.mortgaged ? Math.floor(space.price / 2) : space.price;
    if (space.type === 'property') {
      total += (t.hotel ? 5 : t.houses) * space.houseCost;
    }
  }
  return total;
}

// ---------------------------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------------------------

export function nearestTransitOrUtility(board: Board, from: number, type: 'transit' | 'utility'): number {
  return nearestOfType(board, from, type);
}

function no(code: string, message: string): BuildCheck {
  return { ok: false, code, message };
}
