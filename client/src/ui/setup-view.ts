/**
 * The first screen: pick a name, pick how many seats are bots, play.
 *
 * One screen, one primary button. The product's whole promise is that you are playing in fifteen
 * seconds, so there is no account, no room code field, and no options drawer on this path — those are
 * later screens for later milestones (docs/07 §1, docs/10 Q2).
 */

import type { Board } from '../../../engine/src/index.ts';
import type { BotPreset, SeatConfig } from '../state/session.ts';
import { h, fill, initials, seatColor } from './dom.ts';

export interface SetupChoice {
  seats: { name: string; kind: 'human' | 'bot'; preset: BotPreset }[];
  preset: BotPreset;
}

const PRESETS: { id: BotPreset; label: string; blurb: string }[] = [
  { id: 'cautious', label: 'Cautious', blurb: 'Holds cash, buys only what it needs' },
  { id: 'balanced', label: 'Balanced', blurb: 'Buys sets, trades, builds when it pays' },
  { id: 'aggressive', label: 'Aggressive', blurb: 'Bids hard, builds early' },
  { id: 'wildcard', label: 'Wildcard', blurb: 'Unpredictable on purpose' },
];

const DEFAULT_NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay'];

export function createSetupView(board: Board): {
  el: HTMLElement;
  /** resolve once the player starts; the promise never rejects */
  done: Promise<SetupChoice>;
} {
  let resolve: (choice: SetupChoice) => void = () => {};
  const done = new Promise<SetupChoice>((r) => {
    resolve = r;
  });

  // Remember the last choice so a rematch is one click.
  const stored = readStored();
  let humanName = stored.name;
  let bots = stored.bots;
  let preset: BotPreset = stored.preset;

  const seatsBox = h('div', { class: 'sheet-body', style: 'padding:0;gap:var(--sp-2)' });

  const renderSeats = () => {
    const rows: HTMLElement[] = [];
    for (let i = 0; i < bots + 1; i++) {
      const isHuman = i === 0;
      const nameInput = h('input', {
        type: 'text',
        maxlength: '12',
        value: isHuman ? humanName : DEFAULT_NAMES[i] ?? `Bot ${i}`,
        'aria-label': isHuman ? 'Your name' : `Bot ${i} name`,
        disabled: !isHuman,
      }) as HTMLInputElement;
      if (isHuman) {
        nameInput.addEventListener('input', () => {
          humanName = nameInput.value.trim().slice(0, 12) || 'You';
          localStorage.setItem('parcel.name', humanName);
        });
      }

      rows.push(
        h(
          'div',
          { class: 'seat' },
          h('span', { class: 'swatch', style: `background:${seatColor(i)}` }, initials(nameInput.value || DEFAULT_NAMES[i] || '?').slice(0, 1)),
          nameInput,
          h('span', { class: 'toggle', 'aria-pressed': isHuman ? 'false' : 'true', style: 'display:grid;place-items:center' }, isHuman ? 'you' : 'BOT'),
        ),
      );
    }
    fill(seatsBox, ...rows);
  };

  const start = () => {
    const seats: SetupChoice['seats'] = [];
    for (let i = 0; i <= bots; i++) {
      const name = i === 0 ? humanName : DEFAULT_NAMES[i] ?? `Bot ${i}`;
      seats.push({ name, kind: i === 0 ? 'human' : 'bot', preset });
    }
    localStorage.setItem('parcel.bots', String(bots));
    localStorage.setItem('parcel.preset', preset);
    resolve({ seats, preset });
  };

  const countRow = h('div', { class: 'setup-row', style: 'justify-content:space-between' });
  const redrawCount = () => {
    fill(
      countRow,
      h('span', { class: 'muted' }, `${bots} bot${bots === 1 ? '' : 's'}`),
      h(
        'div',
        { style: 'display:flex;gap:var(--sp-2)' },
        ...[1, 2, 3, 5].map((n) => {
          const b = h('button', { class: 'toggle', type: 'button', 'aria-pressed': n === bots ? 'true' : 'false' }, String(n + 1));
          b.style.minWidth = '44px';
          b.style.minHeight = '36px';
          b.style.borderRadius = 'var(--r-sm)';
          b.style.border = '1px solid var(--line)';
          if (n === bots) b.style.borderColor = 'var(--accent)';
          b.addEventListener('click', () => {
            bots = n;
            redrawCount();
            renderSeats();
          });
          return b;
        }),
      ),
    );
  };

  const presetRow = h('div', { class: 'chips', style: 'display:flex;flex-wrap:wrap;gap:var(--sp-1)' });
  const redrawPresets = () => {
    fill(
      presetRow,
      ...PRESETS.map((p) => {
        const b = h(
          'button',
          { class: 'pick', type: 'button', 'aria-pressed': p.id === preset ? 'true' : 'false', title: p.blurb },
          p.label,
        );
        b.addEventListener('click', () => {
          preset = p.id;
          redrawPresets();
        });
        return b;
      }),
    );
  };

  const play = h('button', { class: 'btn primary', type: 'button' }, 'Play');
  play.addEventListener('click', start);

  const el = h(
    'div',
    { class: 'setup' },
    h(
      'div',
      { class: 'setup-card' },
      h('div', { class: 'brand' }, board.title.toUpperCase()),
      h(
        'p',
        { class: 'lede' },
        `${board.spaces.length} spaces, ${board.groups ? Object.keys(board.groups).length : 8} neighbourhoods, $${board.startCash.toLocaleString('en-US')} to start. Original board, simple interface, no account.`,
      ),
      seatsBox,
      countRow,
      h('div', { class: 'gname muted' }, h('span', {}, 'Bot style')),
      presetRow,
      play,
      h(
        'p',
        { class: 'setup-note' },
        'PARCEL is open source and runs entirely in this page. Nothing is sent anywhere, and no account is needed.',
      ),
    ),
  );

  redrawCount();
  redrawPresets();
  renderSeats();

  return { el, done };
}

function readStored(): { name: string; bots: number; preset: BotPreset } {
  const name = localStorage.getItem('parcel.name') ?? 'Ada';
  const bots = Number(localStorage.getItem('parcel.bots') ?? '3');
  const presetRaw = localStorage.getItem('parcel.preset') ?? 'balanced';
  const preset: BotPreset = (['cautious', 'balanced', 'aggressive', 'wildcard'] as const).includes(presetRaw as BotPreset)
    ? (presetRaw as BotPreset)
    : 'balanced';
  return { name, bots: Math.min(5, Math.max(1, Number.isFinite(bots) ? bots : 3)), preset };
}

export function seatsToConfig(choice: SetupChoice, tokens: string[]): SeatConfig[] {
  return choice.seats.map((s, i) => ({
    id: `p${i + 1}`,
    name: s.name,
    token: tokens[i] ?? tokens[0] ?? 'kite',
    kind: s.kind,
    preset: s.preset,
  }));
}
