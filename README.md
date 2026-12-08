# PARCEL

**The uncluttered property-trading game for the browser.**

PARCEL is an open-source, self-hostable take on the classic 40-space property-trading game —
the one everybody knows, rebuilt so that it fits on one screen, asks for exactly one decision at a
time, and doesn't look like a spreadsheet with a monopoly board bolted to it.

> **Status: playable locally.** The rules engine is complete and tested, and the browser client plays a
> real game — hotseat, or solo against bots. Not built yet: networked rooms (see
> [the roadmap](docs/09-roadmap.md#11-where-the-build-actually-is)).

<p align="center">
  <a href="#run-it">Run it</a> ·
  <a href="prototype/">Prototype</a> ·
  <a href="docs/">Design documents</a> ·
  <a href="docs/01-research-thesis.md">Why another one?</a> ·
  <a href="docs/04-rules-spec.md">Rules spec</a>
</p>

---

## The pitch in four lines

1. **One primary action.** At every moment the dock shows the single thing you can do now
   (`Roll`, `Buy for $60`, `Bid $90`, `End turn`). Everything else is contextual and one tap away.
2. **The board is the interface.** No permanent sidebars, no stat panels, no 3D camera. Four player
   chips and a dock — that's the entire persistent HUD.
3. **Complete rules, no folklore.** Auctions, trades, even building, the bank's 32 houses and
   12 hotels, mortgage interest, debt and bankruptcy to a player or to the bank — all implemented and
   all *tested*, with house rules as explicit toggles rather than accidents.
4. **Yours.** MIT licensed, one Node process, no database required, deploys to a $0 host or a LAN box.

## Run it

Requires Node 20 or newer. No global installs, no database, no API keys.

```bash
npm install
npm run dev            # → http://localhost:5173
```

`npm run dev` starts the client with Vite. Pick a seat count and a bot preset on the setup screen,
then play: **Roll** → buy or decline → build, trade, and end your turn.

Keyboard: **Enter** takes the dock's primary action (Roll, Buy, Bid, Pay, End turn — whatever is on
the button), and each button shows its own key badge (`B` buy, `A` auction, `R` roll, …). `T` trade,
`P` properties, `L` log, `?` rules, `Esc` closes a sheet. The badges and the keys come from the same
model, so a key that is painted on a button always works.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Engine and client test suites (Vitest) |
| `npm run typecheck` | Strict `tsc --noEmit` over the engine and the client |
| `npm run board` | Validate `board/vantage-city.json` against the rules |
| `npm run sim -- --games 24 --players 2,4,6` | Play games bot-vs-bot and print balance statistics |
| `npm run build:client` | Production bundle into `client/dist` |

**What is in the box:** the full rule set — mandatory auction on decline, trades, even building, the
bank's 32 houses and 12 hotels, mortgage with interest, debt and both kinds of bankruptcy — plus
deterministic replay, an invariant check after every action, and bots to fill the empty seats.

**On a phone** it is designed as a game you hold, not a small desktop: the dice are real 3D cubes
thrown with simulated physics — and with the *timing inversion* Monopoly Go needed months to discover,
where a 2 gets a long teetering settle and a 12 lands fast so the token can set off early. Your token
hops tile to tile along the path it actually travelled, coins arc to the seat that earned them, the
board leans in on whatever just happened (capped so you never lose the map), and it clicks, clatters
and rings. The dock is a sheet with a grip you can push down to give the board more room.

**Sound is synthesised, not shipped.** There is not a single audio file in this repository: every
clatter, coin and chime is built from oscillators and noise at play time, so it costs a few kilobytes
and no third-party assets. It is one tap to mute in the menu, and muting hides nothing — every cue has
a visible equivalent. Turn on Reduce Motion and the whole layer becomes an instant state change.

See [docs/07 §12](docs/07-ui-spec.md#12-the-phone-making-it-feel-like-a-game-you-hold) and
[§13](docs/07-ui-spec.md#13-dice-sound-and-effects-the-game-feel-layer).

**What is not:** online play. Everything runs in one browser tab; there is no server, no accounts and
no persistence yet. The engine is a pure reducer precisely so that a networked layer can be added
without touching the rules.

## Why this exists

Search GitHub for a Monopoly-style web game and you get **792 repositories**. Sort by stars and the
top results are not multiplayer web implementations at all — a 761★ project is an AI-companion game,
a 50★ project is a C terminal clone. Every genuine real-time browser implementation we found sits in
the **0–6 star** range, several with **no licence at all**, and most reproduce the same three
problems: a HUD that shows everything at once, a modal for every decision, and no action log to tell
you what just happened. The commercial products are no better: the most consistent player complaints
are forced camera angles, menus that cover the board, cryptic icon-only controls, an unreadable turn
order, timers too short to think, and no way to look back at what happened.

PARCEL treats those complaints as the specification. Read
[docs/01-research-thesis.md](docs/01-research-thesis.md) for the evidence.

## Documents

| Doc | What it covers |
| --- | --- |
| [01 · Research & thesis](docs/01-research-thesis.md) | Landscape survey, player complaints, IP posture, the opportunity |
| [02 · Design principles](docs/02-design-principles.md) | The anti-clutter doctrine and a measurable clutter budget |
| [03 · Board & economy](docs/03-board-and-economy.md) | Original 40-space board, prices, rents, 32 cards, tokens, palette |
| [04 · Rules specification](docs/04-rules-spec.md) | Authoritative rules, edge cases, and every ambiguity resolved |
| [05 · Engine architecture](docs/05-engine-architecture.md) | Pure deterministic reducer, state machine, invariants, testing |
| [06 · Networking & realtime](docs/06-networking-and-realtime.md) | Authoritative server, protocol, seats, reconnect, timers |
| [07 · UI specification](docs/07-ui-spec.md) | Screen layout, interaction choreography, motion, a11y, responsive |
| [08 · Bots](docs/08-bots.md) | Heuristic opponents, evaluation, auction bidding |
| [09 · Roadmap](docs/09-roadmap.md) | Milestones, test strategy, definition of done, contribution guide |
| [10 · Open questions](docs/10-open-questions.md) | Decisions that need a human |

## Prototype

[`prototype/`](prototype/) is the throwaway clickable mock that was used to fix the look before any
real code existed: the real board data, four players, a phase-aware action dock, property sheets, an
action log, an auction, and a clutter-budget toggle. It is kept as a visual reference for
[docs/07](docs/07-ui-spec.md) and is superseded by `client/` for actual play. Serve the repository
root and open `/prototype/`:

```bash
python3 -m http.server 4173 --bind 0.0.0.0
# → http://localhost:4173/prototype/
```

## Naming and legal posture

The game mechanics of property trading are not copyrightable (`17 USC §102(b)`; the 1935 patent
expired decades ago). The **name "Monopoly"**, the **board art and trade dress**, the **classic street
names**, and the **wording of the cards** are trademarks/copyright of Hasbro.

So PARCEL ships an **original theme**: its own city, its own 22 districts, its own card text, its own
palette and tokens. It is a game of the same *kind*, not a copy of the same *product*. The README and
in-game footer will carry a non-affiliation notice. This is not legal advice; see
[docs/01](docs/01-research-thesis.md#ip-posture) for the reasoning and the sources.

## Licence

[MIT](LICENSE) for the code and the original board/card content.
