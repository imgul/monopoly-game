#!/usr/bin/env node
/**
 * validate-board.mjs — validates a PARCEL board JSON file.
 *
 *   node scripts/validate-board.mjs board/vantage-city.json [--quiet]
 *
 * The engine runs the same checks (engine/src/board.ts) at import time; this CLI exists so that
 * board authors and CI can validate a file without a TypeScript toolchain.
 *
 * Exit code 0 = valid, 1 = invalid (every problem is printed, not just the first).
 */

import { readFileSync } from 'node:fs';

const GROUPS_EXPECTED = 8;
const GROUP_SIZES = [2, 3, 3, 3, 3, 3, 3, 2];
const DECK_SIZE = 16;
const MAX_NAME = 16;
const NAME_SUFFIXES = /\s(St|Ave|Row|Ln|Pl|Way|Walk|Rise)$/;

const errors = [];
const err = (msg) => errors.push(msg);

function isPositiveInt(n) {
  return Number.isInteger(n) && n > 0;
}

function validate(board) {
  const where = (s) => `space ${s.idx} (${s.name ?? '?'})`;

  // ---- top level -------------------------------------------------------------------------------
  for (const key of ['id', 'version', 'title', 'currency', 'startCash', 'salary', 'groups', 'spaces', 'decks', 'tokens']) {
    if (board[key] === undefined) err(`missing top-level key "${key}"`);
  }
  if (!isPositiveInt(board.startCash)) err('startCash must be a positive integer');
  if (!isPositiveInt(board.salary)) err('salary must be a positive integer');

  // ---- groups ----------------------------------------------------------------------------------
  const groups = board.groups ?? {};
  const groupIds = Object.keys(groups);
  if (groupIds.length !== GROUPS_EXPECTED) {
    err(`expected ${GROUPS_EXPECTED} groups, found ${groupIds.length}`);
  }
  for (const [id, g] of Object.entries(groups)) {
    if (!g.name) err(`group ${id}: missing name`);
    if (g.tag !== id) err(`group ${id}: tag "${g.tag}" must equal its key`);
    if (!/^#[0-9a-fA-F]{6}$/.test(g.hex ?? '')) err(`group ${id}: hex must be #rrggbb`);
    if (!['light', 'dark'].includes(g.on)) err(`group ${id}: on must be "light" or "dark"`);
  }

  // ---- spaces ----------------------------------------------------------------------------------
  const spaces = board.spaces ?? [];
  if (spaces.length !== 40) err(`expected 40 spaces, found ${spaces.length}`);
  spaces.forEach((s, i) => {
    if (s.idx !== i) err(`space at position ${i} has idx ${s.idx} (spaces must be contiguous from 0)`);
  });

  const byType = (t) => spaces.filter((s) => s.type === t);
  const propertyNames = new Map();

  for (const s of spaces) {
    if (typeof s.name !== 'string' || !s.name) { err(`${where(s)}: missing name`); continue; }
    if (s.name.length > MAX_NAME) err(`${where(s)}: name is ${s.name.length} chars (max ${MAX_NAME})`);
    if (/[\u0000-\u001f]/.test(s.name)) err(`${where(s)}: name contains control characters`);

    switch (s.type) {
      case 'property': {
        if (!groups[s.group]) err(`${where(s)}: unknown group "${s.group}"`);
        if (!isPositiveInt(s.price)) err(`${where(s)}: price must be a positive integer`);
        if (s.mortgage !== Math.floor(s.price / 2)) err(`${where(s)}: mortgage must be floor(price/2)`);
        if (!isPositiveInt(s.houseCost)) err(`${where(s)}: houseCost must be a positive integer`);
        if (!Array.isArray(s.rent) || s.rent.length !== 5) err(`${where(s)}: rent must have 5 entries`);
        else for (let k = 1; k < s.rent.length; k++) {
          if (s.rent[k] < s.rent[k - 1]) err(`${where(s)}: rent[${k}] decreases (${s.rent[k - 1]} → ${s.rent[k]})`);
        }
        if (!isPositiveInt(s.hotelRent)) err(`${where(s)}: hotelRent must be a positive integer`);
        else if (Array.isArray(s.rent) && s.hotelRent <= s.rent[4]) err(`${where(s)}: hotelRent must exceed rent[4]`);
        if (propertyNames.has(s.name)) err(`duplicate property name "${s.name}"`);
        propertyNames.set(s.name, s);
        break;
      }
      case 'transit': {
        if (!isPositiveInt(s.price)) err(`${where(s)}: price must be a positive integer`);
        if (s.mortgage !== Math.floor(s.price / 2)) err(`${where(s)}: mortgage must be floor(price/2)`);
        if (!Array.isArray(s.rent) || s.rent.length !== 4) err(`${where(s)}: transit rent must have 4 entries`);
        break;
      }
      case 'utility': {
        if (!isPositiveInt(s.price)) err(`${where(s)}: price must be a positive integer`);
        if (s.mortgage !== Math.floor(s.price / 2)) err(`${where(s)}: mortgage must be floor(price/2)`);
        if (!Array.isArray(s.multiplier) || s.multiplier.length !== 2) err(`${where(s)}: multiplier must have 2 entries`);
        break;
      }
      case 'tax': {
        if (!isPositiveInt(s.amount)) err(`${where(s)}: amount must be a positive integer`);
        break;
      }
      case 'deck': {
        if (!['fortune', 'civic'].includes(s.deck)) err(`${where(s)}: deck must be "fortune" or "civic"`);
        break;
      }
      case 'corner': {
        if (!['start', 'holding', 'park', 'summons'].includes(s.corner)) err(`${where(s)}: bad corner kind`);
        break;
      }
      default:
        err(`${where(s)}: unknown type "${s.type}"`);
    }
  }

  // ---- composition -----------------------------------------------------------------------------
  const props = byType('property');
  if (props.length !== 22) err(`expected 22 properties, found ${props.length}`);
  if (byType('transit').length !== 4) err(`expected 4 transit spaces, found ${byType('transit').length}`);
  if (byType('utility').length !== 2) err(`expected 2 utilities, found ${byType('utility').length}`);
  if (byType('tax').length !== 2) err(`expected 2 tax spaces, found ${byType('tax').length}`);
  const corners = byType('corner');
  if (corners.length !== 4) err(`expected 4 corners, found ${corners.length}`);
  const cornerKinds = corners.map((c) => c.corner).sort().join(',');
  if (cornerKinds !== 'holding,park,start,summons') err(`corners must be start/holding/park/summons, got ${cornerKinds}`);
  for (const c of corners) {
    if (![0, 10, 20, 30].includes(c.idx)) err(`${where(c)}: corners must sit at 0, 10, 20, 30`);
  }
  if (byType('deck').filter((s) => s.deck === 'civic').length !== 3) err('expected 3 CIVIC spaces');
  if (byType('deck').filter((s) => s.deck === 'fortune').length !== 3) err('expected 3 FORTUNE spaces');

  // group sizes
  const sizes = {};
  for (const p of props) sizes[p.group] = (sizes[p.group] ?? 0) + 1;
  const sizeList = groupIds.map((g) => sizes[g] ?? 0).sort();
  if (sizeList.join(',') !== [...GROUP_SIZES].sort().join(',')) {
    err(`group sizes must be ${GROUP_SIZES.join('/')}, got ${JSON.stringify(sizes)}`);
  }

  // naming convention: property names are 1–2 words, optional single suffix, no punctuation
  for (const p of props) {
    if (!/^[A-Z][A-Za-z']*( [A-Za-z][A-Za-z']*)*( (St|Ave|Row|Ln|Pl|Way|Walk|Rise))?$/.test(p.name)) {
      err(`space ${p.idx} (${p.name}): name breaks the naming convention`);
    }
    if (NAME_SUFFIXES.test(p.name) === false && p.idx > 0) { /* suffix is optional */ }
  }

  // ---- decks -----------------------------------------------------------------------------------
  for (const deckName of ['fortune', 'civic']) {
    const deck = board.decks?.[deckName];
    if (!Array.isArray(deck)) { err(`decks.${deckName} must be an array`); continue; }
    if (deck.length !== DECK_SIZE) err(`decks.${deckName}: expected ${DECK_SIZE} cards, found ${deck.length}`);
    const ids = new Set();
    for (const card of deck) {
      if (!card.id) err(`decks.${deckName}: a card has no id`);
      if (ids.has(card.id)) err(`decks.${deckName}: duplicate card id "${card.id}"`);
      ids.add(card.id);
      if (typeof card.text !== 'string' || card.text.length < 10) err(`decks.${deckName}/${card.id}: text too short`);
      const e = card.effect ?? {};
      const kinds = ['moveTo', 'moveToNearest', 'move', 'cash', 'jailCard', 'jail', 'repairs', 'eachPlayer'];
      if (!kinds.includes(e.kind)) err(`decks.${deckName}/${card.id}: unknown effect "${e.kind}"`);
      if (e.kind === 'moveTo' && !(e.tile >= 0 && e.tile < 40)) err(`decks.${deckName}/${card.id}: moveTo out of range`);
      if (e.kind === 'cash' && !Number.isInteger(e.amount)) err(`decks.${deckName}/${card.id}: cash amount must be an integer`);
      if (e.kind === 'jailCard' && deck.filter((c) => c.effect?.kind === 'jailCard').length !== 1) {
        err(`decks.${deckName}: must contain exactly one jailCard`);
      }
      if ((e.kind === 'repairs' || e.kind === 'eachPlayer') && !isPositiveInt(Math.abs(e.amount ?? e.perHouse))) {
        err(`decks.${deckName}/${card.id}: repairs/eachPlayer needs positive rates`);
      }
    }
  }

  // ---- tokens ----------------------------------------------------------------------------------
  const tokens = board.tokens ?? [];
  if (tokens.length < (board.maxPlayers ?? 6)) err(`need at least ${board.maxPlayers ?? 6} tokens, found ${tokens.length}`);
  if (new Set(tokens).size !== tokens.length) err('duplicate token ids');

  return board;
}

// ---- main --------------------------------------------------------------------------------------
const [file, ...flags] = process.argv.slice(2);
const quiet = flags.includes('--quiet');
if (!file) {
  console.error('usage: node scripts/validate-board.mjs <board.json> [--quiet]');
  process.exit(2);
}

let board;
try {
  board = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`✗ ${file}: ${e.message}`);
  process.exit(1);
}

validate(board);

if (errors.length) {
  console.error(`✗ ${file}: ${errors.length} problem${errors.length === 1 ? '' : 's'}`);
  for (const e of errors) console.error(`   · ${e}`);
  process.exit(1);
}

if (!quiet) {
  const props = board.spaces.filter((s) => s.type === 'property');
  const totalValue = props.reduce((n, p) => n + p.price, 0);
  const totalRent = props.reduce((n, p) => n + p.hotelRent, 0);
  console.log(`✓ ${file} — "${board.title}"`);
  console.log(`   40 spaces · ${props.length} properties in ${Object.keys(board.groups).length} groups`);
  console.log(`   total property value $${totalValue} · total hotel rent $${totalRent}/landing`);
  console.log(`   decks: ${Object.entries(board.decks).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
  console.log(`   start $${board.startCash} · salary $${board.salary} · ${board.tokens.length} tokens`);
}
