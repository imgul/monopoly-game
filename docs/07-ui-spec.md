# 07 · UI specification

This document is normative for the client. If a component is not described here, it needs a change to
this document before it needs a line of code.

The prototype in [`../prototype/`](../prototype/) is the visual reference for everything below.

**Implementation status.** The client in [`../client/`](../client/) implements §1–§3, §5 and the dock
model in §4 for a **single device** (hotseat and human-vs-bots). Also live: the setup screen, the menu
sheet, the portfolio sheet, the rules sheet, and the log sheet. Not yet built: networked seats (§7),
the rematch screen, and the deferred sheet transitions. Where this document and the code disagree,
**the document wins** and the code is a bug — with the deliberate differences recorded in §4.6.

---

## 1. The screen

```
┌───────────────────────────────────────────────────────────────┐
│  PARCEL            ▲ Ada · $1,240 · 3 sets        [Log] [Menu] │  ← 44 px bar
├───────────────────────────────────────────────────────────────┤
│                                                   ┌─────────┐ │
│                      THE BOARD                    │  DOCK   │ │
│                 (square, min(avail)                │         │ │
│                  never scrolls)                    │  Roll   │ │
│                                                   │         │ │
│                                                   │ Roll the│ │
│                                                   │ dice to │ │
│                                                   │ begin.  │ │
│                                                   └─────────┘ │
├───────────────────────────────────────────────────────────────┤
│  ● Ada  ● Bo  ● Cy  ● Dee        ── players strip (48 px) ──  │
└───────────────────────────────────────────────────────────────┘
```

**Desktop (≥ 1100 px):** board left, a **fixed 320 px dock column** right. Players strip is a vertical
column of 4 chips inside the dock column, above the action area, so the board gets a perfect square.

**Laptop (900–1100 px):** board top-left, dock right at 280 px, players strip horizontal under the
board.

**Tablet portrait (600–900 px):** board on top (full width), dock docked to the **bottom**, players
strip to a 48 px horizontal scroller between them.

**Phone portrait (< 600 px):** board fills the width minus 12 px gutters; players strip is a 40 px
horizontal row; dock is a **bottom sheet** that is 88 px tall when idle (primary action only) and
expands to ≤ 55 vh when a decision is active. Board stays visible above it at all times.

**Phone landscape:** board left, dock right, players strip becomes a 2-column compact list.

Only four things are persistent: **board, dock, players, top bar**. The log is a drawer; everything
else is a sheet.

---

## 2. The top bar (44 px)

| Zone | Content |
| --- | --- |
| Left | Wordmark `PARCEL` (a text logo; clicking it opens the room menu, not the home page — you are in a game). |
| Centre | **Whose turn, in words.** `Ada's turn` / `Your turn` / `Auction` / `Your move — resolve the debt`. This is the single status line (P2, ≤ 35 words). |
| Right | `Log` (with an unread dot) and `Menu`. Nothing destructive here. |

The centre line is the only place the app tells you *what is happening*. It is `aria-live="polite"` and
is the anchor for the entire information hierarchy. It never says "Waiting for player"; it names the
player and the phase in game terms.

---

## 3. The board

- **Square**, orthographic, no perspective, no scenery. 11 × 11 cells: 10 per side plus corners.
  Tiles are 1 × 1, corners 1.4 × 1.4, the centre is a single calm panel with the game title, the round
  counter and a "deck" affordance.
- **Tile anatomy** (edge tiles are rotated to face the centre):

```
┌───────────────┐
│  ███████████  │ ← group colour band (10 px), full width, always on the outboard edge
│               │
│  Ferrow St    │ ← name, 11 px, max 2 lines, ellipsis at 16 chars
│    $60        │ ← price, 10 px, tabular numerals
│  ┌──┐ ┌──┐    │ ← tokens (24 px), stacked, with a cash-delta chip on change
│  └──┘ └──┘    │
│  ▪▪▪·  OQ     │ ← houses as dots, and the group tag (P10 redundancy)
└───────────────┘
```

- **Ownership** is a 3 px inner border in the owner's colour plus a 12 px initial chip in the corner. The
  tile's own colour band is never tinted, because that would destroy the only map of the groups.
- **Mortgaged**: diagonal 45° hatch, group band desaturated to 35%, and a small `M` chip.
- **Chance / Fortune / Civic spaces** carry their deck's icon on a light ground, not a photograph.
- **Selection**: a tile under the pointer or keyboard focus raises 1 px with a 2 px outline, and the
  **rent preview** appears on the token chips of every player that would pay rent there (a single line:
  `Ada would pay $24`). This is the "show the consequence" principle applied to inspection.
- **Tokens** are 24 px single-path silhouettes; co-located tokens tile into a 2 × 3 grid inside a
  44 px zone; a 6th shows `+n`.
- **Cash delta chips** float up 24 px over 600 ms on any balance change: `−$12` in ink, `+$200` in the
  positive tint, both with a 1 px light outline so they read on any tile.
- **Turn indicator**: the current player's token gets a 2 px halo and a slow 2.4 s pulse (disabled under
  reduced motion, replaced by a static halo). No arrow, no glow, no arrow trail.
- **The centre** shows: round number (`Round 7`), the two deck piles with remaining counts, and in the
  corner a small `▲` owner-legend for the four player colours. Nothing else.

### 3.1 Board data flow

`tiles[]` + `players[]` in, DOM out. Every tile is a `<button role="button">` with an accessible name
that includes its full state: `"Ferrow St, Old Quarter, $60, owned by Ada, 2 houses, rent $90"`. The
board is a keyboard-navigable grid (`aria-rowcount` etc.) with arrow-key movement and `Enter` to open
the deed.

---

## 4. The dock

The dock is a **pure function of `legalActions(state, you)` plus the phase**. That is the whole design
rule. It renders, in order:

1. **Context line** — who/what (max 1 line, 11 px, muted).
2. **Body** — the decision itself (title deed strip, bid stepper, trade summary, debt arithmetic…).
3. **Primary action** — one big button (48 px tall, full width, accent).
4. **Secondary actions** — at most two text buttons, separated from the primary by a 1 px rule and
   ≥ 24 px of dead space (P2).

### 4.1 Phase → dock mapping (normative)

| Phase | Context line | Body | Primary | Secondary |
| --- | --- | --- | --- | --- |
| `ROLL` (your turn) | "Your turn · Round 7" | — | **Roll** | *Trade* |
| `ROLL` (in Holding) | "In Holding · attempt 2 of 3" | Three ways out, as a short list | **Roll for doubles** | *Pay $50* · *Use card* |
| `ROLL` (others) | "Ada is thinking" + timer | Their cash, sets, position | *(none — showing a disabled* `Waiting` *is clutter; instead the dock shows a live log tail)* | *Trade* (out of turn) |
| `PURCHASE` | "Land on Ferrow St" | Deed card, compact: rent ladder + "you have $420 → $360" | **Buy for $60** | *Auction it* |
| `PURCHASE` (can't afford) | "You can't cover $60" | Deed, greyed primary explanation | **Auction it** | — |
| `AUCTION` (on the clock) | "Auction · Ferrow St · highest $85 (Ada)" | Stepper: `$90` with − / + and an editable field | **Bid $90** | *Pass* |
| `AUCTION` (waiting your turn) | "Auction · Ferrow St · Ada to bid" | Highest bid and the seats still in, in turn order | — | *Pass* (final) |
| `AUCTION` (spectating) | "Ada leads at $85" | Highest bid, bidders left, timer | — | — |
| `POST_ROLL` | "Your move" | Your sets as compact rows with build buttons; rent-preview if relevant | **End turn** | *Trade* · *Manage* |
| `DEBT` | "You owe Ada $120" | `owed 120 · cash 40 · can raise 180` + a "raise" list with the three best moves | **Pay $120** (disabled until affordable) | *Manage* · *Declare bankruptcy* (danger, isolated) |
| `TURN_END` | "Ada's turn starts in 10s" | — | — | — |
| `GAME_OVER` | "Ada wins" | Final standings, net worth | **Rematch** | *Share result* |

The dock **never** disables its primary action without explaining why in the context line. A disabled
button with no reason is a bug, not a state.

### 4.6 Where the shipped client knowingly differs

Three decisions taken while building, each because the spec's version was worse in a real game:

1. **Auctions are turn-based, and the dock says whose turn it is.** §4.1 originally assumed an
   open-floor auction. In a free-for-all the dock has no natural "waiting" state and, worse, the
   engine cannot bound the bidding: a rival bot with a $1 margin over the standing bid will raise
   forever (measured: 969 bids in one traced game). The rule is now seat-by-seat in turn order — see
   [04 §5](04-rules-spec.md) — and the dock distinguishes *on the clock* from *waiting your turn*.
   A player who is waiting gets **no action**, not a disabled button.
2. **A disabled button carries no action at all.** The portfolio link used to keep `END_TURN` bound
   for the keyboard shortcut, so pressing `r` while the button looked inert ended the turn and got
   "You cannot end the turn now." A disabled control is now actionless, and every shortcut is
   resolved against the same model the visible buttons come from.
3. **Debt shows a way out, never a dead end.** The `DEBT` row above lists *Manage* as secondary; in
   practice a player who is short has to *choose* what to sell, so the shipped dock puts the three
   best raise moves inline (sell hotel → sell house → mortgage the least valuable deed, keeping sets
   intact), with bankruptcy isolated below them. Same rule as everywhere else: no phase may show an
   empty dock.

There is a fourth, smaller one: **bots propose trades.** Without it no sets ever form and games never
end, so the session loop asks the bot for a trade proposal when the human's post-roll dock is up and
the table has no open offer. This is bot behaviour, not UI, but it is visible on screen and is
recorded here so nobody deletes it as dead code.

### 4.2 Bodies

- **Deed strip** (used in purchase, on selection, in trade): a 320 × 132 card-like element with the group
  band, the name, the price, the rent ladder as a 5-row table, the house/hotel costs, the mortgage value,
  and a single legal line. In a sheet it is full width; in the dock it is compressed to name + ladder +
  price.
- **Bid stepper**: `− [ 90 ] +` where the field is a real input (`inputmode=numeric`), the steppers snap to
  the bid history (`+1`, `+5`, `+10`, `+25`, `+50`) and typing is always allowed
  ([complaint #7](01-research-thesis.md#3-what-players-actually-complain-about)). The maximum is your cash;
  beyond it the stepper stops and the field shows a reason.
- **Debt arithmetic**: three labelled numbers in a row, then a short lede: *"Sell 2 houses on Ferrow St
  (+$50) to cover this."* The engine supplies the suggestions; the dock never computes money itself.

---

## 5. Sheets

One sheet at a time, sliding 180 ms from the dock edge, ≤ 40% of the viewport on desktop and ≤ 55 vh on
mobile, with the board still visible and interactive for inspection (but not for actions).

| Sheet | Opened by | Contents |
| --- | --- | --- |
| **Deed** | tapping any tile | Full deed, rent ladder, owner, mortgage state, buildings; contextual actions (`Mortgage`, `Build`, `Unmortgage`) only if legal |
| **Portfolio** | tapping your chip | Your sets + "build here" + mortgage toggles + cash; grouped, not a flat list |
| **Player** | tapping someone's chip | Their cash, sets, mortgage flags, net worth, position; read-only |
| **Trade** | `Trade` anywhere | Two columns (You / Them), each with cash field, property chips, jail-card count; a live "balance" line; `Propose`. Shows each side's offer as a list of chips, never as a form of checkboxes |
| **Incoming trade** | server | Their offer as chips, your side as chips, `Accept` / `Counter` / `Decline`, timer |
| **Log** | `Log` | Filterable list: `All · Money · Cards · Trades · Properties`. Every row: who, what, amount, turn. |
| **Menu** | `Menu` | Rules reference (searchable), options, room code + invite, leave game (guarded), non-affiliation notice |
| **Rules** | menu, or contextual `` on a card | The rule for *the thing you just touched*, plus a link to the full rules |

Never: a sheet containing another sheet. Selecting a property inside the Trade sheet updates the trade
sheet in place.

---

## 6. Interaction choreography

An action produces a *sequence*, paced on the client:

```
tap Roll
  → button becomes a die; server responds with roll + events
  → dice settle (320 ms, real pip faces, no fake suspense)
  → token travels tile by tile (90 ms each, sound per step; 3 sounds maximum then silent)
  → salary chip if START was crossed
  → the event's primary consequence, in the dock (rent/card/deed), with the amount already applied
  → cash delta chip + one log line
```

Rules:

- **Never block the board.** During the sequence the board is visible and inspectable.
- **Never invent an outcome.** The die shows the server's result; the animation is the reveal, not the
  random.
- **Skippable.** Any tap during an animation jumps to the end state (and the log is already written).
- **≤ 2 motion events** per action (P8): token travel and one consequence callout.
- **Sound**: 4 sounds only — die, step, cash, card. Default on, one toggle, no music. Every sound has a
  visual counterpart (P10).

---

## 7. Responsive rules

| Breakpoint | Board | Dock | Players |
| --- | --- | --- | --- |
| ≥ 1100 | square, left, `min(h−96, w−320)` | 320 px column right | vertical chips in dock column |
| 900–1099 | square, left | 280 px column right | horizontal strip under board |
| 600–899 | full width minus 24 | bottom sheet, 88 px idle | 48 px scroller |
| < 600 | full width minus 16 | bottom sheet, 84 px idle | 40 px scroller |
| < 380 or < 640 wide-landscape-short | **compact board**: 7 × 7 mini-map + a list of the 8 tiles nearest each player's position, switchable | bottom sheet | — |

Sizing is done with `clamp()` and **container queries**, never with a CSS `transform: scale()` on the
board (that breaks hit targets and text rendering). Type sizes clamp: `11px → 13px` for tile names,
`13px → 15px` for dock copy, `24px → 28px` for the primary action label.

The compact-board row is **superseded** by §12.2: on a phone the board stays whole and the camera
leans in, which keeps the map rather than replacing it with a list.

**Safe areas**: the dock uses `env(safe-area-inset-bottom)`; heights use `dvh`, not `vh`.

---

## 8. The log (a first-class surface)

The log is the game's receipt and its memory. It is a drawer on the right at ≥ 1100 px (240 px, closed by
default), a bottom sheet below that, and it is **always** the place the answer to "what just happened?"
lives.

Row format: `turn · actor · verb · object · amount`, with the cause in plain words.

```
7  Ada  rolled        4 + 5 = 9
7  Ada  moved         to Maple Ave
7  Ada  paid rent     $24 → Bo
7  Ada  ended turn
8  Bo   drew          Civic: Bank error in your favour (+$200)
8  Bo   bought        Guild Ave for $160
```

- Newest at the bottom, auto-scroll **only** if the user is already at the bottom (never yank the view).
- Filters are sticky per session. `Money` filter shows only cash movements, with a running total per
  player (this doubles as the audit view).
- Right-click / long-press a row → "copy this action" (a shareable one-liner).

---

## 9. Accessibility

- **Keyboard**: `R` roll/end turn, `B` buy, `A` auction/accept, `T` trade, `P` portfolio, `L` log,
  `Esc` close sheet, `Tab` cycles dock actions, arrows move across tiles, `Enter` opens a deed.
  A `?` overlay lists the shortcuts.
- **Focus**: visible 2 px ring at 3:1 against any background; focus is trapped in a sheet while it is
  open and restored to the invoking control on close.
- **Screen reader**: one `aria-live="polite"` region ("status") carrying the centre-line text and one
  `role="log"` for the action log. Every action has a text equivalent. Token positions are announced on
  landing (`"You are on Ferrow St"`).
- **Colour**: group tags (OQ/CS/…), owner initials, hatched mortgages, and house counts as shapes.
- **Contrast**: text ≥ 4.5:1, boundaries ≥ 3:1, verified by a test on the token palette.
- **Reduced motion**: no travel, no pulse, 120 ms crossfades only.
- **Zoom**: to 200% without loss of function; the board switches to the compact representation rather
  than clipping.
- **Sound**: every sound has a visual twin; captions for card text (it is text already).

---

## 10. Design tokens

```css
:root {
  /* Surfaces — warm grey, not white, so the board's colours stay the loudest thing */
  --bg:        #14161a;
  --surface:   #1c2026;
  --surface-2: #242a32;
  --line:      #333a44;
  --ink:       #e9ecf1;
  --ink-muted: #a3adba;   /* 6.1:1 on --surface */
  --ink-faint: #6f7a88;

  /* One accent. Used for: the primary action, the current-turn halo, focus rings. */
  --accent:    #6ea8fe;
  --accent-ink:#0b1220;

  /* Semantic, used sparingly */
  --pos:       #4fbf8b;
  --neg:       #e0715f;
  --warn:      #e0b34f;

  /* Players (chosen for CVD separation, always paired with initials) */
  --p1: #6ea8fe;  --p2: #f2a65a;  --p3: #9ad17a;  --p4: #d78ad1;

  --r-sm: 6px; --r-md: 10px; --r-lg: 14px;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 24px; --sp-6: 32px;

  --fs-xs: 11px; --fs-sm: 13px; --fs-md: 15px; --fs-lg: 20px; --fs-xl: 28px;
  --font: ui-sans-serif, "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace; /* all money */
  --motion-fast: 120ms; --motion-base: 180ms; --motion-travel: 90ms;

  --shadow-sheet: 0 -8px 32px rgb(0 0 0 / .4);
}
```

**Rules for the accent:** it may be used for exactly one thing per screen — *the next action*. If
everything is blue, nothing is. The current-turn halo uses the accent at 35% opacity.

**Light theme** is a token swap with the same names: warm paper `#f7f3ec`, ink `#1d2126`, and the same
accent darkened to `#2f6fe0` for contrast. The board's group colours are identical in both themes
because they encode information.

---

## 11. Motion catalogue

| Event | Duration | Easing | Reduced motion |
| --- | --- | --- | --- |
| Token step | 60–130 ms/tile (shorter paths are slower, capped at 900 ms total) | `cubic-bezier(.34,1.3,.64,1)` | instant |
| Dice tumble → settle | 420 ms, faces change every 70 ms | linear tumble, then the engine's faces | instant |
| Board camera lean | 320 ms | `cubic-bezier(.2,.7,.2,1)` | instant |
| Landed-tile pulse | 700 ms, once | `ease-out` | skipped |
| Sheet in/out | 180 ms | `cubic-bezier(.2,.8,.2,1)` | 120 ms fade |
| Cash chip float | 600 ms | `ease-out` | static chip for 1.2 s |
| Turn halo pulse | 2.4 s | `ease-in-out` | static |
| Log row enter | 140 ms | fade + 4 px translate | fade |
| Card flip | 260 ms | `ease-out` | fade |

No screen shake, no confetti except on `GAME_OVER`, no particle effects, no sound on hover.

---

## 12. The phone: making it feel like a game you hold

A desktop browser can render the whole board and be done with it. A phone cannot: at 390 px wide with
the dock showing, a tile is **34 px** and a name set to fit it is **6 px** — precisely the "unreadable
board state" that [docs/01](01-research-thesis.md) found in every commercial review. The phone design
is therefore not a smaller desktop. It is four decisions.

### 12.1 The roll is an event

The engine decides the dice (`state.roll`, and a `ROLL` event carrying the text); the client only
performs it. That ordering is load-bearing: **the tumble is a lie about timing, never about numbers.**
The faces spin for ~420 ms and always settle on the pair the engine already committed to, so a player
can never be shown a six that lands as a three.

- **Dice sit in the centre of the board**, where the eye already is and where the screen currently says
  nothing. Pips are laid out on a 3 × 3 grid, so a face reads at a glance rather than as a numeral.
- **Doubles get their own beat** — the faces take an accent rim and an `again` flag, because doubles
  mean a second roll and the game should say so without a line of text.
- **The token walks** the exact `path` the engine emitted for the `MOVE` event, hopping tile to tile at
  60–130 ms per hop (shorter paths hop slower). The travelling token is a *copy*: the original is
  re-parented once, at the end, rather than re-rendered eight times.
- **The landed tile pulses** once (700 ms, one rim of accent light), then settles.
- **A short haptic tick** fires on landing where the platform supports it. It is a garnish: nothing
  depends on it, and it is absent on iOS Safari and desktop.

`prefers-reduced-motion` collapses all of it to an instant state change — the dice appear on their
faces, the token is simply at its destination, the pulse is skipped.

### 12.2 The camera: the board follows the action

The board is a **map you are standing on**, not a diagram you study. It fits the screen whenever nothing
is happening, and leans in on the tile that just mattered:

| Situation | Camera |
| --- | --- |
| Your turn, nothing landed | your own token |
| A bot's turn | that bot's token, so you watch its piece move |
| A tile was just landed on | that tile (outranks both) |
| Auction, trade, debt | holds the viewer's own position |

- The lean-in is capped so a tile clears **56 px** but never exceeds **2.4×**; beyond that a phone shows
  one tile and loses the map that makes a board legible in the first place.
- It **never shows empty space**: `clampCamera` pins the board to its window, so the edge of the board
  behaves like the edge of a map rather than a bug. Corners cannot be centred for this reason — an edge
  tile is centred only on its free axis.
- It is **320 ms** and `ease`-damped, and it stands still under `prefers-reduced-motion` (the transform
  becomes instant).
- **It only runs below 900 px.** Above that the whole board fits, so the camera is disabled in CSS as
  well as in code — two independent guards against a desktop board drifting.
- A finger on the board stops re-centring: a drag means "I am looking at something else".
- **Not a `scale()` on the tile labels.** The board is inside a real scroll viewport, and the transform
  is applied to the board element with `transform-origin: 0 0`; hit targets stay where the eye sees them.

The arithmetic lives in `client/src/state/focus.ts` — pure, so the camera is tested against exact
numbers instead of against a browser that jsdom does not have.

### 12.3 The dock is a thumb, not a toolbar

- It is a **sheet with a grip**, 46 dvh at most, rounded top corners, a soft cast shadow: it reads as
  something you can push down.
- It has a **real collapse control** (`.dock-handle`, a 20 px button across the top, `aria-expanded`)
  rather than a drag gesture alone, because a drag is invisible to a switch, a screen reader, and half
  of everyone's first try. Collapsed ("peeking") keeps the context line and the primary action and hides
  the rest; the board keeps the height.
- **The primary is 56 px tall** and carries a soft accent glow; every other target is ≥ 44 px.
- **Key badges are hidden** on touch. A shortcut hint on a phone is a promise the platform cannot keep.
- **16 px inputs**, so iOS does not zoom the page when a name field is focused.

### 12.4 The small screen loses information on purpose

A 34 px tile cannot hold a name, a price and a group colour at once. Trying is how boards become
unreadable. On a phone, a tile shows:

| Kept | Dropped (available in the dock line, the deed sheet, and the tile's accessible name) |
| --- | --- |
| The name, at ~2.1 cqw (7.7 px at rest, ~12.7 px zoomed in) | the price |
| The group colour band, widened to 12 px | the group tag (`MW`) |
| Owner chip, mortgage mark, houses and hotels, tokens | the card-count tagline |
| Corner icons | the corner sub-line |

Nothing is actually lost: the tile's `aria-label` still states name, neighbourhood and price, and the
dock's context line always names the tile being decided about ("You landed on Spice Row — $140 to buy
it"). The screen reader gets the complete board; the eye gets what fits.

### 12.5 What a phone still cannot verify from here

There is no layout engine in this environment: `jsdom` reports zero-size rectangles, and no headless
browser could be installed. So the camera, the dice and the dock are tested for **structure and
arithmetic** — that a tile resolves to a camera that keeps it on screen, that the dice settle on the
engine's numbers, that the handle is a real button with `aria-expanded`, that peeking never hides the
primary. The visual result needs a real device, and the checks to run are in §12.6.

### 12.6 The phone check-list (for a human with a phone)

1. 390 × 844, portrait: the whole board is visible, no horizontal scroll, the dock's primary reachable
   with the right thumb.
2. Roll: dice tumble, settle on the numbers the status line reports, the token hops, the camera leans in
   on the landing, the tile pulses.
3. Tilt to landscape: the board goes left, the dock right, the camera stops (the board fits).
4. Collapse the dock with the handle: the board grows, the primary stays.
5. Turn on Reduce Motion in the OS: no tumble, no hop — the state changes instantly.
6. VoiceOver/TalkBack: every tile announces its full condition; the handle announces "Show or hide the
   extra actions, expanded/collapsed".

---

## 13. Dice, sound and effects: the "game feel" layer

The rule that governs this whole section, stated once: **every effect is decoration over a fact the
engine already decided, and no effect may carry information that exists nowhere else.** Mute the game
and switch on Reduce Motion and nothing is hidden — the log, the status line and the board carry
everything. That is what lets the effects be lavish where they appear.

### 13.1 The 3D dice

Real geometry: a `preserve-3d` box with six faces, each carrying one pip layout, `perspective` set on
the tray (never on the board, which the camera transforms). The throw is simulated rather than
keyframed — launch impulse, gravity, a bounce coefficient, angular damping, and a settle threshold —
because a keyframe looks like a keyframe.

The settle is the interesting part. When the simulation runs out of energy the die *clicks* onto the
nearest whole-turn orientation that shows its face: `rotateX(target + 360n)`, so it appears to have
happened to stop there rather than snapping from an arbitrary angle. The faces are read from the
engine; the animation never invents a result.

**Timing inversion** (from Monopoly Go's design lead, who spent months on this): the *turn* should last
roughly the same time whatever you roll. So `settleTime(total)` runs one way and `walkTime(total)` the
other:

| Roll | Dice settle | Token walk | Teeter |
| --- | --- | --- | --- |
| 2 | ~980 ms | ~370 ms | yes — it wobbles before giving up |
| 6 | ~810 ms | ~600 ms | no |
| 10 | ~640 ms | ~820 ms | no |
| 12 | ~560 ms | ~930 ms | no |

A low roll gets a long, doubting tumble because the token only has two tiles to walk; a high roll lands
fast and the token sets off early, because there is a long way to go. The pair sums to ~1350 ms within
a beat either way.

### 13.2 Sound, synthesised

There are **no audio files in this repository.** Every cue is built at play time from oscillators and
one second of white noise — a scatter of filtered noise bursts for dice on cardboard, two triangle
notes for money in, the same interval falling for money out, a papery high-pass snap for a deed. This
is not puritanism: it is the only way a project with a "no third-party assets" constraint can have
sound at all, and it keeps the whole kit at a few kilobytes instead of a megabyte of mp3.

- **Nothing plays before a gesture.** The `AudioContext` is created on the first pointer or key event.
- **A real switch, remembered.** Menu → `Sound on/off`, persisted in `localStorage`.
- **Cues are chosen per event**, in engine order: `dice`, `hop`, `land`, `cash`, `pay`, `buy`, `build`,
  `card`, `auction`, `pass`, `turn`, `win`, `error`.

### 13.3 Effects, and where they are allowed

| Moment | Effect | Why only there |
| --- | --- | --- |
| A roll | dice tumble, flash on a 10+ | the one thing every player watches |
| Token travel | hop, camera follow, landing pulse | orientation: where am I now |
| Money moving | coins arc tile → chip (or chip → tile), amount chip on the tile | the single most important number |
| Buying, trading | small confetti over the seat | a thing changed hands |
| Paying rent | a soft board shake, longer haptic | it should be felt, not just read |
| Game over | 40-bit confetti burst, rising arpeggio, a three-part haptic | once a game |

Effects are appended to a fixed-position layer and removed when done; nothing in the game state depends
on one having run. `MAX_PARTICLES` is 40 and confetti is capped below that per burst — this game's
audience found the commercial products too busy, so the restraint is the feature.

Effects are **absolute no-ops** with `prefers-reduced-motion`, when the document has no layout (jsdom),
or when Web Audio is missing. That is tested, not assumed.

### 13.4 The board's visual language

The board is a **printed object** and the interface is not. Tiles read as cards: a pale paper face, a
saturated band across the header, black hairline rules, uppercase names, prices in a mono face. The
field behind them is a pale green with a soft vignette, the centre panel is the same paper with the
town name and the dice on it. The dock, the sheets and the top bar keep the app's own surfaces —
a game board sitting inside a clean interface, rather than the whole screen pretending to be a box.

Consequence worth naming: on a light board, the tile text must be dark **regardless of the user's
colour scheme**, so every colour inside the board is stated explicitly rather than inherited from the
dark-mode tokens. Ownership, mortgage and buildings are still encoded three ways (colour, shape, text)
so the board survives colour blindness.

---

## 14. What the first real screenshots taught us

The layer above was built and tested without ever being seen. When it was finally seen, five things
were wrong — and every one of them was a *plumbing* bug, not a taste problem. Recording them because
each has a test now.

| Symptom on screen | Actual cause | Fix |
| --- | --- | --- |
| The dock is a tall empty column with one button stranded at the bottom | `.dock-actions { margin-top: auto }` on a flex column with nothing else in it | the panel now has a header, a **story feed** of what just happened, and the controls at the bottom |
| A purchase showed no confetti and no number | `cueAll()` started with `if (!soundEnabled()) return;` — so **every visual effect was gated behind the audio switch**, and with no `AudioContext` (or a muted game) nothing visual ever fired | effects are no longer gated on sound; `play()` alone no-ops when muted |
| The floating label read `undefined` | `PURCHASE` carries the deed, not the price; the amount lives on the sibling `CASH` event | the cue reads the `CASH` event's amount |
| The dice were one small die, misaligned behind the town name | a typo'd hex colour in the pip gradient, `position: absolute` on dice inside a non-centred flex tray, and the tray inside a `gap` column above a 28px brand | tray is a centred flex row with its own `perspective`, dice are `relative` at rest and absolute only while thrown, and the centre is a flex column with the dice as the subject |
| The token teleported | it did move — as a 9–17px dot, which is not followable | pawns are 14–26px with a shadow, the walk arcs (lift mid-step), and the camera follows |
| Bots flashed past | 420–940 ms per bot action, no pause for consequences | 950–1500 ms, **plus a settlement card** that holds the screen for ~1.15 s with the one fact that mattered |

The settlement card is the piece that makes a fast game followable without making it slow: a card
("Ada pays Dee $625 rent") appears over the middle of the board, the pacer waits for it, and the story
feed keeps the last six lines in the dock for anyone who looked away. It is additive — it never blocks
a click and never takes focus.

**Sound** had a separate plumbing bug: `play()` returned early unless `ctx.state === 'running'`, but
`resume()` is asynchronous, so the first cue after a gesture was always dropped. Cues now resume the
context and retry.

---

## 14b. What the *second* screenshot round taught us

After the table above was fixed, the game genuinely worked — and three more defects were still visible.
These are worse in kind than the first five: the first five were things that never ran, these are things
that ran and produced *confidently wrong pixels*. Both traps are worth remembering.

| Symptom on screen | Actual cause | Fix |
| --- | --- | --- |
| The two dice drifted to opposite corners of the tray instead of resting as a pair | the landing transforms were written in `cqw`. Inside the board that unit resolves against the **board container** (880px), not the 340px tray the dice live in, so a simulated `17cqw` became ~150px | `unit()` measures the actual die (fallback 42px) and the physics is expressed in **die-diameters**, not container units. Rest is a symmetric `±0.62` slot |
| Left and right column names clipped to "CANAL L…" | `.tile.owned` drew its ownership edge with an **inset `box-shadow`**, which shrinks the content box on *both* sides — a 30px-wide side tile lost ~6px of text width | ownership is an `outline` with `outline-offset: -2px` (paints outside the content box), and side-column names, prices and taglines are set `writing-mode: vertical-rl` (left column rotated 180°) |
| The settlement card said "$0" and vanished in about a quarter of a second | `PURCHASE` / `AUCTION_WON` carry the *deed*, not the price — the amount is on the sibling `CASH` event, so the card had nothing to print; and the dwell was a fixed short constant | purchase/auction copy reads the sibling `CASH` amount; dwell is **adaptive** — `950 + 14 per character`, capped at 1600ms, halved when the same title repeats back to back (so a run of salary cards does not drone) |

Rendering a `$0` is worse than rendering no number at all. Where an event is a *bundle* (deed + money +
position), the presenter reads the whole bundle, not the event that happens to carry the title.

---

## 15. Empty, loading, error and edge states (copy + behaviour)

| State | What the user sees |
| --- | --- |
| Cold server (free host waking) | Centre of the board: "Waking the table… ~30 s". Progress dots. No spinner that lies. |
| Reconnecting | Frozen board, banner in top bar: "Reconnecting · your game is safe". Never a modal. |
| Room not found | "That room has closed. Ask the host for a new invite." |
| You are eliminated | Board stays, dock becomes a spectator card: "You're out. Ada and Bo are still playing." + Log stays live. |
| Your turn expired twice | One quiet log line, and the dock says "Turn skipped — you'll get the next one." No shaming. |
| Bank has no houses | Build buttons show a reason: "The bank has no houses left — 32 in play." |
| Bid above cash | Field clamps with inline text: "You can bid up to $240." |
| Illegal action (server NACK) | The dock replaces its body with the reason in plain words and a single `OK`; the state is re-synced. |
| Game over | Standings descending by net worth, with the arithmetic shown; `Rematch` (same seats) and `Share result` (a text summary, no account). |
| Network totally gone | A single static message and a `Reload` button. No infinite spinners. |

---

## 16. Component inventory (the whole product)

`TopBar` · `Board` · `Tile` · `Token` · `CashChip` · `Dock` · `PrimaryAction` · `DeedStrip` · `BidStepper`
· `TradeBuilder` · `TradeOffer` · `DebtPanel` · `Sheet` · `PlayersStrip` · `PlayerChip` · `LogDrawer`
· `LogRow` · `RulesSheet` · `MenuSheet` · `Lobby` · `Standings` · `Toast` · `StatusRegion`

23 components. If a feature needs a 24th, it needs a paragraph in this document first.
