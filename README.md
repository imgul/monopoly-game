<div align="center">

# PARCEL

**The uncluttered property-trading game for the browser.**

An open-source, self-hostable take on the 40-space property-trading game everyone knows —
rebuilt so it fits on one screen, asks for exactly one decision at a time,
and doesn't look like a spreadsheet with a board bolted to it.

[**Play it**](https://parcel-gilt-sigma.vercel.app) · [Why another one?](docs/01-research-thesis.md) · [Rules spec](docs/04-rules-spec.md) · [Design docs](docs/) · [Prototype](prototype/)

`TypeScript` · `Vanilla DOM` · `Vite` · `0 runtime dependencies` · `160 tests` · `MIT`

</div>

---

## Live

**https://parcel-gilt-sigma.vercel.app** — the current build, deployed from `main`.

There is no server, no account and no database: the whole game runs in your tab. Open it on a
phone, hit **Play**, and you are rolling in about two seconds.

> **Status: playable.** The rules engine is complete and tested, and the browser client plays a real
> game — hotseat, or solo against heuristic bots. Not built yet: networked rooms
> (see [the roadmap](docs/09-roadmap.md)).

---

## Why this exists

Search GitHub for a Monopoly-style web game and you get **792 repositories**. Sort by stars and the
top results are not multiplayer web implementations at all — a 761★ project is an AI-companion game,
a 50★ project is a C terminal clone. Every genuine real-time browser implementation we found sits in
the **0–6 star** range, several with **no licence at all**, and most reproduce the same three
problems: a HUD that shows everything at once, a modal for every decision, and no action log to tell
you what just happened.

The commercial products are no better. The most consistent player complaints are forced camera
angles, menus that cover the board, cryptic icon-only controls, an unreadable turn order, timers too
short to think, and no way to look back at what happened.

PARCEL treats those complaints as the specification. The evidence is in
[docs/01-research-thesis.md](docs/01-research-thesis.md).

---

## What you get

**One primary action.** At every moment the dock shows the single thing you can do now — `Roll`,
`Buy for $120`, `Bid $90`, `End turn`. Everything else is contextual and one tap away.

**The board is the interface.** No permanent sidebars, no stat panels, no forced 3D camera. Four
player chips and a dock — that's the entire persistent HUD.

**The complete rules, without folklore.** Auctions, trades, even building, the bank's 32 houses and
12 hotels, mortgage interest, debt, and both kinds of bankruptcy. House rules are explicit toggles,
not accidents.

**A game that ends.** Last solvent player standing. No round cap, no timer, no mercy rule.

**Bots worth playing.** Heuristic opponents fill the empty seats and drive the balance simulator:
2 players settle in a median of 114 turns, 4 in 156, 6 in 197 — every game by elimination.

**It feels like something.** The dice are real 3D cubes thrown with simulated physics. Coins arc to
the seat that earned them, the board leans in on whatever just happened (capped so you never lose the
map), and the settlement card holds the one fact that mattered long enough to read. See
[the phone](docs/07-ui-spec.md#12-the-phone-making-it-feel-like-a-game-you-hold) and
[game feel](docs/07-ui-spec.md#13-dice-sound-and-effects-the-game-feel-layer).

**Sound is synthesised, not shipped.** There is not a single audio file in this repository: every
clatter, coin and chime is built from oscillators and noise at play time. It costs a few kilobytes
and no third-party assets. One tap mutes it — and muting hides nothing, because every cue has a
visible equivalent. Turn on Reduce Motion and the whole layer becomes an instant state change.

---

## Run it

Requires **Node 20 or newer**. No global installs, no database, no API keys.

```bash
git clone https://github.com/imgul/monopoly-game.git
cd monopoly-game
npm install
npm run dev            # → http://localhost:5173
```

Pick a seat count and a bot preset, then play: **Roll** → buy or decline → build, trade, and end your
turn. `npm run dev` binds to `0.0.0.0`, so a phone on the same network can join by opening your
machine's IP on port 5173.

### Keyboard

| Key | Action |
| --- | --- |
| `Enter` | the dock's primary action — whatever is on the button |
| `R` | roll |
| `B` | buy |
| `A` | auction or decline |
| `C` | use a jail card &nbsp;·&nbsp; `F` pay the fine |
| `T` | trade &nbsp;·&nbsp; `P` portfolio |
| `L` | log &nbsp;·&nbsp; `?` rules &nbsp;·&nbsp; `Esc` close |

The badges painted on the buttons and the keys that work come from the same model, so a key you can
see is a key that works.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server for the client |
| `npm test` | Engine and client suites (Vitest) |
| `npm run typecheck` | Strict `tsc --noEmit` over engine and client |
| `npm run build:client` | Production bundle into `client/dist` |
| `npm run preview` | Serve the production bundle locally |
| `npm run board` | Validate `board/vantage-city.json` against the rules |
| `npm run sim -- --games 24 --players 2,4,6` | Bot-vs-bot balance statistics |

---

## How it's built

Two packages, one boundary that matters:

```
engine/          pure, deterministic rules engine — no DOM, no I/O, no clock
  reduce.ts        the reducer: (state, action, rng) → (state, events)
  board.ts         the 40 spaces as data, validated at load
  bot.ts           heuristic opponents, also used by tests and the simulator
  invariants.ts    checked after every action, in dev and in tests
  hash.ts          state hash for replay and divergence tests

client/          vanilla TypeScript, no framework
  app.ts           the loop: reducer → events → theatre → repaint
  state/           dock model, board layout, focus, session
  ui/              board, dock, dice, camera, overlay, sheets, effects, sound
  styles.css       one stylesheet, design tokens, no CSS framework
```

The engine is a **pure reducer**. It takes a state, an action and a seeded RNG, and returns the next
state plus the events that happened — with no reference to the DOM, the network or the clock. That
one decision buys the whole project:

- **Replay.** A seed plus an action log reproduces any game exactly, so bugs become fixtures.
- **Testing without a browser.** 81 engine tests run in milliseconds, including a 19-test fuzz pass
  that plays thousands of games looking for invariant violations.
- **Bots for free.** A bot is just a function from state to action.
- **A network layer later**, without touching the rules — see
  [docs/06](docs/06-networking-and-realtime.md).

Everything else in the client is presentation: it renders a state and plays a script of events. The
`theatre` queue is what makes a fast bot turn followable — it sequences the dice, the walk, the
effects and the settlement card, and the pacer waits for it.

Read [docs/05-engine-architecture.md](docs/05-engine-architecture.md) for the design.

---

## Tests

```bash
npm test        # 160 passing
```

| Suite | Tests | Covers |
| --- | ---: | --- |
| `engine/test/fuzz.spec.ts` | 19 | thousands of seeded games against every invariant |
| `engine/test/edge-cases.spec.ts` | 28 | bankruptcy to player and bank, mortgage, jail, even building |
| `engine/test/board.spec.ts` | 13 | board validity, group sizes, supply limits |
| `engine/test/rent.spec.ts` | 11 | rent tables, houses, mortgage, multipliers |
| `engine/test/turn.spec.ts` | 10 | doubles, three-doubles jail, movement, salary |
| `client/test/mobile-dom.spec.ts` | 25 | phone dock, dice, effects, the audio gate regression |
| `client/test/dock.spec.ts` | 24 | the dock model: one action, no other seat's decision |
| `client/test/focus.spec.ts` | 11 | camera focus and the board's attention model |
| `client/test/board-dom.spec.ts` | 9 | board rendering, owner chips, group bands |
| `client/test/session.spec.ts` | 6 | save/restore, seats, setup |
| `client/test/app-boot.spec.ts` | 4 | the app boots, plays and survives a full turn |

Both typechecks are strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).

---

## Deploy

The client is a static bundle. The repository ships a [`vercel.json`](vercel.json) that installs with
`npm ci`, builds with `npm run build:client` and serves `client/dist`.

```bash
vercel --prod        # or import the repo at vercel.com/new
```

Any static host works: `npm run build:client` and upload `client/dist`. It is `base: './'`, so it runs
from a subdirectory without rewriting asset URLs. To host it yourself with one Node process, serve
`client/dist` with any static file server — there is nothing else to run.

---

## Design documents

The documents came before the code — research first, then a clickable prototype to fix the look, then
the engine, then the client.

| Doc | What it covers |
| --- | --- |
| [01 · Research & thesis](docs/01-research-thesis.md) | Landscape survey, player complaints, IP posture, the opportunity |
| [02 · Design principles](docs/02-design-principles.md) | The anti-clutter doctrine and a measurable clutter budget |
| [03 · Board & economy](docs/03-board-and-economy.md) | Original 40-space board, prices, rents, 32 cards, tokens, palette |
| [04 · Rules specification](docs/04-rules-spec.md) | Authoritative rules, edge cases, every ambiguity resolved |
| [05 · Engine architecture](docs/05-engine-architecture.md) | Pure deterministic reducer, state machine, invariants, testing |
| [06 · Networking & realtime](docs/06-networking-and-realtime.md) | Authoritative server, protocol, seats, reconnect, timers |
| [07 · UI specification](docs/07-ui-spec.md) | Screen layout, interaction choreography, motion, a11y, responsive |
| [08 · Bots](docs/08-bots.md) | Heuristic opponents, evaluation, auction bidding |
| [09 · Roadmap](docs/09-roadmap.md) | Milestones, test strategy, definition of done |
| [10 · Open questions](docs/10-open-questions.md) | Decisions that need a human |

[`prototype/`](prototype/) is the throwaway clickable mock used to fix the look before any real code
existed: the real board data, four players, a phase-aware action dock, property sheets, an action log,
an auction, and a clutter-budget toggle. It is kept as a visual reference and is superseded by
`client/` for actual play.

```bash
python3 -m http.server 4173 --bind 0.0.0.0
# → http://localhost:4173/prototype/
```

---

## Naming and legal posture

The mechanics of property trading are not copyrightable (`17 USC §102(b)`; the 1935 patent expired
decades ago). The **name "Monopoly"**, the **board art and trade dress**, the **classic street names**
and the **wording of the cards** are trademarks or copyright of Hasbro.

So PARCEL ships an **original theme**: its own city (*Vantage City*), its own 22 districts, its own
card text, its own palette and tokens. It is a game of the same *kind*, not a copy of the same
*product*. This is not legal advice — the reasoning and sources are in
[docs/01](docs/01-research-thesis.md#ip-posture).

PARCEL is not affiliated with, endorsed by, or sponsored by Hasbro.

---

## Contributing

Issues and pull requests are welcome. Before opening one:

```bash
npm test && npm run typecheck && npm run board
```

Keep the boundary honest: rules go in `engine/`, pixels go in `client/`. If a change touches the
rules, add a test that fails without it. If a change touches the interface, keep it inside the
clutter budget in [docs/02](docs/02-design-principles.md) — one primary action, no new permanent
chrome.

---

## Licence

[MIT](LICENSE) for the code and the original board and card content.
