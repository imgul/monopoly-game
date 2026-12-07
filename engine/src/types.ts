/**
 * PARCEL engine — shared types.
 *
 * Everything here is plain JSON-serialisable data. The engine never holds a class instance, a
 * closure, a timer or a reference to the network (docs/05 §2).
 */

export const BOARD_SIZE = 40;
export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;

/** Board-house inventory, per the rulebook (docs/04 §1). */
export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;

/** Indices of the four corners, by role (docs/03 §2). */
export const CORNER = { START: 0, HOLDING: 10, PARK: 20, SUMMONS: 30 } as const;

export const GO_FINE = 50;
export const UNMORTGAGE_INTEREST = 0.1;

// ---------------------------------------------------------------------------------------------
// Board (data). Validated by loadBoard(); never trusted before that.
// ---------------------------------------------------------------------------------------------

export type GroupId = string;
export type DeckId = 'fortune' | 'civic';

export interface Group {
  name: string;
  tag: string;
  hex: string;
  on: 'light' | 'dark';
}

export interface DeckCard {
  id: string;
  text: string;
  effect:
    | { kind: 'moveTo'; tile: number; collectSalary?: boolean }
    | { kind: 'moveToNearest'; type: 'transit' | 'utility'; rentMultiplier: number }
    | { kind: 'move'; delta: number }
    | { kind: 'cash'; amount: number }
    | { kind: 'jailCard' }
    | { kind: 'jail' }
    | { kind: 'repairs'; perHouse: number; perHotel: number }
    | { kind: 'eachPlayer'; amount: number };
}

interface SpaceBase {
  idx: number;
  name: string;
}

export interface PropertySpace extends SpaceBase {
  type: 'property';
  group: GroupId;
  price: number;
  /** rent[0] = base, rent[1..4] = 1..4 houses */
  rent: [number, number, number, number, number];
  hotelRent: number;
  houseCost: number;
  mortgage: number;
}

export interface TransitSpace extends SpaceBase {
  type: 'transit';
  price: number;
  /** rent by number of lines held, 1..4 */
  rent: [number, number, number, number];
  mortgage: number;
}

export interface UtilitySpace extends SpaceBase {
  type: 'utility';
  price: number;
  /** [one owned, both owned] multiples of the dice roll */
  multiplier: [number, number];
  mortgage: number;
}

export interface TaxSpace extends SpaceBase {
  type: 'tax';
  amount: number;
}

export interface DeckSpace extends SpaceBase {
  type: 'deck';
  deck: DeckId;
}

export interface CornerSpace extends SpaceBase {
  type: 'corner';
  corner: 'start' | 'holding' | 'park' | 'summons';
  sub: string;
}

export type Space = PropertySpace | TransitSpace | UtilitySpace | TaxSpace | DeckSpace | CornerSpace;
export type OwnableSpace = PropertySpace | TransitSpace | UtilitySpace;

export interface Board {
  id: string;
  version: number;
  title: string;
  currency: string;
  startCash: number;
  salary: number;
  maxPlayers: number;
  groups: Record<GroupId, Group>;
  spaces: Space[];
  decks: Record<DeckId, DeckCard[]>;
  tokens: string[];
}

export function isOwnable(space: Space): space is OwnableSpace {
  return space.type === 'property' || space.type === 'transit' || space.type === 'utility';
}

// ---------------------------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------------------------

export type PlayerId = string; // 'p1'..'p6'
export type TileIndex = number; // 0..39

export type Phase =
  | 'LOBBY'
  | 'ROLL' // awaiting the current player's roll
  | 'HELD' // in Holding, choosing how to get out
  | 'PURCHASE' // landed on an unowned property
  | 'AUCTION' // a live auction
  | 'POST_ROLL' // landed and settled; may build/trade/mortgage, then end turn
  | 'DEBT' // owes more cash than it has
  | 'END_TURN' // short grace window, then the next player
  | 'GAME_OVER';

export interface Player {
  id: PlayerId;
  name: string;
  token: string;
  cash: number;
  pos: TileIndex;
  held: boolean;
  /** number of completed attempts in Holding (0..2 before the third roll) */
  heldTurns: number;
  jailCards: number;
  bankrupt: boolean;
  connected: boolean;
  isBot: boolean;
}

export interface Tile {
  owner: PlayerId | null;
  mortgaged: boolean;
  houses: 0 | 1 | 2 | 3 | 4;
  hotel: boolean;
}

export interface DeckState {
  /** indices into board.decks[id]; order[0] is the top of the deck */
  order: number[];
  discard: number[];
}

export interface TradeDraft {
  from: PlayerId;
  to: PlayerId;
  /** tiles offered by `from` */
  giveTiles: TileIndex[];
  /** tiles requested from `to` */
  getTiles: TileIndex[];
  giveCash: number;
  getCash: number;
  giveJailCards: number;
  getJailCards: number;
}

export interface Trade extends TradeDraft {
  id: string;
  /** turn number the offer was made in, used for the log */
  turn: number;
}

export interface Auction {
  tile: TileIndex;
  /** highest bid so far, 0 before the first bid */
  high: number;
  highBy: PlayerId | null;
  /**
   * Whose turn it is to act in the auction. Bidding rotates so one player can never hold the floor with a
   * chain of one-dollar raises (docs/04 §5).
   */
  toAct: PlayerId | null;
  /** players who may still bid, in turn order */
  active: PlayerId[];
  /** bids in order, for the log and the UI */
  bids: { by: PlayerId; amount: number }[];
  /** true when the auction came from a bank seizure (docs/04 §8.3) */
  fromBank: boolean;
}

export interface Debt {
  debtor: PlayerId;
  creditor: 'bank' | PlayerId;
  amount: number;
  /** what caused it, for the dock copy and the log */
  cause: Cause;
}

export type Cause =
  | { kind: 'rent'; tile: TileIndex }
  | { kind: 'tax'; name: string }
  | { kind: 'purchase'; tile: TileIndex }
  | { kind: 'build'; tile: TileIndex; count: number }
  | { kind: 'sell'; tile: TileIndex; count: number }
  | { kind: 'mortgage'; tile: TileIndex }
  | { kind: 'unmortgage'; tile: TileIndex }
  | { kind: 'salary' }
  | { kind: 'card'; cardId: string; deck: DeckId }
  | { kind: 'auction'; tile: TileIndex }
  | { kind: 'bankruptcy'; player: PlayerId }
  | { kind: 'trade'; id: string }
  | { kind: 'holdingFine' }
  | { kind: 'interest'; tile: TileIndex };

export interface GameSettings {
  /** docs/04 §5. Default true (rulebook). */
  auctions: boolean;
  /** 10% paid when receiving a mortgaged property (pre-2025 editions). Default false. */
  handoverInterest: boolean;
  /** flat $200 income tax vs 10% of net worth. */
  incomeTax: 'flat' | 'percent';
  /** money on PARK is collected by the lander. Default false. */
  freeParkingPot: boolean;
  /** ask the bank for scarce buildings when several players want the last one. Default false. */
  auctionScarceBuildings: boolean;
  /** optional ending: highest net worth after this many rounds. null = last standing. */
  roundCap: number | null;
}

export interface LogEntry {
  n: number;
  turn: number;
  round: number;
  /** null for system entries */
  player: PlayerId | null;
  /** rendered, user-facing copy (docs/04 §3, docs/07 §8) */
  text: string;
  /** for filtering in the log drawer */
  tags: LogTag[];
}

export type LogTag = 'money' | 'cards' | 'trades' | 'property' | 'turn' | 'auction' | 'system';

export type EventType =
  | 'START_GAME'
  | 'ROLL'
  | 'MOVE'
  | 'SALARY'
  | 'LAND'
  | 'PURCHASE_OFFERED'
  | 'PURCHASE'
  | 'DECLINED'
  | 'AUCTION_START'
  | 'BID'
  | 'PASS_AUCTION'
  | 'AUCTION_WON'
  | 'RENT'
  | 'CARD_DRAWN'
  | 'CARD_APPLIED'
  | 'TAX'
  | 'JAILED'
  | 'RELEASED'
  | 'BUILD'
  | 'SELL'
  | 'MORTGAGE'
  | 'UNMORTGAGE'
  | 'DEBT_OPENED'
  | 'DEBT_PAID'
  | 'TRADE_PROPOSED'
  | 'TRADE_ACCEPTED'
  | 'TRADE_REJECTED'
  | 'TRADE_WITHDRAWN'
  | 'BANKRUPT'
  | 'TURN_ENDED'
  | 'GAME_OVER'
  /** a single money movement, always accompanied by a human-readable line */
  | 'CASH';

export interface GameEvent {
  type: EventType;
  /** who the event is about, when it applies to one player (explicit undefined allowed) */
  player?: PlayerId | undefined;
  text: string;
  tags: LogTag[];
  /** money movements carry their full accounting */
  cash?: {
    from: 'bank' | PlayerId;
    to: 'bank' | PlayerId;
    amount: number;
    cause: Cause;
  };
  /** movement events carry the path so the client can animate it */
  path?: TileIndex[];
  /** card draw, with the resolved card so the UI can show the card face */
  card?: { deck: DeckId; id: string; text: string };
  tile?: TileIndex;
  amount?: number;
}

export interface GameState {
  v: 1;
  boardId: string;
  seed: number;
  /** current RNG cursor; the next roll is a pure function of this */
  rng: number;
  phase: Phase;
  turn: number;
  round: number;
  currentId: PlayerId | null;
  /** consecutive doubles this turn (0..2) */
  doubles: number;
  roll: [number, number] | null;
  /** the dice total used for utility rent, which may differ from `roll` after a card move */
  lastRollForRent: number;
  /** set by a "nearest utility / double rent" card and consumed by the next rent (docs/04 §3, E23) */
  rentMultiplier: number | null;
  /**
   * Which physical Get-out-of-Holding cards are held, by player id. A held card is not in its pile, so
   * conservation needs to know exactly which card it is (docs/04 §12).
   */
  heldCards: Record<string, { deck: DeckId; index: number }[]>;

  players: Player[];
  tiles: Tile[];
  bank: { houses: number; hotels: number };
  decks: Record<DeckId, DeckState>;

  auction: Auction | null;
  debt: Debt | null;
  pendingPurchase: { tile: TileIndex; by: PlayerId } | null;
  trades: Trade[];
  /** tiles awaiting a bank-seizure auction, in board order */
  queue: TileIndex[];

  freeParkingPot: number;
  log: LogEntry[];
  logSeq: number;
  settings: GameSettings;
  winner: PlayerId | null;
  /** net-worth snapshot at game end, descending */
  standings: { id: PlayerId; netWorth: number }[] | null;
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------

export type Action =
  | { t: 'START_GAME' }
  | { t: 'ROLL' }
  | { t: 'ROLL_FOR_DOUBLES' }
  | { t: 'PAY_FINE' }
  | { t: 'USE_JAIL_CARD' }
  | { t: 'BUY' }
  | { t: 'DECLINE' }
  | { t: 'BID'; amount: number }
  | { t: 'PASS_AUCTION' }
  | { t: 'BUILD'; tile: TileIndex }
  | { t: 'SELL_HOUSE'; tile: TileIndex }
  | { t: 'SELL_HOTEL'; tile: TileIndex }
  | { t: 'MORTGAGE'; tile: TileIndex }
  | { t: 'UNMORTGAGE'; tile: TileIndex }
  | { t: 'PROPOSE_TRADE'; draft: TradeDraft }
  | { t: 'ACCEPT_TRADE'; id: string }
  | { t: 'DECLINE_TRADE'; id: string }
  | { t: 'WITHDRAW_TRADE'; id: string }
  | { t: 'PAY_DEBT' }
  | { t: 'DECLARE_BANKRUPTCY' }
  | { t: 'END_TURN' }
  | { t: 'CONCEDE' };

export type ActionType = Action['t'];

/** Returned by the landing pipeline: does the turn pause, and should the turn end here? */
export interface LandingOutcome {
  blocked: boolean;
  endTurn?: boolean;
}

export interface ReduceResult {
  state: GameState;
  events: GameEvent[];
  error?: EngineError;
}

export interface EngineError {
  code: string;
  /** plain-language reason, safe to show in the dock (docs/02 §5) */
  message: string;
}
