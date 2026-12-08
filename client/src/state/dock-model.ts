/**
 * The dock model — the single most important piece of the client (docs/07 §4).
 *
 * The dock is *a pure function of the game state, the viewer's seat, and `legalActions()`*. It never
 * invents an action the engine would refuse, and it always explains why a primary action is unavailable.
 * Keeping this out of the DOM makes it unit-testable, which matters because every awkward state in the
 * game (your debt, someone else's auction, being eliminated) is a dock variant.
 */

import {
  type Action,
  type ActionType,
  type Board,
  type GameState,
  type PlayerId,
  type TileIndex,
  canDeclareBankruptcy,
  canMortgage,
  canSellHotel,
  canSellHouse,
  fmtMoney,
  legalActions,
  ownedTiles,
  ownsGroup,
} from '../../../engine/src/index.ts';

/** Money in copy is always `fmtMoney`, so `$1,440` never renders as `$1440` (docs/07 §10). */
const money = (n: number) => fmtMoney(n);

export type DockTone = 'neutral' | 'primary' | 'warning';

/** Sheets the dock can ask the app to open. Declared here so the model owns the vocabulary. */
export type DockSheet = 'portfolio' | 'log' | 'trade' | 'rules' | 'menu' | 'standings';

export interface DockAction {
  /** stable id so the UI can wire a listener without string-matching labels */
  id: string;
  label: string;
  action: Action;
  /** the one accent button; at most one per dock */
  primary?: boolean;
  /** destructive/rare: isolated from the primary with a rule and extra space */
  danger?: boolean;
  /** keyboard shortcut character, uppercased in the UI; always wired (see `shortcutFor`) */
  key?: string;
  /** when set, the shortcut opens this sheet instead of dispatching `action` */
  sheet?: DockSheet;
  disabled?: boolean;
}

export interface DockModel {
  kind:
    | 'lobby'
    | 'your-roll'
    | 'your-held'
    | 'your-purchase'
    | 'your-auction'
    | 'your-post-roll'
    | 'your-debt'
    | 'their-turn'
    | 'spectating-auction'
    | 'eliminated'
    | 'game-over';
  /** one line, ≤ 35 words: what is happening, in game terms (P2) */
  context: string;
  /** optional single supporting line (arithmetic, a reason) */
  detail?: string | undefined;
  /** primary + secondary actions; empty when the viewer cannot act */
  actions: DockAction[];
  tone: DockTone;
}

export interface DockInput {
  board: Board;
  state: GameState;
  /** the seat this browser is playing; null while spectating */
  you: PlayerId | null;
}

const has = (legal: ActionType[], t: ActionType) => legal.includes(t);

/** Name of a seat, falling back to the id so a bug never prints `undefined`. */
export function nameOf(state: GameState, id: PlayerId | null): string {
  if (!id) return 'Nobody';
  return state.players.find((p) => p.id === id)?.name ?? id;
}

function currentName(state: GameState): string {
  return nameOf(state, state.currentId);
}

export function dockModel({ board, state, you }: DockInput): DockModel {
  const me = you ? state.players.find((p) => p.id === you) ?? null : null;
  const legal = me && !me.bankrupt ? legalActions(state, board, me.id) : [];
  const isMyTurn = you !== null && state.currentId === you;

  // ---- the end of the game ---------------------------------------------------------------------
  if (state.phase === 'GAME_OVER') {
    const winner = state.winner;
    return {
      kind: 'game-over',
      context: winner === you ? 'You win' : `${nameOf(state, winner)} wins`,
      detail: standingsLine(state),
      actions: [{ id: 'rematch', label: 'Play again', action: { t: 'START_GAME' }, primary: true }],
      tone: 'neutral',
    };
  }

  // ---- the lobby -------------------------------------------------------------------------------
  if (state.phase === 'LOBBY') {
    const actions: DockAction[] = [];
    if (has(legal, 'START_GAME')) {
      actions.push({ id: 'start', label: 'Start the game', action: { t: 'START_GAME' }, primary: true });
    }
    return {
      kind: 'lobby',
      context:
        actions.length > 0
          ? 'Everyone ready? Starting hands out $1,500 each and rolls for order.'
          : 'Waiting for the host to start.',
      actions,
      tone: 'neutral',
    };
  }

  // ---- eliminated ------------------------------------------------------------------------------
  if (me?.bankrupt) {
    const alive = state.players.filter((p) => !p.bankrupt).map((p) => p.name);
    return {
      kind: 'eliminated',
      context: `You're out. ${alive.join(' and ')} ${alive.length === 1 ? 'is' : 'are'} still playing.`,
      detail: 'You can keep watching, and the log stays live.',
      actions: [],
      tone: 'neutral',
    };
  }

  // ---- an auction you can join -----------------------------------------------------------------
  if (state.phase === 'AUCTION' && state.auction) {
    const auction = state.auction;
    // Bidding is turn-based: you are "in it" only when the auction clock is on your seat.
    const inIt = you !== null && auction.toAct === you;
    const leader = auction.highBy;
    const top = auction.high;
    const minBid = Math.max(10, top + 1);
    const myCash = me?.cash ?? 0;

    if (!inIt) {
      return {
        kind: 'spectating-auction',
        context: leader
          ? `${nameOf(state, leader)} leads the auction at $${top}.`
          : 'The auction is open — no bids yet.',
        detail: auction.active.map((id) => nameOf(state, id)).join(', ') + ' can still bid.',
        actions: [],
        tone: 'neutral',
      };
    }

    const canBid = has(legal, 'BID') && minBid <= myCash;
    const actions: DockAction[] = [];
    if (canBid) {
      actions.push({
        id: 'bid',
        label: `Bid ${money(minBid)}`,
        action: { t: 'BID', amount: minBid },
        primary: true,
        key: 'a',
      });
    }
    if (has(legal, 'PASS_AUCTION')) {
      // When you cannot outbid, passing *is* your move, so it is the primary — not a greyed-out bid
      // button next to a ghost link. Otherwise Enter would do nothing at the one moment the game is
      // waiting on you (found by playing: an auction held at a bid above your cash had no primary).
      actions.push({
        id: 'pass',
        label: canBid ? 'Pass' : `Pass — you can't cover ${money(minBid)}`,
        action: { t: 'PASS_AUCTION' },
        primary: !canBid,
        key: 'p',
      });
    }
    return {
      kind: 'your-auction',
      context: leader
        ? `Auction · ${board.spaces[auction.tile]?.name ?? 'a parcel'} · highest ${money(top)} (${nameOf(state, leader)})`
        : `Auction · ${board.spaces[auction.tile]?.name ?? 'a parcel'} · you may open at $${minBid}`,
      detail: canBid
        ? `Your cash: ${money(myCash)}.`
        : `Your cash is ${money(myCash)} — ${money(minBid)} is the lowest bid, so you are out of this one.`,
      actions,
      tone: 'neutral',
    };
  }

  // ---- a debt you owe --------------------------------------------------------------------------
  if (state.phase === 'DEBT' && state.debt && you !== null && state.debt.debtor === you) {
    const debt = state.debt;
    const creditor = debt.creditor === 'bank' ? 'the bank' : nameOf(state, debt.creditor);
    const cash = me?.cash ?? 0;
    const cover = cash >= debt.amount;
    const actions: DockAction[] = [];

    if (cover && has(legal, 'PAY_DEBT')) {
      actions.push({ id: 'pay', label: `Pay ${money(debt.amount)}`, action: { t: 'PAY_DEBT' }, primary: true, key: 'r' });
    } else {
      // You cannot cover it yet. The dock's job now is the *fastest way to find the money*: selling a
      // building beats mortgaging, and selling a hotel is the quickest cash on a developed set. Showing
      // only "pay" and "declare" here is the trap that makes debt feel like a dead end (docs/07 §4.2).
      const sells: { tile: TileIndex; score: number; label: string }[] = [];
      for (const idx of ownedTiles(state, you as PlayerId)) {
        if (canSellHotel(board, state, you as PlayerId, idx).ok) {
          const space = board.spaces[idx];
          const gain = space && 'houseCost' in space ? space.houseCost * 2 : 0;
          sells.push({ tile: idx, score: gain + (space?.name.length ?? 0) / 1000, label: `Sell the hotel on ${space?.name ?? 'a parcel'} (+${money(gain)})` });
        }
      }
      for (const idx of ownedTiles(state, you as PlayerId)) {
        if (canSellHouse(board, state, you as PlayerId, idx).ok) {
          const space = board.spaces[idx];
          const gain = space && 'houseCost' in space ? Math.floor(space.houseCost / 2) : 0;
          sells.push({ tile: idx, score: gain, label: `Sell a house on ${space?.name ?? 'a parcel'} (+${money(gain)})` });
        }
      }
      sells.sort((a, b) => b.score - a.score);
      for (const sell of sells.slice(0, 2)) {
        const isHotel = sell.label.startsWith('Sell the hotel');
        actions.push({
          id: `sell-${sell.tile}`,
          label: sell.label,
          action: isHotel ? { t: 'SELL_HOTEL', tile: sell.tile } : { t: 'SELL_HOUSE', tile: sell.tile },
          primary: actions.length === 0,
        });
      }

      if (actions.length === 0) {
        // Nothing built to sell: mortgage the least useful deed, cheapest first so a set survives.
        const mortgageable = ownedTiles(state, you as PlayerId).filter((i) => canMortgage(board, state, you as PlayerId, i).ok);
        const breaksSet = (i: number) => {
          const space = board.spaces[i];
          return space && 'group' in space && space.group ? ownsGroup(board, state, you as PlayerId, i) : false;
        };
        const ordered = [...mortgageable].sort((a, b) => Number(breaksSet(a)) - Number(breaksSet(b)));
        for (const idx of ordered.slice(0, 2)) {
          const space = board.spaces[idx];
          const value = space && 'mortgage' in space ? space.mortgage : 0;
          actions.push({
            id: `mortgage-${idx}`,
            label: `Mortgage ${space?.name ?? 'a deed'} (+${money(value)})`,
            action: { t: 'MORTGAGE', tile: idx },
            primary: actions.length === 0,
          });
        }
      }

      // With nothing sold and nothing mortgaged the seat is genuinely stuck, and the only real move is
      // below: declare. A disabled control must never carry a real action (the keyboard shortcut used to
      // fire it), so nothing is added here — the bankruptcy button is promoted instead.
    }

    const mayDeclare = has(legal, 'DECLARE_BANKRUPTCY') && canDeclareBankruptcy({ board, s: state, ev: [] }).ok;
    if (mayDeclare) {
      actions.push({
        id: 'bankrupt',
        label: 'Declare bankruptcy',
        action: { t: 'DECLARE_BANKRUPTCY' },
        danger: true,
        // Every dock needs exactly one primary: it is what Enter does, and what the screen is asking
        // you to do. When raising cash is impossible, the honest primary *is* the surrender — shown as
        // a danger button, with the context line saying why there is nothing else.
        primary: !actions.some((a) => a.primary),
      });
    }

    const stuck = !actions.some((a) => !a.danger);
    return {
      kind: 'your-debt',
      context: `You owe ${creditor} ${money(debt.amount)}.`,
      detail: stuck
        ? `Cash ${money(cash)} · nothing left to sell or mortgage. Declaring is the only way out.`
        : cover
          ? `Cash ${money(cash)} · paying leaves you ${money(cash - debt.amount)}.`
          : `Cash ${money(cash)} · you need ${money(debt.amount - cash)} more — sell or mortgage below.`,
      actions,
      tone: 'warning',
    };
  }

  // ---- your purchase decision ------------------------------------------------------------------
  // Only *your* purchase decision belongs in your dock. During a bot's purchase the human's legal
  // actions are empty, and rendering this branch anyway offered them a "Concede" primary — the test
  // that plays a whole game by clicking promptly conceded on the bot's behalf.
  if (state.phase === 'PURCHASE' && state.pendingPurchase && you !== null && state.pendingPurchase.by === you) {
    const tile = state.pendingPurchase.tile;
    const space = board.spaces[tile];
    const price = space && 'price' in space ? space.price : 0;
    const canBuy = has(legal, 'BUY');
    const actions: DockAction[] = [];
    if (canBuy) {
      actions.push({
        id: 'buy',
        label: `Buy for ${money(price)}`,
        action: { t: 'BUY' },
        primary: true,
        key: 'b',
      });
    }
    if (has(legal, 'DECLINE')) {
      actions.push({
        id: 'auction',
        label: canBuy ? 'Auction it' : 'Send it to auction',
        action: { t: 'DECLINE' },
        primary: !canBuy,
        key: 'a',
      });
    } else if (!canBuy) {
      // The engine refuses both BUY (no cash) and DECLINE here, so the only legal action is CONCEDE —
      // you are broke. Offering nothing would strand the turn; the honest move is the surrender.
      actions.push({
        id: 'concede',
        label: 'Concede — you are broke',
        action: { t: 'CONCEDE' },
        primary: true,
        danger: true,
      });
    }
    return {
      kind: 'your-purchase',
      context: canBuy
        ? `You landed on ${space?.name ?? 'a parcel'} — ${money(price)} to buy it.`
        : `You can't cover ${money(price)} for ${space?.name ?? 'this parcel'}.`,
      detail: canBuy ? `You have ${money(me?.cash ?? 0)} → ${money((me?.cash ?? 0) - price)} if you buy.` : 'Decline and it goes to auction.',
      actions,
      tone: 'neutral',
    };
  }

  // ---- your roll (including Holding) -----------------------------------------------------------
  if (isMyTurn && state.phase === 'HELD') {
    const attempts = (me?.heldTurns ?? 0) + 1;
    const actions: DockAction[] = [];
    if (has(legal, 'ROLL_FOR_DOUBLES')) {
      actions.push({
        id: 'roll-doubles',
        label: 'Roll for doubles',
        action: { t: 'ROLL_FOR_DOUBLES' },
        primary: true,
        key: 'r',
      });
    }
    if (has(legal, 'PAY_FINE')) {
      actions.push({ id: 'pay-fine', label: 'Pay $50 to get out', action: { t: 'PAY_FINE' }, key: 'f' });
    }
    if (has(legal, 'USE_JAIL_CARD')) {
      actions.push({ id: 'use-card', label: 'Use a card', action: { t: 'USE_JAIL_CARD' }, key: 'c' });
    }
    return {
      kind: 'your-held',
      context: `In Holding · attempt ${Math.min(3, attempts)} of 3.`,
      detail: 'Roll a double to get out (you do not get another roll), or pay $50.',
      actions,
      tone: 'neutral',
    };
  }

  if (isMyTurn && state.phase === 'ROLL') {
    const actions: DockAction[] = [];
    if (has(legal, 'ROLL')) {
      actions.push({ id: 'roll', label: 'Roll the dice', action: { t: 'ROLL' }, primary: true, key: 'r' });
    }
    return {
      kind: 'your-roll',
      context: `Your turn · round ${state.round}.`,
      detail: state.doubles > 0 ? 'You rolled doubles, so roll again.' : undefined,
      actions,
      tone: 'neutral',
    };
  }

  // ---- your post-roll --------------------------------------------------------------------------
  if (isMyTurn && (state.phase === 'POST_ROLL' || state.phase === 'END_TURN' || state.phase === 'ROLL')) {
    const actions: DockAction[] = [];
    if (has(legal, 'END_TURN')) {
      actions.push({ id: 'end', label: 'End turn', action: { t: 'END_TURN' }, primary: true, key: 'r' });
    }
    if (has(legal, 'PROPOSE_TRADE')) {
      actions.push({
        id: 'trade',
        label: 'Trade',
        action: { t: 'PROPOSE_TRADE', draft: emptyDraft(you as PlayerId, state) },
        key: 't',
        sheet: 'trade',
      });
    }
    return {
      kind: 'your-post-roll',
      context: 'Your move.',
      detail: 'Build, mortgage, trade or end your turn.',
      actions,
      tone: 'neutral',
    };
  }

  // ---- someone else's turn ---------------------------------------------------------------------
  if (!isMyTurn) {
    const cur = state.currentId ? state.players.find((p) => p.id === state.currentId) : null;
    return {
      kind: 'their-turn',
      context: cur ? `${cur.name} is thinking.` : 'Waiting for the table.',
      detail: cur ? `${money(cur.cash)} · ${ownedCount(state, cur.id)} parcels` : undefined,
      actions: [],
      tone: 'neutral',
    };
  }

  // ---- anything else: never leave the dock empty without saying why -----------------------------
  return {
    kind: 'their-turn',
    context: `${currentName(state)} is deciding.`,
    actions: [],
    tone: 'neutral',
  };
}

/** A draft that the trade sheet starts from: you propose, the counterparty is the first rival. */
export function emptyDraft(from: PlayerId, state: GameState): {
  from: PlayerId;
  to: PlayerId;
  giveTiles: number[];
  getTiles: number[];
  giveCash: number;
  getCash: number;
  giveJailCards: number;
  getJailCards: number;
} {
  const rival = state.players.find((p) => p.id !== from && !p.bankrupt);
  return {
    from,
    to: rival?.id ?? from,
    giveTiles: [],
    getTiles: [],
    giveCash: 0,
    getCash: 0,
    giveJailCards: 0,
    getJailCards: 0,
  };
}

export function ownedCount(state: GameState, id: PlayerId): number {
  return state.tiles.filter((t) => t.owner === id).length;
}

function standingsLine(state: GameState): string {
  if (!state.standings || state.standings.length === 0) return '';
  return state.standings
    .slice(0, 3)
    .map((s) => `${nameOf(state, s.id)} ${money(s.netWorth)}`)
    .join(' · ');
}

/**
 * The action a single keystroke should trigger, or nothing.
 *
 * The keyboard and the buttons are driven by the *same* model on purpose: a key badge painted on a
 * button is a promise, and the keyboard must keep it (docs/07 §4.6). Disabled actions are excluded, so
 * a shortcut can never do what a click cannot.
 *
 * The dock wins over the app-level sheet keys, because the badge is on screen and the sheet key is
 * not. No dock action may claim `l`, `?`, `Escape` or `Enter` — those belong to the app — which is why
 * the fine is `F` and not `P` (portfolio).
 */
export const RESERVED_KEYS = ['l', '?', 'escape', 'enter'] as const;

export function shortcutFor(model: DockModel, key: string): DockAction | null {
  const k = key.toLowerCase();
  if ((RESERVED_KEYS as readonly string[]).includes(k)) return null;
  return model.actions.find((a) => !a.disabled && a.key?.toLowerCase() === k) ?? null;
}
