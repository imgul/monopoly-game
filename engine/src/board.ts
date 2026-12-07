/**
 * Board loading and validation.
 *
 * The engine never trusts a board: `loadBoard()` validates shape and economy invariants and throws a
 * `BoardError` listing *every* problem (docs/03 §8). The same rules are enforced by
 * `scripts/validate-board.mjs` so board authors do not need a TS toolchain.
 */

import {
  BOARD_SIZE,
  MIN_PLAYERS,
  MAX_PLAYERS,
  type Board,
  type CornerSpace,
  type DeckCard,
  type DeckId,
  type DeckSpace,
  type Group,
  type GroupId,
  type OwnableSpace,
  type PropertySpace,
  type Space,
  type TransitSpace,
  type UtilitySpace,
} from './types.ts';

export class BoardError extends Error {
  readonly problems: string[];
  constructor(id: string, problems: string[]) {
    super(`Invalid board "${id}": ${problems.length} problem(s)\n  · ${problems.join('\n  · ')}`);
    this.name = 'BoardError';
    this.problems = problems;
  }
}

const GROUP_SIZES = [2, 3, 3, 3, 3, 3, 3, 2].sort((a, b) => a - b).join(',');
const DECK_SIZE = 16;
const MAX_NAME = 16;

export function loadBoard(raw: unknown): Board {
  const problems: string[] = [];
  const b = raw as Partial<Board>;
  const say = (m: string) => problems.push(m);

  if (!b || typeof b !== 'object') throw new BoardError('?', ['board is not an object']);

  // ---- top level -----------------------------------------------------------------------------
  for (const key of ['id', 'version', 'title', 'currency', 'startCash', 'salary', 'groups', 'spaces', 'decks', 'tokens', 'maxPlayers'] as const) {
    if (b[key] === undefined) say(`missing top-level key "${key}"`);
  }
  if (!isPosInt(b.startCash)) say('startCash must be a positive integer');
  if (!isPosInt(b.salary)) say('salary must be a positive integer');
  if (!Number.isInteger(b.maxPlayers) || (b.maxPlayers ?? 0) < MIN_PLAYERS || (b.maxPlayers ?? 99) > MAX_PLAYERS) {
    say(`maxPlayers must be an integer in ${MIN_PLAYERS}..${MAX_PLAYERS}`);
  }

  // ---- groups --------------------------------------------------------------------------------
  const groups = (b.groups ?? {}) as Record<GroupId, Group>;
  const groupIds = Object.keys(groups);
  if (groupIds.length !== 8) say(`expected 8 groups, found ${groupIds.length}`);
  for (const [id, g] of Object.entries(groups)) {
    if (!g.name) say(`group ${id}: missing name`);
    if (g.tag !== id) say(`group ${id}: tag "${g.tag}" must equal its key`);
    if (!/^#[0-9a-fA-F]{6}$/.test(g.hex ?? '')) say(`group ${id}: hex must be #rrggbb`);
    if (!['light', 'dark'].includes(g.on)) say(`group ${id}: on must be "light" or "dark"`);
  }

  // ---- spaces --------------------------------------------------------------------------------
  const spaces = (b.spaces ?? []) as Space[];
  if (spaces.length !== BOARD_SIZE) say(`expected ${BOARD_SIZE} spaces, found ${spaces.length}`);
  spaces.forEach((s, i) => {
    if (s.idx !== i) say(`space at position ${i} has idx ${s.idx} (must be contiguous from 0)`);
    if (typeof s.name !== 'string' || s.name.length === 0) {
      say(`space ${i}: missing name`);
      return;
    }
    if (s.name.length > MAX_NAME) say(`space ${i} (${s.name}): name exceeds ${MAX_NAME} characters`);
    if (/[\u0000-\u001f]/.test(s.name)) say(`space ${i}: name contains control characters`);
  });

  const ofType = <T extends Space['type']>(t: T): Extract<Space, { type: T }>[] =>
    spaces.filter((s): s is Extract<Space, { type: T }> => s.type === t);

  const seenPropertyNames = new Set<string>();
  for (const s of spaces) {
    const at = `space ${s.idx} (${s.name})`;
    switch (s.type) {
      case 'property': {
        const p = s as PropertySpace;
        if (!groups[p.group]) say(`${at}: unknown group "${p.group}"`);
        if (!isPosInt(p.price)) say(`${at}: price must be a positive integer`);
        if (p.mortgage !== Math.floor(p.price / 2)) say(`${at}: mortgage must be floor(price/2)`);
        if (!isPosInt(p.houseCost)) say(`${at}: houseCost must be a positive integer`);
        if (!Array.isArray(p.rent) || p.rent.length !== 5) say(`${at}: rent must have 5 entries`);
        else for (let k = 1; k < p.rent.length; k++) {
          if (p.rent[k]! < p.rent[k - 1]!) say(`${at}: rent[${k}] decreases`);
        }
        if (!isPosInt(p.hotelRent)) say(`${at}: hotelRent must be a positive integer`);
        else if (Array.isArray(p.rent) && p.hotelRent <= (p.rent[4] ?? 0)) say(`${at}: hotelRent must exceed rent[4]`);
        if (seenPropertyNames.has(p.name)) say(`duplicate property name "${p.name}"`);
        seenPropertyNames.add(p.name);
        break;
      }
      case 'transit': {
        const t = s as TransitSpace;
        if (!isPosInt(t.price)) say(`${at}: price must be a positive integer`);
        if (t.mortgage !== Math.floor(t.price / 2)) say(`${at}: mortgage must be floor(price/2)`);
        if (!Array.isArray(t.rent) || t.rent.length !== 4) say(`${at}: transit rent must have 4 entries`);
        break;
      }
      case 'utility': {
        const u = s as UtilitySpace;
        if (!isPosInt(u.price)) say(`${at}: price must be a positive integer`);
        if (u.mortgage !== Math.floor(u.price / 2)) say(`${at}: mortgage must be floor(price/2)`);
        if (!Array.isArray(u.multiplier) || u.multiplier.length !== 2) say(`${at}: multiplier must have 2 entries`);
        break;
      }
      case 'tax': {
        if (!isPosInt(s.amount)) say(`${at}: amount must be a positive integer`);
        break;
      }
      case 'deck': {
        if (!['fortune', 'civic'].includes((s as DeckSpace).deck)) say(`${at}: deck must be "fortune" or "civic"`);
        break;
      }
      case 'corner': {
        if (!['start', 'holding', 'park', 'summons'].includes((s as CornerSpace).corner)) say(`${at}: bad corner kind`);
        break;
      }
      default:
        say(`${at}: unknown type "${(s as Space).type}"`);
    }
  }

  // ---- composition ---------------------------------------------------------------------------
  const props = ofType('property');
  if (props.length !== 22) say(`expected 22 properties, found ${props.length}`);
  if (ofType('transit').length !== 4) say(`expected 4 transit spaces, found ${ofType('transit').length}`);
  if (ofType('utility').length !== 2) say(`expected 2 utilities, found ${ofType('utility').length}`);
  if (ofType('tax').length !== 2) say(`expected 2 tax spaces, found ${ofType('tax').length}`);
  const corners = ofType('corner');
  if (corners.length !== 4) say(`expected 4 corners, found ${corners.length}`);
  const cornerKinds = corners.map((c) => c.corner).sort().join(',');
  if (cornerKinds !== 'holding,park,start,summons') say(`corners must be start/holding/park/summons, got ${cornerKinds}`);
  for (const c of corners) if (![0, 10, 20, 30].includes(c.idx)) say(`corner ${c.name} must sit at 0, 10, 20 or 30`);
  if (ofType('deck').filter((d) => d.deck === 'civic').length !== 3) say('expected 3 civic deck spaces');
  if (ofType('deck').filter((d) => d.deck === 'fortune').length !== 3) say('expected 3 fortune deck spaces');

  const sizes: Record<string, number> = {};
  for (const p of props) sizes[p.group] = (sizes[p.group] ?? 0) + 1;
  const sizeList = groupIds.map((g) => sizes[g] ?? 0).sort((a, c) => a - c).join(',');
  if (sizeList !== GROUP_SIZES) say(`group sizes must be ${GROUP_SIZES} (ascending), got ${JSON.stringify(sizes)}`);

  // ---- decks ---------------------------------------------------------------------------------
  const decks = (b.decks ?? {}) as Record<DeckId, DeckCard[]>;
  for (const deckId of ['fortune', 'civic'] as const) {
    const deck = decks[deckId];
    if (!Array.isArray(deck)) {
      say(`decks.${deckId} must be an array`);
      continue;
    }
    if (deck.length !== DECK_SIZE) say(`decks.${deckId}: expected ${DECK_SIZE} cards, found ${deck.length}`);
    const ids = new Set<string>();
    for (const card of deck) {
      if (!card.id) say(`decks.${deckId}: a card has no id`);
      if (ids.has(card.id)) say(`decks.${deckId}: duplicate card id "${card.id}"`);
      ids.add(card.id);
      if (typeof card.text !== 'string' || card.text.length < 10) say(`decks.${deckId}/${card.id}: text too short`);
      const e = card.effect;
      if (!e || typeof e !== 'object') {
        say(`decks.${deckId}/${card.id}: missing effect`);
        continue;
      }
      switch (e.kind) {
        case 'moveTo':
          if (!(e.tile >= 0 && e.tile < BOARD_SIZE)) say(`decks.${deckId}/${card.id}: moveTo out of range`);
          break;
        case 'moveToNearest':
          if (e.type !== 'transit' && e.type !== 'utility') say(`decks.${deckId}/${card.id}: bad nearest type`);
          break;
        case 'move':
          if (!Number.isInteger(e.delta)) say(`decks.${deckId}/${card.id}: move.delta must be an integer`);
          break;
        case 'cash':
          if (!Number.isInteger(e.amount) || e.amount === 0) say(`decks.${deckId}/${card.id}: cash.amount must be non-zero`);
          break;
        case 'jailCard':
        case 'jail':
          break;
        case 'repairs':
          if (!isPosInt(e.perHouse) || !isPosInt(e.perHotel)) say(`decks.${deckId}/${card.id}: repairs needs positive rates`);
          break;
        case 'eachPlayer':
          if (!Number.isInteger(e.amount) || e.amount === 0) say(`decks.${deckId}/${card.id}: eachPlayer.amount must be non-zero`);
          break;
        default:
          say(`decks.${deckId}/${card.id}: unknown effect "${(e as { kind: string }).kind}"`);
      }
    }
    const jailCards = deck.filter((c) => c.effect?.kind === 'jailCard').length;
    if (jailCards !== 1) say(`decks.${deckId}: must contain exactly one Get-out-of-Holding card, found ${jailCards}`);
  }

  // ---- tokens --------------------------------------------------------------------------------
  const tokens = b.tokens ?? [];
  if (tokens.length < (b.maxPlayers ?? MAX_PLAYERS)) say(`need at least ${b.maxPlayers} tokens, found ${tokens.length}`);
  if (new Set(tokens).size !== tokens.length) say('duplicate token ids');

  if (problems.length) throw new BoardError(String(b.id ?? '?'), problems);
  return b as Board;
}

function isPosInt(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) > 0;
}

// ---------------------------------------------------------------------------------------------
// Board queries (pure)
// ---------------------------------------------------------------------------------------------

export function ownable(board: Board, idx: number): OwnableSpace | null {
  const s = board.spaces[idx];
  if (!s) return null;
  return s.type === 'property' || s.type === 'transit' || s.type === 'utility' ? s : null;
}

export function propertiesInGroup(board: Board, group: GroupId): PropertySpace[] {
  return board.spaces.filter(
    (s): s is PropertySpace => s.type === 'property' && s.group === group,
  );
}

export function groupOf(board: Board, tile: number): GroupId | null {
  const s = board.spaces[tile];
  return s?.type === 'property' ? s.group : null;
}

export function allGroups(board: Board): GroupId[] {
  return Object.keys(board.groups);
}

/** Indices of every ownable space, in board order. */
export function ownableIndices(board: Board): number[] {
  return board.spaces.filter((s) => s.type === 'property' || s.type === 'transit' || s.type === 'utility').map((s) => s.idx);
}

export function countType(board: Board, type: 'property' | 'transit' | 'utility'): number {
  return board.spaces.filter((s) => s.type === type).length;
}

/** The next space of `type` at or after `from`, wrapping. Never returns `from` unless it matches. */
export function nearestOfType(board: Board, from: number, type: 'transit' | 'utility'): number {
  for (let step = 1; step <= BOARD_SIZE; step++) {
    const idx = (from + step) % BOARD_SIZE;
    if (board.spaces[idx]?.type === type) return idx;
  }
  return from;
}
