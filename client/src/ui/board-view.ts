/**
 * The board (docs/07 §3).
 *
 * Two rules shape this file:
 *  1. Every tile is a real `<button>` with an accessible name that states its full condition, because
 *     the board is the game's only map and it must work with a keyboard and a screen reader.
 *  2. Ownership, mortgage and buildings are encoded three ways (colour, shape, text) so the board is
 *     readable without relying on colour (P10, docs/07 §9).
 *
 * The board is rebuilt only when the board data itself changes; a re-render patches the 40 tiles'
 * attributes instead, which keeps keyboard focus where the player left it.
 */

import type { Board, GameState, Player, PlayerId, TileIndex } from '../../../engine/src/index.ts';
import { at, computeRent, fmtMoney } from '../../../engine/src/index.ts';
import { seatColor, initials } from './dom.ts';

export interface BoardView {
  el: HTMLElement;
  /** where the dice tray belongs: passed in by the app so the board never imports the dice */
  diceSlot: HTMLElement;
  update(state: GameState, selected: TileIndex | null): void;
  /** called when a tile is activated (click or Enter) */
  onSelect(fn: (idx: TileIndex, el: HTMLElement) => void): void;
  /**
   * Walk a token along `path` and settle it on `to` (docs/07 §12.1). Resolves when it arrives, so the
   * caller can reveal the landing consequence afterwards. A no-op when the path is empty or the user
   * asked for reduced motion.
   */
  walk(seatId: PlayerId, path: TileIndex[], to: TileIndex, totalMs?: number): Promise<void>;
  /** pulse the tile that was just landed on, so the eye can find it after the camera moves */
  land(idx: TileIndex): void;
  /** the token element for a seat, so the caller can measure or animate it */
  tokenFor(seatId: PlayerId): HTMLElement | null;
}

const CORNER_ICON: Record<string, string> = {
  start: '▲',
  holding: '▣',
  park: '⏸',
  summons: '➜',
};

const SPECIAL_ICON = { tax: 'Σ', transit: '⇅', utility: '⚡', deck: '❖' } as const;

export function createBoardView(board: Board): BoardView {
  const tiles = new Map<TileIndex, HTMLElement>();
  /** the live token element per seat, kept as they are re-rendered so travel can start from it */
  const tokensBySeat = new Map<string, HTMLElement>();
  const el = document.createElement('div');
  el.className = 'board';
  el.setAttribute('role', 'grid');
  el.setAttribute('aria-label', `${board.title} board, 40 spaces`);

  const selectHandlers: ((idx: TileIndex, el: HTMLElement) => void)[] = [];

  // ---- static structure -------------------------------------------------------------------------
  for (const space of board.spaces) {
    const corner = space.type === 'corner';
    const band = 'group' in space && space.group ? board.groups[space.group]?.hex : undefined;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `tile${corner ? ' corner' : ''}`;
    button.dataset.idx = String(space.idx);
    button.setAttribute('role', 'gridcell');
    button.style.gridColumn = String(cellColumn(space.idx));
    button.style.gridRow = String(cellRow(space.idx));
    button.dataset.side = sideOf(space.idx);
    if (band) button.style.setProperty('--band', band);

    const bandEl = document.createElement('span');
    bandEl.className = 'band';
    bandEl.setAttribute('aria-hidden', 'true');
    button.append(bandEl);

    const label = document.createElement('span');
    label.className = 'label';

    if (corner) {
      const icon = document.createElement('span');
      icon.className = 'icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = CORNER_ICON[space.corner] ?? '•';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = space.name;
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = 'sub' in space ? (space as { sub?: string }).sub ?? '' : '';
      label.append(icon, name, sub);
    } else {
      if (space.type === 'tax' || space.type === 'transit' || space.type === 'utility' || space.type === 'deck') {
        button.classList.add('special');
        const icon = document.createElement('span');
        icon.className = 'icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = SPECIAL_ICON[space.type];
        label.append(icon);
      }
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = space.name;
      label.append(name);

      if ('price' in space) {
        const price = document.createElement('span');
        price.className = 'price';
        price.textContent = fmtMoney(space.price);
        label.append(price);
      } else if (space.type === 'tax') {
        const amount = document.createElement('span');
        amount.className = 'price';
        amount.textContent = fmtMoney(space.amount);
        label.append(amount);
      }

      if ('group' in space && space.group) {
        const tag = document.createElement('span');
        tag.className = 'tagline';
        tag.textContent = board.groups[space.group]?.tag ?? '';
        label.append(tag);
      }
    }

    button.append(label);

    // Mutable overlays: owner chip, mortgage chip, houses, tokens.
    // A static, truthful name at build time so the board is never nameless before the first update
    // (screen readers and the keyboard can reach it the moment it is in the DOM).
    button.setAttribute('aria-label', staticName(board, space));

    const owner = document.createElement('span');
    owner.className = 'ownerchip';
    owner.hidden = true;
    const mchip = document.createElement('span');
    mchip.className = 'mchip';
    mchip.textContent = 'M';
    mchip.hidden = true;
    const houses = document.createElement('span');
    houses.className = 'houses';
    const tokens = document.createElement('span');
    tokens.className = 'tokens';
    button.append(owner, mchip, houses, tokens);

    button.addEventListener('click', () => {
      for (const fn of selectHandlers) fn(space.idx, button);
    });

    tiles.set(space.idx, button);
    el.append(button);
  }

  // ---- the centre ------------------------------------------------------------------------------
  const centre = document.createElement('div');
  centre.className = 'centre';
  centre.setAttribute('role', 'presentation');
  const brand = document.createElement('div');
  brand.className = 'brand';
  brand.textContent = board.title.toUpperCase();
  const round = document.createElement('div');
  round.className = 'round';
  const decks = document.createElement('div');
  decks.className = 'decks';
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'Select any space to read its deed.';
  // Dice sit under the name and above the status copy: the eye lands on the town, then the throw.
  const diceSlot = document.createElement('div');
  diceSlot.className = 'centre-dice';
  centre.append(brand, diceSlot, round, decks, hint);
  el.append(centre);

  // Numbers are placed by CSS grid, so the centre needs no explicit coordinates beyond its span.
  centre.style.gridColumn = '2 / 11';
  centre.style.gridRow = '2 / 11';

  // ---- updates ---------------------------------------------------------------------------------
  function update(state: GameState, selected: TileIndex | null): void {
    const seatIndex = new Map<string, number>();
    state.players.forEach((p, i) => seatIndex.set(p.id, i));

    for (const [idx, button] of tiles) {
      const tile = at(state.tiles, idx);

      const ownerName = tile.owner ? state.players.find((p) => p.id === tile.owner)?.name ?? tile.owner : null;
      button.classList.toggle('owned', tile.owner !== null);
      button.classList.toggle('mortgaged', tile.mortgaged);
      button.classList.toggle('selected', idx === selected);

      const ownerChip = button.querySelector<HTMLElement>('.ownerchip');
      if (ownerChip) {
        if (tile.owner) {
          const i = seatIndex.get(tile.owner) ?? 0;
          ownerChip.hidden = false;
          ownerChip.style.setProperty('--owner', seatColor(i));
          ownerChip.style.background = seatColor(i);
          ownerChip.textContent = initials(ownerName ?? '?').slice(0, 1);
        } else {
          ownerChip.hidden = true;
        }
      }
      const mchip = button.querySelector<HTMLElement>('.mchip');
      if (mchip) mchip.hidden = !tile.mortgaged;

      // Buildings: dots, or one bar for a hotel.
      const houses = button.querySelector<HTMLElement>('.houses');
      if (houses) {
        houses.replaceChildren();
        if (tile.hotel) {
          const bar = document.createElement('i');
          bar.className = 'hotel';
          houses.append(bar);
        } else {
          for (let i = 0; i < tile.houses; i++) houses.append(document.createElement('i'));
        }
      }

      // Tokens: the current player's token carries a halo.
      const tokens = button.querySelector<HTMLElement>('.tokens');
      if (tokens) {
        tokens.replaceChildren();
        const here = state.players.filter((p) => p.pos === idx && !p.bankrupt);
        for (const p of here.slice(0, 5)) {
          const token = tokenEl(p, seatIndex.get(p.id) ?? 0, state.currentId === p.id);
          tokensBySeat.set(p.id, token);
          tokens.append(token);
        }
        if (here.length > 5) {
          const more = document.createElement('span');
          more.className = 'token overflow';
          more.textContent = `+${here.length - 5}`;
          tokens.append(more);
        }
      }

      // Accessible name: the whole condition of the tile in one sentence (docs/07 §3.1).
      button.setAttribute('aria-label', describe(board, state, idx, ownerName));
      button.setAttribute('aria-selected', idx === selected ? 'true' : 'false');
    }

    round.textContent = state.phase === 'LOBBY' ? 'Lobby' : `Round ${state.round} · turn ${state.turn}`;
    const fortune = state.decks.fortune.order.length;
    const civic = state.decks.civic.order.length;
    decks.replaceChildren(
      deckCount('Fortune', fortune),
      deckCount('Civic', civic),
    );

    if (state.phase === 'GAME_OVER' && state.winner) {
      const w = state.players.find((p) => p.id === state.winner);
      hint.textContent = `${w?.name ?? 'The winner'} wins.`;
    } else if (state.phase === 'AUCTION' && state.auction) {
      hint.textContent = `Auction: ${at(board.spaces, state.auction.tile).name}`;
    } else {
      const cur = state.players.find((p) => p.id === state.currentId);
      hint.textContent = cur ? `${cur.name}'s turn` : 'Select any space to read its deed.';
    }
  }

  function describe(board: Board, state: GameState, idx: TileIndex, ownerName: string | null): string {
    const space = at(board.spaces, idx);
    const tile = at(state.tiles, idx);
    const parts: string[] = [space.name];
    if ('group' in space && space.group) parts.push(board.groups[space.group]?.name ?? '');
    if ('price' in space) parts.push(fmtMoney(space.price));
    if (space.type === 'tax') parts.push(`pay ${fmtMoney(space.amount)}`);

    if (ownerName) {
      parts.push(`owned by ${ownerName}`);
      if (tile.mortgaged) parts.push('mortgaged');
      else if (tile.hotel) parts.push('hotel');
      else if (tile.houses > 0) parts.push(`${tile.houses} house${tile.houses > 1 ? 's' : ''}`);
      if (tile.owner) {
        // Rent is quoted for a visitor who is not the owner: asking as the owner always returns zero,
        // which is what the first version of this line did.
        const visitor = state.players.find((p) => p.id !== tile.owner && !p.bankrupt);
        const rent = computeRent(board, state, idx, visitor?.id ?? 'p1', state.lastRollForRent);
        if (rent.amount > 0) parts.push(`rent ${fmtMoney(rent.amount)}`);
      }
    } else if ('price' in space) {
      parts.push('unowned');
    }
    return parts.filter(Boolean).join(', ');
  }

  // ---- travel ---------------------------------------------------------------------------------

  const walk = async (seatId: PlayerId, path: TileIndex[], to: TileIndex, totalMs = 0): Promise<void> => {
    const source = tokensBySeat.get(seatId);
    if (!source || path.length === 0) return;
    const seat = [...tokensBySeat.keys()].indexOf(seatId);
    const size = Math.max(8, source.getBoundingClientRect().width);
    await flyToken(el, source, path, seatColor(seat < 0 ? 0 : seat), size, totalMs);
    landPulse(el, to);
  };

  const land = (idx: TileIndex) => landPulse(el, idx);

  return {
    el,
    diceSlot,
    update,
    onSelect(fn) {
      selectHandlers.push(fn);
    },
    walk,
    land,
    tokenFor: (id) => tokensBySeat.get(id) ?? null,
  };
}

/**
 * Token travel. The tokens are real elements inside their tiles, so moving one means: take a copy of it,
 * fly the copy along the tile centres, then drop the original in the destination. Moving the original
 * itself would mean re-parenting it 8 times and re-rendering the board on every hop.
 */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function centreOf(board: HTMLElement, idx: TileIndex): { x: number; y: number } | null {
  const tile = board.querySelector<HTMLElement>(`.tile[data-idx="${idx}"]`);
  if (!tile) return null;
  const b = board.getBoundingClientRect();
  const t = tile.getBoundingClientRect();
  if (b.width === 0 || t.width === 0) return null;
  return { x: t.left - b.left + t.width / 2, y: t.top - b.top + t.height / 2 };
}

function flyToken(
  host: HTMLElement,
  source: HTMLElement,
  path: TileIndex[],
  hue: string,
  size: number,
  /** total travel time; 0 means "time it by distance" */
  totalMs = 0,
): Promise<void> {
  const start = source.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.classList.add('token-ghost');
  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  // Near the viewport width so hop times stay sensible; 0.6 s per hop with the 130 ms cap.
  // A caller-supplied duration lets the turn keep an even tempo: a 12 gets a long walk, a 2 a short
  // one, and the engine of the turn is the sum of dice + walk (docs/07 §12.1).
  const hopMs = prefersReducedMotion()
    ? 0
    : totalMs > 0
      ? Math.max(28, Math.min(220, totalMs / Math.max(1, path.length)))
      : Math.max(60, Math.min(130, 900 / Math.max(1, path.length)));
  ghost.style.transitionDuration = `${Math.round(hopMs)}ms`;
  ghost.style.background = hue;
  // Fixed, not absolute: the ghost is laid out against the viewport (see .token-ghost), so the board
  // being scaled by the camera cannot scale it too, and page scroll cannot drag it out of place.
  ghost.style.left = `${start.left + start.width / 2 - size / 2}px`;
  ghost.style.top = `${start.top + start.height / 2 - size / 2}px`;
  host.append(ghost);

  const x0 = parseFloat(ghost.style.left);
  const y0 = parseFloat(ghost.style.top);
  const hop = Number.parseFloat(ghost.style.transitionDuration) || 0;
  const hopLift = Math.max(5, Math.min(16, size * 0.7));
  return new Promise<void>((resolve) => {
    let i = 0;
    const finish = () => {
      ghost.remove();
      resolve();
    };
    const step = () => {
      if (i >= path.length) {
        finish();
        return;
      }
      const c = centreOf(host, path[i]!);
      i++;
      if (!c) {
        // No layout (jsdom, or the board is hidden): skip the theatre, still resolve.
        finish();
        return;
      }
      // Both rectangles are viewport-space, so this is already correct under the camera's transform.
      const dx = c.x - size / 2 - x0;
      const dy = c.y - size / 2 - y0;
      // The hop: the token lifts mid-step and lands, which is what makes a move read as travel
      // rather than a slide. Two frames of lift, then the tile centre.
      ghost.style.transform = `translate(${dx}px, ${dy - hopLift}px) scale(1.1)`;
      window.setTimeout(() => {
        ghost.style.transform = `translate(${dx}px, ${dy}px) scale(1)`;
      }, Math.max(20, hop * 0.55));
      ghost.classList.toggle('over', i === path.length);
      window.setTimeout(step, hop);
    };
    // Two frames so the browser paints the starting position before the first transition.
    requestAnimationFrame(() => requestAnimationFrame(step));
  });
}

function landPulse(host: HTMLElement, idx: TileIndex): void {
  const tile = host.querySelector<HTMLElement>(`.tile[data-idx="${idx}"]`);
  if (!tile) return;
  tile.classList.remove('just-landed');
  // Force a reflow so the class re-triggers when the same tile is landed on twice.
  void tile.offsetWidth;
  tile.classList.add('just-landed');
  window.setTimeout(() => tile.classList.remove('just-landed'), 900);
}

/** The name of a space before any game state is known: enough to navigate and identify it. */
function staticName(board: Board, space: Board['spaces'][number]): string {
  const parts: string[] = [space.name];
  const group = 'group' in space && space.group ? board.groups[space.group] : null;
  if (group) parts.push(`${group.name} (${group.tag})`);
  if ('price' in space) parts.push(fmtMoney(space.price));
  if (space.type === 'tax') parts.push(`pay ${fmtMoney(space.amount)}`);
  return parts.join(', ');
}

function tokenEl(p: Player, seat: number, active: boolean): HTMLElement {
  const t = document.createElement('span');
  t.className = `token${active ? ' active' : ''}`;
  t.style.setProperty('--pc', seatColor(seat));
  t.style.background = seatColor(seat);
  t.textContent = initials(p.name).slice(0, 1);
  t.title = p.name;
  return t;
}

function deckCount(label: string, n: number): HTMLElement {
  const wrap = document.createElement('span');
  wrap.append(document.createTextNode(`${label} `));
  const b = document.createElement('b');
  b.textContent = String(n);
  wrap.append(b);
  return wrap;
}

// The grid mapping lives in state/board-layout.ts; these thin wrappers keep this file about the DOM.
import { cellFor } from '../state/board-layout.ts';
function cellColumn(idx: number): number {
  return cellFor(idx).col;
}
function cellRow(idx: number): number {
  return cellFor(idx).row;
}
function sideOf(idx: number): string {
  return cellFor(idx).side;
}
