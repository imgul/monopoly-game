# 02 · Design principles

The word "minimal" is usually a lie told about a screen that merely uses more whitespace. This
document defines minimal as something **measurable**, so that a reviewer can reject a change that
breaks it.

---

## 1. The one-line brief

> **At any moment, exactly one thing on the screen is asking to be tapped, and the board is never
> hidden.**

Everything below is a consequence.

---

## 2. The clutter budget

We track persistent UI elements like a performance budget. These are hard limits for the in-game
screen at ≥ 900 px wide, and reviewed whenever a component is added.

| Budget item | Limit | Rationale |
| --- | ---: | --- |
| Persistent information zones | **4** | Board, dock, players strip, log tab. |
| Buttons visible when no decision is pending | **≤ 3** | `Roll`/`End turn` (one button, state-dependent), `Log`, `Menu`. |
| Simultaneously editable numeric inputs | **1** | One decision, one control. |
| Overlay elements that are not the board | **≤ 1** | Never stack a sheet on a sheet. |
| Colours carrying *meaning* | **≤ 6** | 8 colour groups + 4 primaries, but meaning-carrying (you/others/turn/warning) is capped. |
| Font sizes in use | **≤ 6** | A type scale, not a type zoo. |
| Persistent text lines of "status copy" | **≤ 1** | One sentence in the dock. |
| Motion events per player action | **≤ 2** | Token travel + one feedback (money, card, toast). |
| Peak visible words in the dock | **~35** | If it needs more, it is a sheet, not a dock. |

Anything that does not fit is either **contextual** (appears on selection) or **on demand** (a sheet,
the log, the menu). This triage is the core discipline.

### Element triage: Always / Contextual / On demand

Every element must be tagged, and the tag determines when it exists.

| Element | Tag |
| --- | --- |
| Board, your token, whose turn it is, your cash, the primary action | **Always** |
| Other players' cash and sets, price tags on hover/focus, rent preview | **Contextual** |
| Title deeds, trade builder, auction history, rules reference, full log | **On demand** |
| Your own card's full rent table | **Contextual** (tap your tile) |
| Any player's net worth table | **On demand** (tap a player) |

A first-time player should see fewer elements than a fifth game. The dock self-simplifies: hints
appear only in the first game, and only where a player has hesitated.

---

## 3. Ten principles

### P1. The next decision is the interface
The dock is a **finite state renderer over the engine's phase**. It does not have a toolbar, tabs, or
"modes". If the phase is `AWAIT_BUY_DECISION`, the dock shows `Buy for $60` / `Auction` and the price
of the deed, and nothing else is the primary action. See [07 §4](07-ui-spec.md#4-the-dock).

### P2. One primary action, visually isolated
The primary action is the largest target in the dock, in the accent colour, and is separated from
secondary controls by a rule with at least 24 px of dead space. This exists because
*"it's extremely easy to flip the board over instead of simply ending your turn"* is a real complaint
about a real product.

### P3. Nothing modal; everything docked
Decisions render in a **sheet** that occupies at most 40% of the viewport, anchored to the dock edge,
with the board still visible and still pannable. Full-screen modals are only for the lobby and the
post-game summary, where there is no board to look at.

### P4. Inspect is free, and universal
Tapping any tile opens its deed; tapping any player opens their portfolio. Inspection is read-only and
always allowed, including during other people's turns and during auctions. This costs nothing and
removes the #3 complaint.

### P5. Show the consequence before the commitment
Every purchase, rent, bid and building shows the **before → after cash** and the rent it will earn,
inline, before you commit. No confirmation dialogs, because a dialog is a decision about a decision.

### P6. Money must be legible
Every balance change is attributable: a transient `−$60` chip on the token, and a line in the log with
a cause (`Land on Maple Ave — rent to Ada`). The log is the accounting system of the game and is never
discarded.

### P7. Respect the board's scale, not the screen's
The board is square and sized by `min(viewport − dock − players, viewport)`. It never scrolls, never
zooms (except an optional 2× tap-zoom on mobile), and never reflows into a list. When the board cannot
be square and large enough (> 280 px), the app switches to a **compact board** (see
[07 §7](07-ui-spec.md#7-responsive-rules)) rather than shrinking the type below 11 px.

### P8. Motion explains, never decorates
A token moves one tile at a time, 90 ms per tile, with a sound per step; the camera does not follow it
because the camera does not exist. Two motion events maximum per action. `prefers-reduced-motion`
removes travel and keeps only the end state plus a 120 ms crossfade.

### P9. Never take a decision, and never take a game
No auto-purchase, no auto-build, no auto-bid, no auto-liquidation. On turn expiry a player gets a
time bank, then is *skipped* — their assets are never sold. And the room is persisted so a restart
never ends a game.

### P10. Accessible by construction
- Contrast ≥ 4.5:1 for text, ≥ 3:1 for UI boundaries.
- Colour groups never rely on hue alone: each carries an **abbreviated label** (`MD`, `RK`, …) and a
  second channel (borders on owned tiles, owner-initial chip).
- All interactive targets ≥ 44 × 44 CSS px.
- Full keyboard operation: `R` roll/end turn, `B` buy, `T` trade, `L` log, `Esc` close sheet, arrow
  keys move between tiles, `Enter` opens a tile's deed.
- Screen-reader announcements for every state transition via a single polite live region.
- No information conveyed by animation alone.

---

## 4. Anti-patterns we are explicitly rejecting

| Anti-pattern | Why it appears | Why we refuse |
| --- | --- | --- |
| Dashboard of every player's cash and sets around the board | "so you don't have to click" | It is the #1 source of clutter; the value is already on the tiles and the chips. |
| A modal per decision | easy to implement | hides the board; breaks the mental model of a table game. |
| Icon-only controls | saves space | the #1 usability failure in board-game UIs; we use words, with icons only as secondary. |
| Fixed turn timer with auto-play | keeps games moving | it produces the worst complaint in the category (auto-selling assets). |
| 3D board and camera | looks impressive in a trailer | costs 40% of attention, breaks on phones, adds nothing to the decision. |
| "Realistic" tactile chrome (wood, leather, felt textures) | sells the fantasy | we are a web app, and imitating a table badly is worse than being clean. |
| Confetti for every event | feels alive | noise; confetti once, at the end. |
| House rules enabled silently | "everyone plays that way" | folklore is the bug; toggles are explicit and default to the rulebook. |

---

## 5. Tone

The voice of the product is a **good referee**: plain, brief, never chirpy, never scolding.

- ✅ "Ada rolled 9. Landed on Maple Ave — rent $12."
- ✅ "Not enough cash. Sell buildings or mortgage to raise $60."
- ❌ "Uh oh! You're broke! 😅"
- ❌ "Invalid move. Action not permitted in current phase."

Errors name the thing that is possible, not the thing that isn't.

---

## 6. How we will test these principles

A principle with no test is a wish. Each of the following is a merge criterion:

1. **Clutter budget test** (visual regression): screenshot the in-game screen in six phases; a
   Playwright assertion counts persistent interactive elements and fails above the budget.
2. **Board visibility test**: for every sheet-open state at 1280×720 and 390×844, assert the board's
   bounding box remains ≥ 40% visible.
3. **No-destructive-automation test**: property-based — with random states and a random turn expiry,
   assert `bankrupt` is never reached without a `DECLARE_BANKRUPTCY` or an explicit liquidation chain
   initiated by the player.
4. **Attribution test**: after any sequence of actions, the sum of all logged money deltas plus
   starting balances equals the current balances (conservation, aside from bank issuance).
5. **Reconnect test**: kill and restart the server mid-game; every client resumes with identical
   state hashes.
6. **Accessibility**: axe-core with zero violations; keyboard-only playthrough of a full game in CI.
