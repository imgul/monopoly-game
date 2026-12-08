/**
 * The session: one live game, the seats, and the rules for who acts next.
 *
 * In v1 there is no server. A hotseat game and a bots game are the *same* session — the only difference
 * is whether a seat's `kind` is `human` or `bot` — so there is exactly one code path and the bot
 * behaviour is the behaviour you can test in `npm run sim`.
 *
 * The session is a small observable store: `subscribe(fn)` and every mutation publishes a new snapshot.
 * The view never mutates state; it calls `act()`.
 */

import {
  type Action,
  type Board,
  type GameState,
  type PlayerId,
  type ReduceResult,
  reduce,
} from '../../../engine/src/index.ts';
import { botAction, botTradeOffer, makeBot, type BotPreset, type BotSeat } from '../../../engine/src/bot.ts';

export type SeatKind = 'human' | 'bot';
export type { BotPreset };

export interface SeatConfig {
  id: PlayerId;
  name: string;
  token: string;
  kind: SeatKind;
  preset: BotPreset;
}

export interface SessionEvents {
  /** events from the last applied action, newest last; the view animates from these */
  last: ReduceResult | null;
}

export class Session {
  readonly board: Board;
  state: GameState;
  /** seats in turn order; a finished game keeps them for a rematch */
  seats: SeatConfig[];
  /** which human seat(s) this browser controls. v1 is one, and hotseat switches it as turns pass. */
  viewer: PlayerId | null;
  /** whether human seats share one screen (hotseat) — then the viewer follows the current seat */
  hotseat = false;
  presets: Map<PlayerId, BotSeat>;
  events: SessionEvents = { last: null };

  private listeners = new Set<() => void>();

  constructor(board: Board, state: GameState, seats: SeatConfig[], viewer: PlayerId | null) {
    this.board = board;
    this.state = state;
    this.seats = seats;
    this.viewer = viewer;
    this.presets = new Map();
    seats.forEach((seat, i) => {
      if (seat.kind === 'bot') {
        this.presets.set(seat.id, makeBot(seat.id, seat.preset, (state.seed + i * 7919) | 0));
      }
    });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private publish(): void {
    for (const fn of this.listeners) fn();
  }

  seatOf(id: PlayerId | null): SeatConfig | null {
    return id ? this.seats.find((s) => s.id === id) ?? null : null;
  }

  isBot(id: PlayerId | null): boolean {
    return this.seatOf(id)?.kind === 'bot';
  }

  /** The seat whose dock should be shown: the only human in a bots game, or the current seat in hotseat. */
  activeViewer(): PlayerId | null {
    if (this.hotseat) return this.state.currentId ?? this.viewer;
    return this.viewer;
  }

  /** Does this seat need a human decision right now? Auctions rotate through every active bidder. */
  needsHuman(): PlayerId | null {
    const s = this.state;
    if (s.phase === 'LOBBY' || s.phase === 'GAME_OVER') return null;

    if (s.phase === 'AUCTION' && s.auction) {
      // Bidding is turn-based, so the auction has exactly one seat on the clock (docs/04 §5).
      const toAct = s.auction.toAct;
      return toAct && !this.isBot(toAct) ? toAct : null;
    }

    if (s.phase === 'DEBT' && s.debt) {
      return this.isBot(s.debt.debtor) ? null : s.debt.debtor;
    }

    // Trade offers can be answered out of turn, so only prompt when the viewer is the addressee.
    const cur = s.currentId;
    if (!cur) return null;
    if (this.isBot(cur)) return null;
    return cur;
  }

  /** Apply an action for a seat. Returns the reducer result (with an error when refused). */
  act(id: PlayerId, action: Action): ReduceResult {
    const result = reduce(this.board, this.state, action, { id, system: false });
    if (!result.error) {
      this.state = result.state;
      this.events.last = result;
      this.publish();
    }
    return result;
  }

  /** A system transition (start, or anything the host drives). */
  actSystem(action: Action): ReduceResult {
    const result = reduce(this.board, this.state, action, { id: null, system: true });
    if (!result.error) {
      this.state = result.state;
      this.events.last = result;
      this.publish();
    }
    return result;
  }

  /** Ask one bot seat for its move, and return it without applying it. */
  botMove(id: PlayerId): Action | null {
    const bot = this.presets.get(id);
    if (!bot) return null;
    const decision = botAction(this.board, this.state, bot);
    if (!decision) return null;
    this.presets.set(id, decision.bot);
    return decision.action;
  }

  /**
   * A bot's trade offer, when it has one to make. Proposing is a separate step from acting because an
   * offer does not end the turn: the bot must still roll or end it afterwards (docs/08 §3).
   */
  botOffer(id: PlayerId): Action | null {
    if (!this.presets.has(id)) return null;
    const draft = botTradeOffer(this.board, this.state, this.presets.get(id) as BotSeat);
    return draft ? { t: 'PROPOSE_TRADE', draft } : null;
  }

  /** The bot's own seat needs replacing when its human reconnects — not modelled in v1, kept as a seam. */
  replaceSeat(id: PlayerId, kind: SeatKind, preset: BotPreset = 'balanced'): void {
    const seat = this.seatOf(id);
    if (!seat) return;
    seat.kind = kind;
    seat.preset = preset;
    if (kind === 'bot') {
      const index = this.seats.indexOf(seat);
      this.presets.set(id, makeBot(id, preset, (this.state.seed + index * 7919) | 0));
    } else {
      this.presets.delete(id);
    }
    this.publish();
  }
}
