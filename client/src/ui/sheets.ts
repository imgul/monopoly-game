/**
 * Sheets (docs/07 §5). One sheet at a time, closed by the same gesture that opened it, with focus
 * trapped while it is open — the board stays visible behind it.
 *
 * The deed, portfolio, player, log, trade, rules and menu sheets all live here because they share one
 * frame. Each builder returns a body element; the frame handles the chrome, focus and dismissal.
 */

import {
  type Action,
  type Board,
  type GameState,
  type PlayerId,
  type TileIndex,
  type TradeDraft,
  canBuild,
  canMortgage,
  canSellHotel,
  canSellHouse,
  canUnmortgage,
  computeRent,
  fmtMoney,
  groupTiles,
  netWorth,
  ownedTiles,
  unmortgageCost,
} from '../../../engine/src/index.ts';
import { at } from '../../../engine/src/index.ts';
import { h, fill, initials, money, seatColor } from './dom.ts';
import { play, setSoundEnabled, soundEnabled, unlockAudio } from './sound.ts';

export type SheetKind = 'deed' | 'portfolio' | 'player' | 'log' | 'trade' | 'rules' | 'menu' | 'standings';

export interface SheetContext {
  board: Board;
  state: GameState;
  you: PlayerId | null;
  onAction(action: Action): void;
  onClose(): void;
  onOpen(kind: SheetKind, arg?: unknown): void;
}

let openSheet: { backdrop: HTMLElement; sheet: HTMLElement; restore: HTMLElement | null } | null = null;

export function closeSheet(): void {
  if (!openSheet) return;
  openSheet.backdrop.remove();
  openSheet.sheet.remove();
  openSheet.restore?.focus?.();
  openSheet = null;
}

export function isSheetOpen(): boolean {
  return openSheet !== null;
}

/** Open a sheet. `title` is text; `body` is a fully built element. */
export function openSheetWith(
  title: string,
  body: HTMLElement,
  ctx: SheetContext,
  opts: { wide?: boolean } = {},
): void {
  closeSheet();
  const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const closeBtn = h('button', { class: 'sheet-close', type: 'button', 'aria-label': 'Close' }, '✕');
  closeBtn.addEventListener('click', () => ctx.onClose());

  const head = h('div', { class: 'sheet-head' }, h('h2', {}, title), closeBtn);
  const sheet = h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    head,
    h('div', { class: 'sheet-body' }, body),
  );
  if (opts.wide) sheet.style.width = 'min(520px, calc(100vw - var(--sp-6)))';

  const backdrop = h('div', { class: 'sheet-backdrop' });
  backdrop.addEventListener('click', () => ctx.onClose());

  document.body.append(backdrop, sheet);
  openSheet = { backdrop, sheet, restore };

  // Escape closes; Tab cycles inside the sheet.
  sheet.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      ctx.onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [...sheet.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  (sheet.querySelector('button, input') as HTMLElement | null)?.focus();
}

// ---------------------------------------------------------------------------------------------
// Deed
// ---------------------------------------------------------------------------------------------

export function deedSheet(idx: TileIndex, ctx: SheetContext): void {
  const { board, state, you } = ctx;
  const space = at(board.spaces, idx);
  const tile = at(state.tiles, idx);
  const own = space.type === 'property' || space.type === 'transit' || space.type === 'utility';
  const group = 'group' in space && space.group ? board.groups[space.group] : null;
  const owner = tile.owner ? state.players.find((p) => p.id === tile.owner) : null;
  const seat = owner ? state.players.indexOf(owner) : 0;

  const rows: [string, string][] = [];
  if (space.type === 'property') {
    rows.push(['Base rent', fmtMoney(space.rent[0])]);
    for (let i = 1; i <= 4; i++) rows.push([`${i} house${i > 1 ? 's' : ''}`, fmtMoney(at(space.rent, i))]);
    rows.push(['Hotel', fmtMoney(space.hotelRent)]);
    rows.push(['House cost', fmtMoney(space.houseCost)]);
    rows.push(['Mortgage', fmtMoney(space.mortgage)]);
  } else if (space.type === 'transit') {
    rows.push(['1 line', fmtMoney(space.rent[0])]);
    rows.push(['2 lines', fmtMoney(space.rent[1])]);
    rows.push(['3 lines', fmtMoney(space.rent[2])]);
    rows.push(['4 lines', fmtMoney(space.rent[3])]);
    rows.push(['Mortgage', fmtMoney(space.mortgage)]);
  } else if (space.type === 'utility') {
    rows.push(['One owned', `${space.multiplier[0]} × dice`]);
    rows.push(['Both owned', `${space.multiplier[1]} × dice`]);
    rows.push(['Mortgage', fmtMoney(space.mortgage)]);
  } else if (space.type === 'tax') {
    rows.push(['Payable', fmtMoney(space.amount)]);
  }

  const body = h('div', {});
  const card = h('div', { class: 'deed' });
  card.style.setProperty('--band', group?.hex ?? 'var(--surface-3)');
  fill(
    card,
    h(
      'div',
      { class: 'head' },
      h('div', { class: 'grp' }, group ? `${group.tag} · ${group.name}` : space.type === 'tax' ? 'Fee' : 'Space'),
      h('h3', {}, space.name),
      'price' in space ? h('div', { class: 'muted money' }, fmtMoney(space.price)) : null,
    ),
    owner
      ? h(
          'div',
          { class: 'head', style: 'border-bottom:1px solid var(--line)' },
          h(
            'div',
            { class: 'owner-line' },
            h(
              'span',
              { class: 'swatch', style: `background:${seatColor(seat)}` },
              initials(owner.name).slice(0, 1),
            ),
            h('span', {}, `${owner.name}`),
            tile.mortgaged ? h('span', { class: 'faint' }, ' · mortgaged') : null,
            tile.hotel ? h('span', { class: 'faint' }, ' · hotel') : null,
            !tile.hotel && tile.houses > 0 ? h('span', { class: 'faint' }, ` · ${tile.houses} houses`) : null,
          ),
        )
      : null,
    h(
      'dl',
      {},
      ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
    ),
    h(
      'div',
      { class: 'foot' },
      own && group && owner
        ? `${group.name}: ${groupTiles(board, group.tag).every((i) => at(state.tiles, i).owner === owner.id) ? 'full set — double rent, buildable' : 'rent doubles only with the full set'}`
        : 'A quiet space.',
    ),
  );
  body.append(card);

  // Contextual actions, only when legal for this seat.
  if (own && you) {
    const actions = h('div', { class: 'sheet-body', style: 'padding:0' });
    if (tile.owner !== null) {
      const rent = computeRent(board, state, idx, tile.owner, state.lastRollForRent);
      if (rent.amount > 0 && tile.owner !== you) {
        actions.append(h('p', { class: 'muted', style: 'margin:0;font-size:13px' }, `Rent on landing: ${fmtMoney(rent.amount)} (${rent.basis}).`));
      }
    }
    if (canMortgage(board, state, you, idx).ok) {
      actions.append(
        button(`Mortgage for ${fmtMoney((space as { mortgage?: number }).mortgage ?? 0)}`, () =>
        ctx.onAction({ t: 'MORTGAGE', tile: idx }),
      ));
    }
    if (canUnmortgage(board, state, you, idx).ok) {
      const cost = unmortgageCost((space as { mortgage?: number }).mortgage ?? 0);
      actions.append(button(`Lift mortgage for ${money(cost)}`, () => ctx.onAction({ t: 'UNMORTGAGE', tile: idx })));
    }
    if (canBuild(board, state, you, idx).ok) {
      actions.append(button(`Build for ${fmtMoney((space as { houseCost?: number }).houseCost ?? 0)}`, () => ctx.onAction({ t: 'BUILD', tile: idx })));
    }
    if (canSellHouse(board, state, you, idx).ok) {
      actions.append(button('Sell a house', () => ctx.onAction({ t: 'SELL_HOUSE', tile: idx })));
    }
    if (canSellHotel(board, state, you, idx).ok) {
      actions.append(button('Sell the hotel', () => ctx.onAction({ t: 'SELL_HOTEL', tile: idx })));
    }
    if (actions.childElementCount > 0) body.append(actions);
  }

  openSheetWith(space.name, body, ctx);
}

function button(label: string, onClick: () => void): HTMLElement {
  const b = h('button', { class: 'btn', type: 'button' }, label);
  b.style.minHeight = '44px';
  b.addEventListener('click', onClick);
  return b;
}

// ---------------------------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------------------------

export function portfolioSheet(ctx: SheetContext): void {
  const { board, state, you } = ctx;
  const body = h('div', { class: 'sheet-body', style: 'padding:0' });
  if (!you) return openSheetWith('Portfolio', h('p', { class: 'empty' }, 'No seat selected.'), ctx);

  const me = at(state.players, state.players.findIndex((p) => p.id === you));
  const mine = ownedTiles(state, you);
  const groups = [...new Set(mine.map((i) => ('group' in at(board.spaces, i) ? (at(board.spaces, i) as { group?: string }).group : undefined)).filter(Boolean))] as string[];

  body.append(
    h(
      'div',
      { class: 'row', style: 'background:transparent;padding:0' },
      h('span', { class: 'muted' }, `${me.name}`),
      h('span', { class: 'money' }, money(me.cash)),
    ),
    h('div', { class: 'muted', style: 'font-size:12px' }, `Net worth ${money(netWorth(board, state, you))} · ${mine.length} parcels`),
  );

  for (const group of groups) {
    const tiles = groupTiles(board, group);
    const complete = tiles.every((i) => at(state.tiles, i).owner === you);
    const meta = board.groups[group];
    const rows = h('div', { class: 'rowgroup' });
    rows.append(
      h(
        'div',
        { class: 'gname' },
        h('span', {}, `${meta?.tag ?? group} ${meta?.name ?? ''}`),
        h('span', { class: complete ? 'money' : 'faint', style: complete ? 'color:var(--pos)' : '' }, complete ? 'full set' : `${tiles.filter((i) => at(state.tiles, i).owner === you).length}/${tiles.length}`),
      ),
    );
    for (const idx of tiles) {
      const tile = at(state.tiles, idx);
      if (tile.owner !== you) continue;
      const space = at(board.spaces, idx);
      const acts = h('div', { class: 'acts' });
      if (canBuild(board, state, you, idx).ok) acts.append(mini('+', () => ctx.onAction({ t: 'BUILD', tile: idx }), 'Build'));
      if (canSellHouse(board, state, you, idx).ok) acts.append(mini('−', () => ctx.onAction({ t: 'SELL_HOUSE', tile: idx }), 'Sell a house'));
      if (canSellHotel(board, state, you, idx).ok) acts.append(mini('⤓', () => ctx.onAction({ t: 'SELL_HOTEL', tile: idx }), 'Sell the hotel'));
      if (canMortgage(board, state, you, idx).ok) acts.append(mini('M', () => ctx.onAction({ t: 'MORTGAGE', tile: idx }), 'Mortgage'));
      if (canUnmortgage(board, state, you, idx).ok) acts.append(mini('U', () => ctx.onAction({ t: 'UNMORTGAGE', tile: idx }), 'Lift mortgage'));

      rows.append(
        h(
          'div',
          { class: 'row' },
          h(
            'span',
            { class: 'nm' },
            h('span', { class: 'dot', style: `background:${meta?.hex ?? 'var(--line)'}` }),
            h('span', {}, space.name),
            tile.mortgaged ? h('span', { class: 'faint' }, ' M') : null,
            tile.hotel ? h('span', { class: 'faint' }, ' hotel') : tile.houses > 0 ? h('span', { class: 'faint' }, ` ${tile.houses}h`) : null,
          ),
          acts,
        ),
      );
    }
    body.append(rows);
  }

  const other = mine.filter((i) => !('group' in at(board.spaces, i)) || !(at(board.spaces, i) as { group?: string }).group);
  if (other.length > 0) {
    const rows = h('div', { class: 'rowgroup' });
    rows.append(h('div', { class: 'gname' }, h('span', {}, 'Lines and utilities')));
    for (const idx of other) {
      const space = at(board.spaces, idx);
      const acts = h('div', { class: 'acts' });
      if (canMortgage(board, state, you, idx).ok) acts.append(mini('M', () => ctx.onAction({ t: 'MORTGAGE', tile: idx }), 'Mortgage'));
      if (canUnmortgage(board, state, you, idx).ok) acts.append(mini('U', () => ctx.onAction({ t: 'UNMORTGAGE', tile: idx }), 'Lift mortgage'));
      rows.append(h('div', { class: 'row' }, h('span', { class: 'nm' }, h('span', {}, space.name)), acts));
    }
    body.append(rows);
  }

  if (mine.length === 0) body.append(h('p', { class: 'empty' }, 'No deeds yet. Land on an unowned space and buy it.'));
  openSheetWith(`${me.name}'s portfolio`, body, ctx);
}

function mini(label: string, onClick: () => void, title: string): HTMLElement {
  const b = h('button', { class: 'icon-mini', type: 'button', title, 'aria-label': title }, label);
  b.addEventListener('click', onClick);
  return b;
}

// ---------------------------------------------------------------------------------------------
// Player (read-only)
// ---------------------------------------------------------------------------------------------

export function playerSheet(id: PlayerId, ctx: SheetContext): void {
  const { board, state } = ctx;
  const player = state.players.find((p) => p.id === id);
  if (!player) return;
  const mine = ownedTiles(state, id);
  const body = h('div', { class: 'sheet-body', style: 'padding:0' });
  body.append(
    h('div', { class: 'row', style: 'background:transparent;padding:0' }, h('span', {}, player.name), h('span', { class: 'money' }, money(player.cash))),
    h('div', { class: 'muted', style: 'font-size:12px' }, `Net worth ${money(netWorth(board, state, id))} · ${mine.length} parcels · on ${at(board.spaces, player.pos).name}`),
  );
  if (mine.length === 0) body.append(h('p', { class: 'empty' }, 'No deeds.'));
  for (const idx of mine) {
    const tile = at(state.tiles, idx);
    body.append(
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'nm' }, h('span', {}, at(board.spaces, idx).name)),
        h('span', { class: 'faint' }, tile.mortgaged ? 'mortgaged' : tile.hotel ? 'hotel' : tile.houses > 0 ? `${tile.houses} houses` : ''),
      ),
    );
  }
  openSheetWith(player.name, body, ctx);
}

// ---------------------------------------------------------------------------------------------
// Log
// ---------------------------------------------------------------------------------------------

const FILTERS = ['all', 'money', 'cards', 'trades', 'property', 'turn'] as const;
type Filter = (typeof FILTERS)[number];
let lastFilter: Filter = 'all';

export function logSheet(ctx: SheetContext): void {
  const { state } = ctx;
  const body = h('div', { class: 'sheet-body', style: 'padding:0' });
  const list = h('div', { class: 'log-list', role: 'log', 'aria-live': 'polite' });
  const filters = h('div', { class: 'log-filters' });

  const draw = () => {
    const rows = state.log.filter((e) => lastFilter === 'all' || e.tags.includes(lastFilter));
    fill(
      list,
      ...rows.slice(-300).map((e) =>
        h(
          'div',
          { class: 'logrow', 'data-tags': e.tags.join(' ') },
          h('span', { class: 'n' }, String(e.n)),
          h('span', { class: 't' }, e.text),
        ),
      ),
    );
    if (rows.length === 0) fill(list, h('p', { class: 'empty' }, 'Nothing here yet.'));
    // Only scroll if the reader was already at the bottom.
    const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 24;
    if (atBottom) list.scrollTop = list.scrollHeight;
  };

  for (const f of FILTERS) {
    const b = h('button', { type: 'button', 'aria-pressed': f === lastFilter ? 'true' : 'false' }, f === 'all' ? 'All' : f[0]!.toUpperCase() + f.slice(1));
    b.addEventListener('click', () => {
      lastFilter = f;
      for (const other of filters.querySelectorAll('button')) other.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      draw();
    });
    filters.append(b);
  }

  body.append(filters, list);
  draw();
  openSheetWith('Action log', body, ctx);
  list.scrollTop = list.scrollHeight;
}

// ---------------------------------------------------------------------------------------------
// Trade
// ---------------------------------------------------------------------------------------------

export function tradeSheet(ctx: SheetContext): void {
  const { board, state, you, onAction } = ctx;
  if (!you) return openSheetWith('Trade', h('p', { class: 'empty' }, 'No seat selected.'), ctx);

  const rivals = state.players.filter((p) => p.id !== you && !p.bankrupt);
  if (rivals.length === 0) return openSheetWith('Trade', h('p', { class: 'empty' }, 'Nobody left to trade with.'), ctx);

  let to = rivals[0]!.id;
  const draft: TradeDraft = { from: you, to, giveTiles: [], getTiles: [], giveCash: 0, getCash: 0, giveJailCards: 0, getJailCards: 0 };

  const body = h('div', { class: 'trade' });

  const render = () => {
    draft.to = to;
    const mine = ownedTiles(state, you);
    const theirs = ownedTiles(state, to);
    const toggle = (list: TileIndex[], tile: TileIndex): TileIndex[] =>
      list.includes(tile) ? list.filter((i) => i !== tile) : [...list, tile];

    const chipsFor = (tiles: TileIndex[], list: TileIndex[], onPick: (i: TileIndex) => void) =>
      h(
        'div',
        { class: 'chips' },
        ...tiles.map((idx) => {
          const b = h('button', { type: 'button', class: 'pick', 'aria-pressed': list.includes(idx) ? 'true' : 'false' }, at(board.spaces, idx).name);
          b.addEventListener('click', () => onPick(idx));
          return b;
        }),
        tiles.length === 0 ? h('span', { class: 'faint' }, 'No deeds') : null,
      );

    const cash = (value: number, max: number, onChange: (n: number) => void) => {
      const input = h('input', { type: 'text', inputmode: 'numeric', value: String(value), 'aria-label': 'Cash' }) as HTMLInputElement;
      input.addEventListener('input', () => {
        const n = Math.max(0, Math.min(max, Number(input.value.replace(/[^0-9]/g, '')) || 0));
        onChange(n);
      });
      const plus = h('button', { class: 'icon-mini', type: 'button', 'aria-label': 'Add cash' }, '+');
      plus.addEventListener('click', () => {
        onChange(Math.min(max, value + 50));
        render();
      });
      const minus = h('button', { class: 'icon-mini', type: 'button', 'aria-label': 'Remove cash' }, '−');
      minus.addEventListener('click', () => {
        onChange(Math.max(0, value - 50));
        render();
      });
      return h('div', { class: 'cashfield' }, h('span', {}, '$'), input, minus, plus);
    };

    const me = state.players.find((p) => p.id === you)!;
    const them = state.players.find((p) => p.id === to)!;

    const left = h(
      'div',
      { class: 'side' },
      h('h3', {}, `You give · ${money(me.cash)}`),
      chipsFor(mine, draft.giveTiles, (idx) => {
        draft.giveTiles = toggle(draft.giveTiles, idx);
        render();
      }),
      cash(draft.giveCash, me.cash, (n) => {
        draft.giveCash = n;
      }),
    );

    const right = h(
      'div',
      { class: 'side' },
      h('h3', {}, `You get · ${money(them.cash)}`),
      chipsFor(theirs, draft.getTiles, (idx) => {
        draft.getTiles = toggle(draft.getTiles, idx);
        render();
      }),
      cash(draft.getCash, them.cash, (n) => {
        draft.getCash = n;
      }),
    );

    const pickRow = h('div', { class: 'chips' });
    for (const r of rivals) {
      const b = h('button', { type: 'button', class: 'pick', 'aria-pressed': r.id === to ? 'true' : 'false' }, r.name);
      b.addEventListener('click', () => {
        to = r.id;
        draft.getTiles = [];
        draft.getCash = 0;
        render();
      });
      pickRow.append(b);
    }

    const hasSomething = draft.giveTiles.length + draft.getTiles.length + draft.giveCash + draft.getCash > 0;
    const propose = h('button', { class: 'btn primary', type: 'button' }, `Propose to ${them.name}`);
    propose.disabled = !hasSomething;
    propose.addEventListener('click', () => {
      onAction({ t: 'PROPOSE_TRADE', draft: { ...draft, to } });
      ctx.onClose();
    });

    fill(
      body,
      h('div', { class: 'gname muted' }, h('span', {}, 'Trade with')),
      pickRow,
      left,
      right,
      h('div', { class: 'muted', style: 'font-size:12px' }, 'Buildings cannot be traded. Mortgaged deeds keep their mortgage.'),
      propose,
    );
  };

  render();
  openSheetWith('Trade', body, ctx, { wide: true });
}

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

export function rulesSheet(ctx: SheetContext): void {
  const rule = (q: string, a: string) => h('div', { class: 'rowgroup' }, h('div', { class: 'gname' }, h('span', {}, q)), h('p', { class: 'muted', style: 'margin:0;font-size:13px' }, a));

  const body = h(
    'div',
    { class: 'sheet-body', style: 'padding:0' },
    rule('Buying', 'Land on an unowned space and buy it for the printed price. If you decline (or cannot afford it) it goes to auction, and you may still bid.'),
    rule('Rent', 'Rent is printed on the deed. Own every space in a neighbourhood to double the base rent, and to build houses.'),
    rule('Building', 'Four houses, then a hotel. Build and sell evenly: a street may never be more than one house ahead of its neighbours in the same group.'),
    rule('Holding', 'Roll a double, pay $50, or use a Get out of Holding card. Rolling a double there does not earn you another roll.'),
    rule('Debt', 'If you cannot pay, sell buildings and mortgage deeds until you can. You may only declare bankruptcy once nothing is left to raise.'),
    rule('Trading', 'Offer money, deeds and cards. Offers stay open until someone accepts them; buildings cannot be traded.'),
    rule('Winning', 'The last player still solvent wins. A bankrupt player hands everything to their creditor, or to the bank when they owe the bank.'),
  );
  openSheetWith('How PARCEL plays', body, ctx);
}

export function menuSheet(ctx: SheetContext): void {
  const { state } = ctx;
  const body = h('div', { class: 'sheet-body', style: 'padding:0' });
  const item = (label: string, onClick: () => void) => {
    const b = h('button', { class: 'btn ghost', type: 'button', style: 'justify-content:flex-start' }, label);
    b.addEventListener('click', onClick);
    return b;
  };
  // Sound is a real switch, not a preference buried in a settings file: it is the first item in the
  // menu, it says what it is, and it remembers the answer (docs/07 §13.2).
  const soundRow = h('button', {
    class: 'btn ghost',
    type: 'button',
    style: 'justify-content:flex-start',
    'aria-pressed': soundEnabled() ? 'true' : 'false',
    'data-sound-toggle': 'true',
  });
  const labelSound = () => {
    soundRow.replaceChildren(h('span', {}, soundEnabled() ? '🔊  Sound on' : '🔇  Sound off'));
    soundRow.setAttribute('aria-pressed', soundEnabled() ? 'true' : 'false');
  };
  soundRow.addEventListener('click', () => {
    setSoundEnabled(!soundEnabled());
    labelSound();
    if (soundEnabled()) {
      unlockAudio();
      play('turn');
    }
  });
  labelSound();

  body.append(
    item('How to play', () => ctx.onOpen('rules')),
    item('Show the log', () => ctx.onOpen('log')),
    soundRow,
    h('div', { class: 'dock-rule' }),
    h('div', { class: 'gname' }, h('span', {}, 'About')),
    h(
      'p',
      { class: 'faint', style: 'margin:0;font-size:12px;line-height:1.5' },
      'PARCEL is an open-source property-trading game with an original board. It is not affiliated with, or endorsed by, any commercial board-game publisher. The rules are a game mechanic; the names, art and text here are original.',
    ),
    h('p', { class: 'faint', style: 'margin:0;font-size:12px' }, `Game seed ${state.seed} · round ${state.round} · ${state.players.length} seats`),
  );
  openSheetWith('Menu', body, ctx);
}

export function standingsSheet(ctx: SheetContext): void {
  const { board, state } = ctx;
  const body = h('div', { class: 'sheet-body', style: 'padding:0' });
  const rows = state.standings ?? state.players.map((p) => ({ id: p.id, netWorth: netWorth(board, state, p.id) }));
  for (const [i, row] of rows.entries()) {
    const p = state.players.find((x) => x.id === row.id);
    body.append(
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'nm' }, h('span', { class: 'faint money' }, `${i + 1}`), h('span', {}, p?.name ?? row.id), p?.bankrupt ? h('span', { class: 'faint' }, ' out') : null),
        h('span', { class: 'money' }, money(row.netWorth)),
      ),
    );
  }
  openSheetWith('Final standings', body, ctx);
}
