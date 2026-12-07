# 05 · Engine architecture

**Goal:** one pure, deterministic, serialisable rules engine that runs unchanged on the server (the
authority), in the browser (hotseat and optimistic UI), in tests, and in bot simulations.

```
                 ┌─────────────────────────────┐
   board JSON ──▶│  engine (pure TS, no I/O)   │──▶ state + log
   action   ────▶│  reduce(state, action)      │──▶ events (for animation)
                 └─────────────────────────────┘
```

Constraints the engine must satisfy:

1. **No imports of network, DOM, timers, `Date`, `Math.random`, or filesystem.**
2. `reduce(state, action) → { state, events, error? }` is a **pure function**; identical inputs give
   byte-identical output (deep-equal), forever.
3. The state is a plain JSON object; `JSON.parse(JSON.stringify(state))` must round-trip to something
   `reduce` accepts.
4. Illegal actions return `error` and **the original state reference** — never a partially applied one.
5. Every money movement emits an event with `{ from, to, amount, cause }`.

---

## 1. Package layout

```
engine/
  src/
    types.ts          // State, Action, Event, Board, Player, PropertyState
    board.ts          // Board schema, loader, validator
    rng.ts            // seeded PRNG (mulberry32) + shuffle
    reduce.ts         // the single entry point; dispatches on action.type
    actions/
      turn.ts         // roll, endTurn, payFine, useCard, rollForDoubles
      purchase.ts     // buy, decline, bid, pass
      build.ts        // build, sell, sellHotel
      mortgage.ts     // mortgage, unmortgage
      trade.ts        // propose, counter, accept, decline, withdraw
      debt.ts         // pay, declareBankruptcy
      admin.ts        // kick, replaceWithBot, concede
    resolve/
      landing.ts      // the RESOLVE_LANDING pipeline (§04 §2.1)
      rent.ts         // rent computation incl. group doubling, utilities
      cards.ts        // deck mechanics
      bankruptcy.ts   // transfer / auction-to-bank / elimination
    invariants.ts     // the §04 §15 checks, dev-only + tests
    log.ts            // event → human string (single source of copy)
    index.ts
  test/
    *.spec.ts        // unit, edge cases, property tests, full-game simulations
```

The client imports `engine/` directly. The server imports it the same way. There is no second
implementation of a rule, ever.

---

## 2. State shape

```ts
type Phase =
  | 'LOBBY' | 'ROLL' | 'HELD' | 'MOVING' | 'PURCHASE' | 'AUCTION'
  | 'POST_ROLL' | 'DEBT' | 'BANKRUPT_TO_BANK_AUCTIONS' | 'AUCTION_SETTLE'
  | 'END_TURN' | 'GAME_OVER';

interface GameState {
  v: 1;                    // schema version, for migrations
  boardId: string;
  seed: number;            // the seed the game was created with
  rng: number;             // current RNG cursor (so state alone can produce the next roll)
  phase: Phase;
  turn: number;            // increments when a new player's turn begins
  currentId: PlayerId | null;
  doubles: number;         // consecutive doubles this turn (0..2)
  roll: number[] | null;   // the last dice roll [d1, d2]
  lastRollForRent: number; // mirrors `roll` for utility rent after card moves

  players: Player[];       // fixed order = turn order
  tiles: Tile[];           // length 40, mirrors board with ownership/mortgage/buildings
  bank: { houses: number; hotels: number };
  decks: { fortune: DeckState; civic: DeckState };

  auction: Auction | null;
  debt: Debt | null;
  pendingPurchase: { tile: number; by: PlayerId } | null;
  trades: Trade[];         // pending offers, max 1 per pair
  queue: number[];         // tiles awaiting a bank-seizure auction, in board order

  freeParkingPot: number;  // 0 unless the option is on
  log: LogEntry[];
  settings: GameSettings;
  winner: PlayerId | null;
}

interface Player {
  id: PlayerId;            // 'p1'..'p6', never reused
  name: string;            // sanitised, ≤ 16 chars, unique-ish
  token: string;           // token id from the board
  cash: number;
  pos: number;             // 0..39
  held: boolean;           // in HOLDING
  heldTurns: number;       // 0..3
  jailCards: number;       // Get-out-of-Holding held
  bankrupt: boolean;
  connected: boolean;      // transport concern, but must be in state for timers
  isBot: boolean;
}

interface Tile {
  owner: PlayerId | null;
  mortgaged: boolean;
  houses: number;          // 0..4
  hotel: boolean;
}

interface DeckState {
  order: number[];         // indices into the board's card array; order[0] is the top
  discard: number[];
}
```

**Why `rng` in the state:** the whole game is a fold over `(seed, actions)`. Keeping the RNG cursor in
the state means replay is exact, servers and clients can't disagree, and tests can force a roll by
choosing a seed where `roll(seed + n)` is what they want (or by injecting a `scriptedRng` in tests).

---

## 3. Actions

One discriminated union, fully JSON:

```ts
type Action =
  | { t: 'START'; seat: PlayerId }
  | { t: 'ROLL' }
  | { t: 'ROLL_FOR_DOUBLES' }
  | { t: 'PAY_FINE' }
  | { t: 'USE_JAIL_CARD' }
  | { t: 'BUY' } | { t: 'DECLINE' }
  | { t: 'BID'; amount: number } | { t: 'PASS_AUCTION' }
  | { t: 'BUILD'; tile: number } | { t: 'SELL_HOUSE'; tile: number }
  | { t: 'SELL_HOTEL'; tile: number }
  | { t: 'MORTGAGE'; tile: number } | { t: 'UNMORTGAGE'; tile: number }
  | { t: 'PROPOSE_TRADE'; trade: TradeDraft }
  | { t: 'COUNTER_TRADE'; id: string; trade: TradeDraft }
  | { t: 'ACCEPT_TRADE'; id: string } | { t: 'DECLINE_TRADE'; id: string }
  | { t: 'WITHDRAW_TRADE'; id: string }
  | { t: 'PAY_DEBT' } | { t: 'DECLARE_BANKRUPTCY' }
  | { t: 'END_TURN' }
  | { t: 'CONCEDE' };
```

Every action carries **no derived data** (no prices, no cash): the server re-derives from state. This
is what makes cheating-by-assertion impossible.

`MOVING` is not driven by an action from the player: the server calls `reduce(state, {t:'ROLL'})`,
which *includes* the movement and landing resolution and emits `MOVE` events for the client to
animate. Animation is a client concern; the authoritative state is already final. That is deliberate —
it removes an entire class of desync bugs (netcode where the server waits for the client to finish an
animation).

> **Client pacing:** the client receives `{state, events}` and *replays the events with delays* before
> revealing the final state. It never mutates state during the animation. If the player refreshes
> mid-animation, they jump to the final state, which is correct.

---

## 4. The reducer

```ts
export function reduce(prev: GameState, action: Action): ReduceResult {
  const state = { ...prev };           // shallow copy; mutation is local and cloned on write
  const ev: Event[] = [];

  const illegal = guard(state, action);      // §04 §2 table, ownership, phase, actor
  if (illegal) return { state: prev, events: [], error: illegal };

  handlers[action.t](state, action, ev);     // one handler per action, tiny and total

  state.log.push(...ev.filter(isLoggable).map(toLogEntry));
  const bad = checkInvariants(state);        // dev/test only; throws in CI
  if (bad) throw new InvariantError(bad, { action });

  return { state, events: ev };
}
```

`guard` is the single source of truth for **"who may do what, when"**, and it mirrors the phase table
in [04 §2](04-rules-spec.md#2-turn-structure) exactly. The client uses the *same* `guard` (exported as
`legalActions(state, playerId)`) to decide what the dock may render, so the UI **cannot** offer an
action the server would reject.

```ts
export function legalActions(s: GameState, p: PlayerId): ActionType[]
```

This function is the contract between engine and UI: the dock is a template applied to its output.
It also drives the bot's choice set and the a11y announcement ("You may: Buy, or Auction").

---

## 5. Landing resolution pipeline

```
roll → move (crediting salary per crossed START) → landing resolution
                                                   ├─ property: purchase? → PURCHASE → AUCTION?
                                                   ├─ rent: transfer → DEBT?
                                                   ├─ tax: bank debt → DEBT?
                                                   ├─ card: apply → (move | debt | jail) → recurse once
                                                   └─ corner: start | park | holding | summons
```

Card-driven movement **returns into the pipeline at step 1** with a `cause` tag so the log reads
"Fortune: The Market Ward is calling → Spice Row" rather than two unrelated entries. Bounded to a
depth of 3 as a safety check (a card can move you to a card space at most once with the baseline deck);
a depth violation throws in dev and is logged in prod.

---

## 6. Money and the ledger

Every cash change goes through one function:

```ts
transfer(s, ev, { from: 'bank' | PlayerId, to: 'bank' | PlayerId, amount: number, cause: Cause })
```

which asserts `amount > 0`, asserts the payer can pay (or opens a debt), writes `Player.cash`, and
pushes a `CASH` event `{ from, to, amount, cause, cascade? }`.

- `cause` is a tagged union: `rent(tile, from)`, `tax(name)`, `purchase(tile)`, `build(tile,n)`,
  `sell(tile,n)`, `mortgage(tile)`, `unmortgage(tile)`, `salary`, `card(id)`, `auction(tile)`,
  `bankruptcy(player)`, `trade(id)`.
- `log.ts` turns a `CASH` event into the one sentence the UI shows. **All user-facing game copy lives
  in `log.ts`**, so it is translatable and testable (`expect(log(e)).toBe('Ada pays $12 rent to Bo.')`).

This is what makes the [#6 complaint](01-research-thesis.md#3-what-players-actually-complain-about)
("no action log") structurally impossible to regress: if money moved without an event, the invariant
check fails.

---

## 7. Determinism and seeding

```ts
// mulberry32
export function nextRand(seed: number): { value: number; seed: number }
export function shuffle<T>(items: T[], seed: number): { items: T[]; seed: number }
export function rollDice(seed: number): { d1: number; d2: number; seed: number }
```

- `rollDice` consumes the RNG and stores the new cursor in `state.rng`.
- Shuffles at setup consume the RNG and persist the resulting deck order (never re-shuffle lazily from
  the seed, because that would make deck state implicit).
- Tests: `scriptedSeed` can be a plain array of dice values for readability, e.g.
  `dice([3,4], [6,6], [2,2])`.
- Replay: `replay(board, seed, actions) → state`, used by the reconnect test and by bug reports
  (a report can carry the seed + action list and reproduce the exact game).

---

## 8. Invariants

`engine/src/invariants.ts` implements the 12 checks in
[04 §15](04-rules-spec.md#15-global-invariants-asserted-after-every-action-in-tests-and-in-dev-builds).

- **Dev/test:** throw `InvariantError` with the violated id, the action and a state hash.
- **Prod:** never throw; instead log the violation with a state snapshot (`stateHash`) and keep playing
  with the previous good state (fail closed = reject the action). A game must not die because of an
  invariant bug.
- **Fuzzing:** `engine/test/fuzz.spec.ts` runs **N = 20,000** random legal-action games
  (2–6 players, random boards among the valid ones) asserting invariants after every step, and
  requiring ≥ 99.5% of games to terminate (the rest hitting a round cap or a turn limit). This is the
  single highest-value test in the project.

### 8.1 Bugs the fuzz suite found (and what they were)

The bot-vs-bot harness was written before the game was ever played end to end. Every item below was
found within the first few hundred simulated turns, and each one is now a regression test:

| Bug | How it showed | Root cause |
| --- | --- | --- |
| A used Get-out-of-Holding card appeared twice | `INV9` duplicate card index | The card's physical index was not tracked; a held card is *out* of its pile, so the deck needs a ledger of which card each seat holds (`state.heldCards`). |
| Bankruptcy removed held cards from the world | `INV9` 31 of 32 cards | A bankruptcy to the bank zeroed the counter without returning the card to its deck. |
| Hotels read as "no houses" | `INV5` group not even (4/4/0) | A hotel is stored as `houses = 0, hotel = true`; the evenness maths counted houses only. Now one `levelOf()` helper (0–4 houses, hotel = 5) is used by rent, build, sell and invariants. |
| Selling a hotel could break even-build | `INV5` after `SELL_HOTEL` | The conversion back to four houses was not held to the even-sell rule when the bank was short. |
| A bankruptcy left the turn pointing at an eliminated seat | `INV10 current is not solvent` | The turn only advanced when the debtor's own turn ended; a bank-seizure auction could start while `currentId` was already out. |
| A stale trade offer *threw* on accept | Game stopped with "You only have $60" | Accepting re-validated the offer and threw; a stale offer is a normal outcome, so it is now a cancellation event, not an error. |
| Debt deadlock | `DECLARE_BANKRUPTCY` refused forever | The bot mortgaged a street in a *built* group, which the rules refuse, and then had no other plan. It now asks `canMortgage()`/`canSellHouse()`, and a debt is always resolvable. |
| "Collect from every player" crashed | `p1 cannot afford 10 without a debt` | Only the drawer's inability to pay opened a debt; a short *payer* hit the ledger's invariant. |
| `CONCEDE` stranded deeds | `INV8 tile owned by bankrupt` | Conceding marked the seat bankrupt without returning its holdings; it now shares the bankruptcy-to-bank path. |
| Bots never formed sets | Games stalled at 800+ turns | Three separate bot bugs: the trade scorer evaluated an offer from the proposer's side even for the recipient, bots declined their own open offers, and auctions were bid $1 at a time. |

---

## 9. Serialisation and persistence

- `serialize(state) → string` = `JSON.stringify` with a **canonical key order** (`stableStringify`) so
  hashes are stable.
- `hash(state)` = first 12 hex chars of SHA-256 over the canonical string. Used in the protocol to
  detect divergence, in snapshots, and in bug reports.
- **Snapshots:** the room persists `{ meta, stateHash, log, actions[], lastSnapshot }` as
  newline-delimited JSON. On boot, replay `actions[]` from the last snapshot; verify `stateHash`.
- **Migrations:** `v` bumps get a migration function; snapshots older than the current major are
  replayed rather than migrated where possible.

---

## 10. TypeScript configuration

Strict everything: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`noImplicitOverride`, `verbatimModuleSyntax`. `board/vantage-city.json` is validated at import time and
typed by a generated `Board` type; the engine *never* trusts a board it hasn't validated.

## 11. Performance targets

| Operation | Target |
| --- | --- |
| `reduce` of a full turn (roll → landing → rent) | < 1 ms p99 |
| Serialise + hash a full state | < 0.5 ms |
| Full-game simulation, 6 bot players, to completion | < 250 ms |
| 20,000-game fuzz suite on 2 cores | < 5 min in CI (sharded) |

The engine is not the bottleneck; the network and the animation pacing are.
