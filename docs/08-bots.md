# 08 · Bots

Bots exist for three reasons: **a solo player can start a game in 15 seconds**, **a table can survive one
friend going to make tea**, and **a bot-vs-bot simulation is the best test suite a rules engine can
have**.

They are deliberately **heuristic, deterministic and cheap** — no neural nets, no API calls, no
randomness that isn't seeded. A bot must be explainable: the log should read like a mediocre but sane
human played.

---

## 1. Personality presets

| Preset | Buys | Builds | Trades | Jail | Chaos |
| --- | --- | --- | --- | --- | --- |
| **Cautious** | ≤ 60% of cash | late, only on CROWN/HIGHLINE | accepts only clearly-good | pays fine | none |
| **Balanced** *(default)* | ≤ 75% of cash | on full sets, even | accepts fair+ | depends | none |
| **Aggressive** | ≤ 95% of cash | early and often | proposes for completion | rolls for doubles | small noise |
| **Wildcard** | random within rules | random | random | random | 15% random legal move |

All four are legal at all times: a bot only ever chooses from `legalActions(state, botId)`. The
difference is the scoring, never the permission.

---

## 2. Decision model

The bot's whole brain is an **evaluator plus a policy per phase**. Scoring is in a single currency:
*expected net worth in 20 turns*, approximated with a few hand-tuned terms. That keeps the code small
enough to read in one sitting.

```ts
interface Bot {
  id: PlayerId;
  preset: 'cautious'|'balanced'|'aggressive'|'wildcard';
  rng: number;             // seeded, stored on the seat so a bot game is reproducible
}

function act(state: GameState, bot: Bot): Action
```

### 2.1 Property value

Every tile has a static value that does not depend on who owns it:

```
value(tile) =
    price(tile)                                            // the floor
  + groupWeight(tile.group) * 40                            // position on the board (CROWN > OQ)
  + completionBonus(tile, ownerView)                        // +60% of price if it completes a set
  + denialBonus(tile, opponents)                            // +25% if an opponent is one away
  + blockPenalty(tile, opponents)                           // −20% if it hands an opponent a set
```

`completionBonus` is what makes bots compete for sets instead of hoarding colour; `blockPenalty` is
what stops them handing over a monopoly, which is the single mistake that makes a bot feel stupid.

### 2.2 Liquidity

```
reserve = 40 + 12 * (nPropertiesYouOwn) + 60 * (nOpponentHotelsOnYourLikelyPath)
```

A bot never spends below `reserve`. If buying would breach it, the bot declines → the property goes to
auction (correct behaviour, and it exercises the auction path in every simulated game).

### 2.3 Monte-Carlo-ish lookahead (cheap)

For buy/decline and auction bids only, the bot samples **24 random futures** of 12 turns each using a
copy of the engine and a fast policy for the other seats, and takes the mean net worth. That is a few
thousand `reduce` calls — well under a millisecond per decision with the engine's performance profile
([05 §11](05-engine-architecture.md#11-performance-targets)). Everything else (build, mortgage, jail,
trade response) uses the closed-form heuristic, because the branching is small and the situation is
legible.

This hybrid is the pragmatic middle: the two decisions where a human notices bad play are *what to buy*
and *what to bid*, and those are exactly the ones worth sampling.

---

## 3. Policy per phase

| Phase | Policy |
| --- | --- |
| `ROLL` | Roll. Nothing else is ever better. |
| `HELD_DECISION` | Use a jail card if it has one and the board is developed past MARKET (rents are worth the tempo); else pay the fine if cash > 3 × reserve; else roll for doubles. |
| `PURCHASE` | Buy if `value ≥ price` **and** cash − price ≥ reserve. Ties break toward buying. |
| `AUCTION` | Bid while `bid ≤ min(cash − reserve`, `value(bot's utility)`)`, with the increment stepped to the auction's own history (never a sniping +1 on the last tick — bots bid their true value up front, which makes auctions fast and honest). |
| `POST_ROLL` (build) | If a set is complete, no member is mortgaged, cash − cost ≥ reserve: build on the **highest-rent** member, keeping even-build. Prioritise CROWN, HIGHLINE, then the third house on any group (the "house gap" that breaks a set). |
| `POST_ROLL` (mortgage) | Only when cash < reserve, and mortgage the lowest-`value` unbuilt property first. Never mortgage a member of a complete set unless there is no alternative. |
| `DEBT` | Sell buildings from the least valuable set; mortgage in ascending `value`; trade for cash if a rival will take a bad-but-legal deal; declare bankruptcy only when the engine reports it is the only legal move. |
| `END_TURN` | End. |
| Trade proposal | Propose only to complete or near-complete a set: offer cash (or cash + a low-value property) for the missing tile. Never offer a tile that completes the partner's set. |
| Trade response | Accept if `incomingValue ≥ outgoingValue × 1.05` (with the same evaluator, and the debt guard from [04 §10](04-rules-spec.md#10-trading)). Counter once with a sweetener if it is within 20%. |

### 3.1 Auction behaviour detail

Auctions are where bots most often look broken in other implementations. Ours:

- A bot computes its **private ceiling** once, before its first bid, and never exceeds it.
- Bots do not bid if they already hold the property (impossible) or if winning would drop them below
  `reserve`.
- The bid amount is the smallest legal increment that keeps them in, until the ceiling.
- If the auction would be won by the bot at a price ≥ ceiling, it passes immediately — no drama.
- Humans see all bids as they happen, with names; no sniping window, no hidden maximum.

---

## 4. Determinism

Each bot seat stores `rng` (seeded from the room seed + player index). Bot decisions consume that RNG
only for tie-breaking and for the `wildcard` preset's noise. Consequences:

- `botGame(seed)` always produces the identical game — so a bug report is `{seed}` and nothing else.
- Bots can be replayed over the journal of a real game to test the same code paths humans hit.
- Two bots never deadlock: if the policy returns no action in a decision phase, the bot falls back to
  the phase's *minimal legal* action (decline, pass, end turn, pay), and that fallback is asserted to
  exist for every phase.

---

## 5. Bot etiquette (what makes them pleasant)

1. **Humanising delay:** 700–1800 ms, seeded, never instantly.
2. **No exploitation of a disconnected human.** A bot replacing a human plays the `Cautious` preset and
   never proposes trades.
3. **They never gloat.** Bots emit no chat.
4. **They can be replaced by their human** at any time by reconnecting ([06 §4](06-networking-and-realtime.md#4-reconnect-and-presence)).
5. **They are labelled.** A bot's chip shows `BOT` and its name is prefixed in the log, always.

---

## 6. Testing with bots

### 6.1 What exists today (M1)

| Artifact | What it does |
| --- | --- |
| `engine/src/bot.ts` | The heuristic policy: one scoring pass over `legalActions()`, four presets, and a trade proposer. |
| `engine/test/sim.ts` | `runSim({seed, players, presets})` plays a whole game and returns the final state, the turn count, any refusals, and trade counters. Deterministic: the same seed and presets give a byte-identical state hash. |
| `engine/test/fuzz.spec.ts` | 19 tests: every player count terminates with invariants clean, final states are coherent, games replay identically, presets differ, and a balance floor holds. |
| `scripts/sim.ts` (`npm run sim`) | The balance report. Prints games finished, turn percentiles, trade offers/accepted, and seat win rates. |

**Measured 2026-12 (24 seeds per seat count, `balanced` everywhere):**

| Seats | Finished | Turns p10 / median / p90 | Trades accepted | First-seat win rate |
| --- | --- | --- | --- | --- |
| 2 | 24/24 | 75 / 114 / 191 | 194 of 1,003 | 1.00× |
| 3 | 24/24 | 76 / 127 / 206 | 235 of 745 | 1.00× |
| 4 | 24/24 | 107 / 162 / 216 | 250 of 704 | 1.33× |
| 5 | 24/24 | 104 / 150 / 253 | 216 of 491 | 0.63× |
| 6 | 24/24 | 148 / 211 / 307 | 246 of 468 | 1.00× |

Read that table as: a four-player game is ~160 turns, i.e. ~40 rounds, which is 20–30 minutes of human
play with a bot deciding in under a second. That matches the target in [07](07-ui-spec.md) without a
round cap, so the classic **last-player-standing** ending stands (a design decision made explicitly:
no cap, no net-worth target).

The first-seat advantage is real but small and noisy at 24 games (1.33× at four seats); the guard in
`fuzz.spec.ts` only requires that every seat can win, and that median length stays in a sane band.

### 6.2 Still to come

| Test | Assertion |
| --- | --- |
| `sim.spec.ts` (large) | 2,000 games, 2–6 players, all presets: 100% terminate. Nightly, not on every commit — the 19-test fuzz above is the fast gate. |
| `idle.spec.ts` | A bot game with a 2 s turn timer finishes in < 4 min for 4 players. |
| `human-vs-bot` (manual) | Playwright plays a full game against three bots and asserts the log is complete and money-conserving. |

---

## 7. Future (not in v1)

- A `coach` mode that annotates a human's move ("buying this drops you below the rent you'll owe on
  Highline") — the evaluator already knows; it just isn't surfaced.
- Personality that tracks grudges (targets the player who last refused a trade). Cheap, funny, and
  explicitly out of scope until the game is finished.
