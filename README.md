# PARCEL

**The uncluttered property-trading game for the browser.**

PARCEL is an open-source, self-hostable take on the classic 40-space property-trading game —
the one everybody knows, rebuilt so that it fits on one screen, asks for exactly one decision at a
time, and doesn't look like a spreadsheet with a monopoly board bolted to it.

> **Status: design phase.** This repository currently contains the research, the complete rules
> specification, the board and economy for the original theme, the engine/network/UI specifications,
> and a clickable UI prototype. No production code yet — see the [roadmap](docs/09-roadmap.md).

<p align="center">
  <a href="prototype/">Clickable prototype</a> ·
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

[`prototype/`](prototype/) is a dependency-free, clickable mock of the in-game screen: the real board
data, four players, a phase-aware action dock, property sheets, an action log, an auction, and a
clutter-budget toggle. Serve the repository root and open `/prototype/`:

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
