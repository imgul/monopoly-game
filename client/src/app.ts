/**
 * The app: one screen, one game, re-rendered from state.
 *
 * Rendering is a plain function of `session.state` — no component tree, no reconciliation. That is
 * possible because the whole game is one object and the DOM is small, and it is the reason the
 * interface can stay this simple: there is exactly one place that decides what is on screen.
 *
 * Bots are driven from here, in sequence, with a short "thinking" delay so a human can follow what is
 * happening. Every bot move goes through the same `session.act()` a human uses.
 */

import {
  type Board,
  type GameEvent,
  type GameState,
  type PlayerId,
  type ReduceResult,
  type TileIndex,
  createGame,
  fmtMoney,
  legalActions,
  reduce,
} from '../../engine/src/index.ts';
import { Session, type SeatConfig } from './state/session.ts';
import { dockModel, nameOf, shortcutFor } from './state/dock-model.ts';
import { cameraTarget } from './state/focus.ts';
import { createBoardView } from './ui/board-view.ts';
import { createCamera, type BoardCamera } from './ui/camera.ts';
import { createDiceView, settleTime } from './ui/dice.ts';
import { coins, confetti, flash, floatText, haptic, shake } from './ui/effects.ts';
import { play, playDice, soundEnabled, unlockAudio } from './ui/sound.ts';
import { createDockView } from './ui/dock-view.ts';
import { cashChip, fill, h, initials, money, qs, seatColor } from './ui/dom.ts';
import {
  closeSheet,
  deedSheet,
  isSheetOpen,
  logSheet,
  menuSheet,
  playerSheet,
  portfolioSheet,
  rulesSheet,
  standingsSheet,
  tradeSheet,
  type SheetContext,
} from './ui/sheets.ts';

export function runGame(board: Board, seats: SeatConfig[]): void {
  const start = createGame({
    board,
    seed: randomSeed(),
    players: seats.map((s) => ({ id: s.id, name: s.name, token: s.token })),
    autoStart: true,
  });

  // Mark bot seats so the engine's own guard treats them as automated (docs/04 §10).
  const state = start.state;
  for (const p of state.players) {
    const seat = seats.find((s) => s.id === p.id);
    if (seat) p.isBot = seat.kind === 'bot';
  }

  const session = new Session(board, state, seats, seats[0]?.id ?? null);
  const app = new App(board, session);
  app.mount();
}

// ---------------------------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------------------------

class App {
  private board: Board;
  private session: Session;

  private root: HTMLElement;
  private boardView: ReturnType<typeof createBoardView>;
  private camera: BoardCamera | null = null;
  private dice: ReturnType<typeof createDiceView> | null = null;
  private dockView: ReturnType<typeof createDockView>;
  private statusEl!: HTMLElement;
  private playersEl!: HTMLElement;
  private toastsEl!: HTMLElement;

  private selected: TileIndex | null = null;
  private botTimer: number | null = null;
  private busy = false;
  /** what the camera should be holding: a tile just landed on, else where the actor stands */
  private focusTile: TileIndex | null = null;
  /** resolves when the current move's theatre is over, so bots never act over an animation */
  private theatre: Promise<void> = Promise.resolve();
  /** the walk for the move in flight, so the dice' early settle cannot start two */
  private walked: Promise<void> | null = null;

  constructor(board: Board, session: Session) {
    this.board = board;
    this.session = session;
    this.root = document.getElementById('app') as HTMLElement;
    this.boardView = createBoardView(board);
    this.dockView = createDockView();
  }

  mount(): void {
    qs('#app').className = '';
    document.getElementById('app')?.replaceChildren();

    this.statusEl = h('div', { class: 'status', 'aria-live': 'polite' });
    this.toastsEl = h('div', { class: 'toasts', 'aria-live': 'polite' });
    this.playersEl = h('nav', { class: 'players', 'aria-label': 'Players' });

    const topbar = h(
      'header',
      { class: 'topbar' },
      h('button', { class: 'wordmark', type: 'button', 'aria-label': 'Open the menu' }, 'PARCEL'),
      this.statusEl,
      h(
        'div',
        { class: 'topbar-right' },
        h('button', { class: 'icon-btn', type: 'button', 'data-open': 'log' }, 'Log'),
        h('button', { class: 'icon-btn', type: 'button', 'data-open': 'menu' }, 'Menu'),
      ),
    );
    topbar.querySelector('.wordmark')?.addEventListener('click', () => this.openSheet('menu'));
    topbar.querySelector('[data-open="log"]')?.addEventListener('click', () => this.openSheet('log'));
    topbar.querySelector('[data-open="menu"]')?.addEventListener('click', () => this.openSheet('menu'));

    // The board lives inside a viewport that the camera can lean into; on a desktop the camera
    // never moves (docs/07 §12.2). The dice sit in the middle of the board, where the eye already is.
    this.dice = createDiceView();
    const centre = this.boardView.el.querySelector('.centre');
    if (centre) centre.prepend(this.dice.el);

    const scroller = h('div', { class: 'board-scroll' }, this.boardView.el);
    const boardWrap = h('div', { class: 'boardwrap' }, scroller);
    this.camera = createCamera(scroller, this.boardView.el);

    const app = h('div', { class: 'app' }, topbar, boardWrap, this.dockView.el, this.playersEl);
    fill(this.root, app, this.toastsEl);

    this.boardView.onSelect((idx) => {
      this.selected = this.selected === idx ? null : idx;
      if (this.selected !== null) this.openSheet('deed', idx);
      this.render();
    });

    // Keyboard: R is the one action, T trades, L opens the log, Esc closes.
    window.addEventListener('keydown', (e) => {
      if (isSheetOpen()) {
        if (e.key === 'Escape') {
          closeSheet();
          this.render();
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const key = e.key.toLowerCase();
      if (key === 'enter') {
        this.primary();
        return;
      }

      // Everything else comes from the dock model, so a key badge on a button is always real. The
      // app-level sheet keys (`l`, `?`) and the portfolio (`p`) are reserved and checked after it.
      const model = dockModel({ board: this.board, state: this.session.state, you: this.session.activeViewer() });
      const hit = shortcutFor(model, key);
      if (hit) {
        e.preventDefault();
        if (hit.sheet) this.openSheet(hit.sheet);
        else this.doAction(hit.action);
        return;
      }

      if (key === 'p') this.openSheet('portfolio');
      else if (key === 'l') this.openSheet('log');
      else if (key === '?') this.openSheet('rules');
    });

    // Browsers will not make a sound until the page has been touched. One listener, once.
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: false });
    window.addEventListener('keydown', unlock, { once: false });

    this.session.subscribe(() => this.render());
    this.render();
    this.dice?.show(this.session.state.roll);
    requestAnimationFrame(() => this.camera?.refresh());
    this.scheduleBots();
  }

  // ---- rendering ---------------------------------------------------------------------------

  private render(): void {
    const state = this.session.state;
    const you = this.session.activeViewer();
    this.boardView.update(state, this.selected);
    this.renderStatus(state, you);
    this.renderPlayers(state, you);

    const model = dockModel({ board: this.board, state, you });
    this.dockView.render(model, {
      onAction: (action) => this.doAction(action),
      onOpenSheet: (sheet) => this.openSheet(sheet),
    });

    this.camera?.refresh();

    // A game that has ended shows its standings once, then leaves the dock in charge.
    if (state.phase === 'GAME_OVER' && !this.shownStandings) {
      this.shownStandings = true;
      this.openSheet('standings');
    }
  }

  private shownStandings = false;

  private renderStatus(state: GameState, you: PlayerId | null): void {
    const parts: string[] = [];
    if (state.phase === 'LOBBY') parts.push('Setting up');
    else if (state.phase === 'GAME_OVER') parts.push(`${nameOf(state, state.winner)} wins`);
    else if (state.phase === 'AUCTION') parts.push('Auction');
    else if (state.phase === 'DEBT') parts.push('Debt to settle');
    else if (state.currentId === you) parts.push('Your turn');
    else parts.push(`${nameOf(state, state.currentId)}'s turn`);

    const me = you ? state.players.find((p) => p.id === you) : null;
    if (me) parts.push(`· ${fmtMoney(me.cash)}`);
    const sets = me ? countSets(this.board, state, me.id) : 0;
    if (sets > 0) parts.push(`· ${sets} ${sets === 1 ? 'set' : 'sets'}`);
    this.statusEl.textContent = parts.join(' ');
  }

  private renderPlayers(state: GameState, you: PlayerId | null): void {
    const chips = state.players.map((p, i) => {
      const chip = h(
        'button',
        {
          class: `chip${state.currentId === p.id ? ' turn' : ''}${p.bankrupt ? ' out' : ''}${p.id === you ? ' you' : ''}`,
          type: 'button',
          'data-seat': p.id,
          'aria-label': `${p.name}${p.id === you ? ', you' : ''}${p.bankrupt ? ', out of the game' : ''}: ${fmtMoney(p.cash)}`,
        },
        h('span', { class: 'swatch', style: `background:${seatColor(i)}` }, initials(p.name).slice(0, 1)),
        h(
          'span',
          { class: 'who' },
          h('b', {}, p.name),
          h('span', {}, `${money(p.cash)}${p.held ? ' · held' : ''}${p.bankrupt ? ' · out' : ''}`),
        ),
        p.isBot ? h('span', { class: 'botbadge' }, 'BOT') : null,
      );
      chip.addEventListener('click', () => {
        if (p.id === you) this.openSheet('portfolio');
        else this.openSheet('player', p.id);
      });
      return chip;
    });
    fill(this.playersEl, ...chips);
  }

  // ---- actions -----------------------------------------------------------------------------

  private primary(): void {
    const state = this.session.state;
    const you = this.session.activeViewer();
    // A bot's turn is not yours to advance with a keystroke, and the keyboard must not be able to act
    // for a seat that does not have the clock.
    if (!you || this.session.isBot(you) || (state.currentId !== you && state.phase !== 'DEBT' && state.phase !== 'AUCTION')) return;
    const model = dockModel({ board: this.board, state, you });
    const primary = model.actions.find((a) => a.primary && !a.disabled);
    if (primary) this.doAction(primary.action);
  }

  private doAction(action: Parameters<Session['act']>[1]): void {
    const you = this.session.activeViewer();
    if (!you) return;
    if (this.session.isBot(you)) return;

    this.perform(() => this.session.act(you, action));
  }

  /**
   * Run one action and stage its consequences. Everything that moves — dice, tokens, camera, cash
   * chips — is driven from *here*, so a human move and a bot move cannot look different.
   */
  private perform(run: () => ReduceResult): void {
    const before = this.session.state;
    const result = run();
    if (result.error) {
      this.toast(result.error.message, 'warn');
      return;
    }
    this.afterMove(before, result.state, result.events);
  }

  /** Play out a move's theatre, then hand the table back to whoever is next. */
  private afterMove(before: GameState, after: GameState, events: GameEvent[]): void {
    const rolled = events.find((e) => e.type === 'ROLL');
    // A fresh roll means the previous landing is no longer news.
    if (rolled) {
      this.focusTile = null;
      this.walked = null;
    }
    const moved = events.find((e) => e.type === 'MOVE');
    const landed = events.find((e) => e.type === 'LAND');

    const dice = after.roll;
    const actor = moved?.player ?? landed?.player ?? rolled?.player ?? null;
    const path = moved?.path ?? [];
    const total = dice ? dice[0] + dice[1] : 0;

    // A roll is the one moment that gets the full treatment: dice thrown, sound of two dice on
    // cardboard, the token walking, the camera following it. Everything else is a state change with
    // one cue, because the game is for people who found the commercial ones too busy.
    if (rolled && dice) {
      const timing = settleTime(total);
      const walkMs = timing.walk;
      this.theatre = (this.dice?.roll(dice, {
        // The token starts moving before the dice have stopped on a big roll, and waits on a small
        // one: the Monopoly Go timing inversion, so every turn lasts about the same.
        onSettle: () => {
          playDice(timing.settle);
          if (total >= 9) this.startWalk(actor, path, moved, after, walkMs, landed);
        },
      }) ?? Promise.resolve()).then(() => {
        if (total < 9) return this.startWalk(actor, path, moved, after, walkMs, landed);
        return undefined;
      }).then(() => {
        this.afterMoveChrome(before, after, events);
      });
    } else {
      this.theatre = Promise.resolve();
      this.afterMoveChrome(before, after, events);
    }

    this.cueAll(events, actor);
    this.scheduleBots();
  }

  /**
   * Walk the token and land it. Called either from the dice' settle callback (it has not finished
   * animating yet) or after it — hence the guard, so a token is only walked once per move.
   */
  private startWalk(
    actor: PlayerId | null,
    path: TileIndex[],
    moved: GameEvent | undefined,
    after: GameState,
    walkMs: number,
    landed: GameEvent | undefined,
  ): Promise<void> {
    if (this.walked) return this.walked;
    if (!actor || path.length === 0) {
      this.walked = Promise.resolve();
      return this.walked;
    }
    this.camera?.look(path[0] ?? null);
    this.walked = this.boardView
      .walk(actor, path, moved?.tile ?? after.players.find((p) => p.id === actor)?.pos ?? 0, walkMs)
      .then(() => {
        if (landed?.tile !== undefined) {
          this.boardView.land(landed.tile);
          this.focusTile = landed.tile;
          this.camera?.look(landed.tile);
          play('land');
        }
      });
    return this.walked;
  }

  /** One cue per event, in the order the engine emitted them. Sound only: never information. */
  private cueAll(events: GameEvent[], actor: PlayerId | null): void {
    if (!soundEnabled()) return;
    for (const e of events) {
      switch (e.type) {
        case 'ROLL':
          break; // the dice own this one
        case 'LAND':
          break; // fired when the token arrives
        case 'SALARY':
          play('cash');
          break;
        case 'PURCHASE':
          play('buy');
          this.burst(actor, 'pos');
          break;
        case 'RENT':
          play('pay');
          if (actor) this.nudge(actor);
          break;
        case 'TAX':
          play('pay');
          break;
        case 'CARD_DRAWN':
          play('card');
          break;
        case 'BUILD':
          play('build');
          break;
        case 'SELL':
        case 'MORTGAGE':
          play('pay');
          break;
        case 'BID':
          play('auction');
          break;
        case 'PASS_AUCTION':
        case 'DECLINED':
          play('pass');
          break;
        case 'AUCTION_WON':
          play('buy');
          break;
        case 'JAILED':
          play('error');
          break;
        case 'DEBT_OPENED':
          play('pay');
          break;
        case 'TRADE_ACCEPTED':
          play('buy');
          break;
        default:
          break;
      }
    }
  }

  /** A small confetti burst over a seat, for a purchase or a completed trade. */
  private burst(id: PlayerId | null, tone: 'pos' | 'neg'): void {
    if (!id) return;
    const chip = this.playersEl.querySelector<HTMLElement>(`[data-seat="${id}"]`);
    if (!chip) return;
    const r = chip.getBoundingClientRect();
    confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, { count: 14, spread: 1.6 });
    floatText(this.boardView.el, chip, tone === 'pos' ? '+$' : '−$', tone);
  }

  /** Paying rent shakes the board a little. Enough to notice, not enough to be a tantrum. */
  private nudge(id: PlayerId): void {
    if (id !== this.session.activeViewer()) return;
    shake(this.boardView.el, 'soft');
  }

  /** The parts that are not theatrical: the dice face, cash chips, the status line, the camera. */
  private afterMoveChrome(before: GameState, after: GameState, events: GameEvent[]): void {
    if (after.roll && after.roll !== before.roll) this.dice?.show(after.roll);

    const bigRoll = after.roll ? after.roll[0] + after.roll[1] >= 10 : false;
    if (bigRoll && this.dice) flash(this.dice.el);

    for (const p of after.players) {
      const prev = before.players.find((x) => x.id === p.id);
      if (!prev || prev.cash === p.cash) continue;
      const delta = p.cash - prev.cash;
      const tileEl = this.boardView.el.querySelector<HTMLElement>(`.tile[data-idx="${p.pos}"]`);
      if (tileEl) {
        cashChip(tileEl, delta);
        // Money moving is the one thing worth showing twice: a chip on the tile for the amount, and
        // coins flying to (or away from) the seat that gained or lost it.
        const chip = this.playersEl.querySelector<HTMLElement>(`[data-seat="${p.id}"]`);
        if (chip && Math.abs(delta) >= 20) {
          if (delta > 0) coins(tileEl, chip, { gain: true, count: Math.min(12, 4 + Math.round(Math.abs(delta) / 80)) });
          else coins(chip, tileEl, { count: Math.min(10, 3 + Math.round(Math.abs(delta) / 120)) });
        }
      }
    }

    const line = events.map((e) => e.text).filter(Boolean).at(-1);
    if (line) this.statusEl.textContent = line;

    // Haptic punctuation on the two moments the player cares about most.
    if (events.some((e) => e.type === 'RENT' || e.type === 'TAX')) haptic(22);
    if (after.phase === 'GAME_OVER' && before.phase !== 'GAME_OVER') {
      play('win');
      confetti({ x: window.innerWidth / 2, y: window.innerHeight * 0.38 }, { count: 40, spread: 2.6 });
      haptic([16, 60, 16, 60, 30]);
    }

    this.updateCamera(after);
  }

  /**
   * Where the camera stands: a tile that was just landed on, otherwise the seat on the clock, so
   * watching a bot means watching its piece move rather than a static map.
   */
  private updateCamera(state: GameState): void {
    if (!this.camera) return;
    const current = state.currentId ? state.players.find((p) => p.id === state.currentId) : null;
    const viewer = this.session.activeViewer();
    const mine = viewer ? state.players.find((p) => p.id === viewer) : null;

    const target = cameraTarget({
      landedTile: this.focusTile,
      actorPos: state.phase === 'ROLL' || state.phase === 'POST_ROLL' ? current?.pos ?? null : null,
      viewerPos: mine?.pos ?? null,
    });
    this.camera.look(target);
  }

  // ---- bots --------------------------------------------------------------------------------

  private scheduleBots(): void {
    if (this.botTimer !== null) return;
    const next = this.nextBotMover();
    if (!next) return;

    const delay = 420 + Math.random() * 520;
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      // Never step on an unfinished roll: the table waits for the dice like a person would.
      void this.theatre.then(() => this.stepBot());
    }, delay);
  }

  private nextBotMover(): PlayerId | null {
    const state = this.session.state;
    if (state.phase === 'GAME_OVER' || state.phase === 'LOBBY') return null;

    if (state.phase === 'AUCTION' && state.auction) {
      const toAct = state.auction.toAct;
      return toAct && this.session.isBot(toAct) ? toAct : null;
    }
    if (state.phase === 'DEBT' && state.debt) {
      return this.session.isBot(state.debt.debtor) ? state.debt.debtor : null;
    }
    const cur = state.currentId;
    if (!cur) return null;
    if (!this.session.isBot(cur)) return null;
    // A bot whose human is watching another seat still plays; kick off immediately when idle.
    return cur;
  }

  private stepBot(): void {
    if (this.busy) return;
    const id = this.nextBotMover();
    if (!id) return;

    this.busy = true;
    try {
      // Bots trade, and trading is what makes the game move: without it nobody completes a set, rents stay
      // tiny and a game never ends (measured — see docs/08 §6.1).
      const state = this.session.state;
      if (state.phase === 'POST_ROLL' && state.currentId === id && state.trades.length === 0) {
        const offer = this.session.botOffer(id);
        if (offer) this.session.act(id, offer);
      }

      const action = this.session.botMove(id);
      if (!action) {
        this.busy = false;
        return;
      }
      const before = this.session.state;
      const result = this.session.act(id, action);
      if (result.error) {
        // A bot must never wedge the table: fall back to the gentlest legal action.
        this.busy = false;
        this.recoverBot(id);
        return;
      }
      this.afterMove(before, result.state, result.events);
    } finally {
      this.busy = false;
    }
    this.scheduleBots();
  }

  /** If a bot's chosen action is refused, take any legal action so the game can continue. */
  private recoverBot(id: PlayerId): void {
    const legal = legalActions(this.session.state, this.board, id);
    const prefs: Parameters<Session['act']>[1][] = [
      { t: 'END_TURN' },
      { t: 'PASS_AUCTION' },
      { t: 'PAY_DEBT' },
      { t: 'DECLARE_BANKRUPTCY' },
      { t: 'CONCEDE' },
    ];
    for (const action of prefs) {
      if (!legal.includes(action.t)) continue;
      const res = this.session.act(id, action);
      if (!res.error) {
        this.scheduleBots();
        return;
      }
    }
    // Nothing worked: use the system reducer so the next seat can move.
    const res = reduce(this.board, this.session.state, { t: 'END_TURN' }, { id, system: true });
    if (!res.error) {
      this.session.state = res.state;
      this.render();
    }
  }

  // ---- sheets ------------------------------------------------------------------------------

  private openSheet(kind: 'deed', arg: TileIndex): void;
  private openSheet(kind: 'player', arg: PlayerId): void;
  private openSheet(kind: 'portfolio' | 'log' | 'trade' | 'rules' | 'menu' | 'standings'): void;
  private openSheet(kind: string, arg?: unknown): void {
    const ctx: SheetContext = {
      board: this.board,
      state: this.session.state,
      you: this.session.activeViewer(),
      onAction: (action) => {
        this.doAction(action);
        this.render();
      },
      onClose: () => {
        closeSheet();
        this.selected = null;
        this.render();
      },
      onOpen: (k, a) => {
        closeSheet();
        if (k === 'portfolio' || k === 'log' || k === 'trade' || k === 'rules' || k === 'menu' || k === 'standings') this.openSheet(k);
        else if (k === 'deed' && typeof a === 'number') this.openSheet('deed', a);
        else if (k === 'player' && typeof a === 'string') this.openSheet('player', a);
      },
    };

    switch (kind) {
      case 'deed':
        deedSheet(arg as TileIndex, ctx);
        break;
      case 'player':
        playerSheet(arg as PlayerId, ctx);
        break;
      case 'portfolio':
        portfolioSheet(ctx);
        break;
      case 'log':
        logSheet(ctx);
        break;
      case 'trade':
        tradeSheet(ctx);
        break;
      case 'rules':
        rulesSheet(ctx);
        break;
      case 'menu':
        menuSheet(ctx);
        break;
      case 'standings':
        standingsSheet(ctx);
        break;
    }
  }

  private toast(message: string, tone: 'plain' | 'warn' = 'plain'): void {
    const el = h('div', { class: `toast${tone === 'warn' ? ' warn' : ''}` }, message);
    this.toastsEl.append(el);
    window.setTimeout(() => el.remove(), 4200);
  }
}

/** How many complete neighbourhoods a seat holds, for the one-line status bar. */
function countSets(board: Board, state: GameState, id: PlayerId): number {
  let n = 0;
  for (const group of Object.keys(board.groups)) {
    const tiles = board.spaces.filter((s) => 'group' in s && s.group === group).map((s) => s.idx);
    if (tiles.length > 0 && tiles.every((i) => state.tiles[i]?.owner === id)) n++;
  }
  return n;
}

function randomSeed(): number {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && 'getRandomValues' in cryptoObj) {
    return cryptoObj.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
  }
  return Math.floor(Math.random() * 1_000_000);
}
