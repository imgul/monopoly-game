# 01 · Research & thesis

*Snapshot taken 7 December 2026. Repository metrics come from the GitHub REST API
(`/search/repositories`, `/repos/{owner}/{repo}`) at the time of writing; treat star counts as a
signal of community draw, not a measure of quality.*

---

## 1. The question

Property-trading board games are one of the most-played tabletop games in the world, and the digital
versions that exist are either **commercial and heavy** (3D cities, camera angles, unlock animations,
consoles-first menus) or **hobby projects that stop at "it works on my machine"** (no reconnect, no
tests, no licence, no mobile layout).

We wanted to know whether there is a real gap for an *open-source web* version that is **simpler than
the commerce and more finished than the hobby projects**. This document is the evidence that the gap
exists, and the design consequences we drew from it.

---

## 2. The open-source landscape, measured

### 2.1 Quantity is high, quality density is low

A GitHub repository search for *monopoly board game* returns **792 repositories**. Sorted by stars,
the shape of the field is revealing:

| Repo | Stars | Licence | What it actually is |
| --- | ---: | --- | --- |
| `RennAkira/spicy-monopoly` | 761 | NOASSERTION | A two-player 18+ AI-companion game. Not a web rules implementation. |
| `Mitul-Joby/Monopoly` | 50 | GPL-3.0 | A terminal clone **in C**. |
| `kbennett2000/lan-games` | 28 | MIT | A multi-game LAN platform (8 games) — closest in engineering quality, but LAN-first and account-gated. |
| `pmpailis/rl-monopoly` | 19 | none | A reinforcement-learning environment, not a playable client. |
| `sappyscooper/monopoly-tracker-web` | 14 | MIT | A **score tracker** for tabletop play — a PWA, not the game. |

Then the drop-off. The repositories that *are* genuine real-time browser implementations —
`geea-develop/monopoly` (Next.js + Socket.IO), `jeremy341/Poorup` (6★, MIT, authoritative server),
`peter-w07/Monopoly` (persistent games, 2D/3D renderers), `jesujo5/monopoly`, `Wandererre/monopoly`,
`NV24170/MONOPOLY`, `aljasonch/monopoly`, `ArryCd/polypoly` (P2P, no backend) — sit between
**0 and 6 stars**. Several carry **no licence at all**, which means, formally, all rights reserved.

**Reading:** the demand is visible in the 792 hits; the *durable, adoptable, licensed, well-designed*
artefact is missing. Every single one of those projects is somebody's weekend; almost none is a
project you could depend on for a game night with six people across three devices.

### 2.2 What the existing OSS projects get right (and we should copy)

Reading their READMEs and issue lists, the strongest of them converge on architecture that is worth
adopting wholesale rather than reinventing:

- **An authoritative server.** `Poorup`, `peter-w07/Monopoly`, `jesujo5/monopoly` and
  `geea-develop/monopoly` all keep settlement on the server and push state to clients. The two
  projects that let the host's browser be the referee (`ArryCd/polypoly`, `Rahul-07-code/MyMonopoly`)
  both have to warn users that "the host must keep the tab open" and that a modified client could
  cheat. *We adopt the authoritative server, and make the engine pure so it can also run in the
  browser for hotseat and for tests.*
- **Seats, not accounts.** `jesujo5/monopoly` and `peter-w07/Monopoly` both hand out a private random
  seat token stored in the browser, so a refresh resumes your seat and your money. No signup. This is
  exactly right for a party game and it is cheap to implement.
- **A limited, honest feature set.** The best READMEs are the ones that *advertise what is not built*
  ("no accounts, no saved history, no spectator mode"). Trust is a feature.
- **Permutation/determinism tests.** `peter-w07/Monopoly` advertises 292 tests and bot simulations
  ("150/150 games finish"), which is the difference between a toy and a game people can finish.
- **Deploy in one process.** Express + Socket.IO serving the built client, so there is no CORS to
  fight and one URL to share. `Poorup` and `peter-w07/Monopoly` both do this.

### 2.3 What they consistently get wrong (and we must not)

1. **State lives in RAM and vanishes on restart.** Four of the projects explicitly document that a
   host sleep/restart clears every active game. Our answer: snapshot the room to disk on every
   settled action, and let the engine replay from an action log (see [06](06-networking-and-realtime.md)).
2. **No reconnect story, or a fragile one.** Where reconnect exists it is usually tab-scoped.
3. **Bots as an afterthought** — often missing, or unable to finish a game.
4. **Rules drift.** Several implementations skip auctions or force-buy house rules by default; the
   interesting ones document the deviation, the rest just diverge from the rulebook silently.
5. **UI is the last 10% of the effort.** Board often rendered as a grid of divs, dashboards stacked
   around it, one modal per decision.

---

## 3. What players actually complain about

The commercial digital versions are a useful negative specification because their reviews are dense
with the same complaints. Aggregating App Store/console reviews, Reddit threads and review sites:

| # | Complaint (verbatim or near-verbatim) | Design consequence for PARCEL |
| --- | --- | --- |
| 1 | "Menus take up the entire screen while I would much rather see the board." | **Never full-screen modals.** Decisions happen on a docked sheet ≤ 40% of the viewport, board stays visible. |
| 2 | "The board somehow seems cluttered and chaotic and it's difficult to understand what's happening at a glance." | **Clutter budget** ([02](02-design-principles.md)): ≤ 5 persistent information zones; tokens carry value chips, not stat panels. |
| 3 | "Can't view players' cards or board details until it's my turn." | **Everything is always inspectable.** Any tile, any player, at any time — read-only. |
| 4 | "Camera angles forced and not very useful." | **2D only.** Orthographic top-down board. No camera ever moves. |
| 5 | "Turn timer WAY too short… auto-sell if you run out of time ruins games." | **Generous, configurable timers; never auto-liquidate.** Expiry = "time bank" extension, then a *skip*, never an asset sale. |
| 6 | "No game action log to go back and view actions." | **Action log is a first-class surface**, filterable, with every money movement attributable. |
| 7 | "In trades and auctions no option to put specific amounts… just increments of 10." | **Type any amount.** Slider + numeric field, no forced increments. |
| 8 | "No plain board option without a city in the centre." | **The board is the product.** No scenery, no skin store. |
| 9 | "Settings button is too close to the corner where it can be accidentally clicked." | **Destructive/irreversible actions are never adjacent to navigation.** Dock separates them by a rule. |
| 10 | "Rules are improper. Can only build and unmortgage on your turn." | **Follow the rulebook exactly** — trades, building and mortgage are legal outside your turn, subject to the rulebook's actual constraints. |
| 11 | "It's extremely easy to flip the board over instead of simply ending your turn." | **Primary action is the largest, most isolated target on screen**; `End turn` is never adjacent to `Leave game`. |
| 12 | "The game crashed and there is no save state; you just lose the game." | **Persist and resume.** A 90-minute game must never be lost to a deploy. |

Two meta-observations:

- **Complaints are about *cognition*, not features.** People are not asking for more game; they are
  asking for the same game with less competing for attention. This is the classic finding in game-UI
  research: information should be hierarchically arranged by *when it is needed*, not by *what exists*
  (progressive disclosure; visibility of system status). See
  [NN/g-style heuristics applied to games](https://note.com/tsuki_nowa/n/n1af647955617?hl=en) and
  [Game UI Design](https://www.abratabia.com/game-ui-design/).
- **Carelessness reads as contempt.** "Auto-sell your assets because you were thinking" is the single
  most damaging kind of bug in a game about money. Our engine will make destructive automation
  impossible by construction — there is no code path that liquidates without a player decision.

---

## 4. The rules problem: folklore vs. rulebook

The rules are widely *misremembered*. Things players believe that are **not** in the rulebook:

| Folk rule | Actual rule |
| --- | --- |
| Money on Free Parking goes to whoever lands on it. | No. Free Parking does nothing (a common house rule, sometimes a tax pot). |
| You get $400 for landing on GO. | No. $200 for passing or landing. |
| Rent must be paid automatically. | The rulebook says the owner must *ask*; digital versions auto-collect, which we do too, but we log it so it is legible. |
| You can decline a property and it stays unowned. | No. It **must** go to auction. This is the most-violated rule in digital implementations. |
| Double rent applies even if one property is mortgaged. | True — and most implementations get it wrong the other way. |
| You must own a full set to build. | True, plus the **even-build** rule, the bank's **32 houses / 12 hotels**, and no building while any set member is mortgaged. |
| Jail is a dead turn. | You can still trade, collect rent, buy/sell buildings and bid in auctions. |
| You can only build on your turn. | You may build/trade/mortgage at essentially any time, per the rulebook. |

The authoritative sources we reconciled (they disagree in places, which is precisely why this needs a
written spec):

- Wikibooks, *Monopoly/Official Rules* — the cleanest mechanical summary.
- Hasbro US *Monopoly Classic* rulebook (G0009, 2025 revision) as reported by MonopolyClub's
  [complete rules](https://monopolyclub.com/rules/classic/how-to-play-monopoly) — the current
  baseline, including the removal of the 10% handover interest in the 2025 edition.
- The original [Hasbro rules PDF](https://www.hasbro.com/common/documents/430e4f3f6bfd10148a8ef35124427085/D5C8066F50569047F5B2DB5AC4D7923B.pdf)
  and the [Monopoly Wiki rules page](https://monopoly.fandom.com/wiki/Monopoly_Rules) for the older
  10%-interest variant.
- [The Play Manual](https://www.theplaymanual.com/board-games/monopoly/) for the auction floor ($10),
  bank inventory limits, and the three-strikes jail rule.

Every ambiguity we found is resolved *explicitly* in [04 · Rules specification](04-rules-spec.md),
with the baseline edition named and edition-specific variants exposed as options.

---

## 5. IP posture

Summary of the sources at the bottom of this section:

- **Mechanics are not protected.** Game rules, systems and processes fall outside copyright
  (`17 USC §102(b)`); *Baker v. Selden*). The 1935 Parker Brothers patent expired decades ago. This is
  why the market is full of `-opoly` games that Hasbro does not and cannot stop.
- **Expression is protected.** Board artwork, the distinctive trade dress (GO/Jail/Free Parking
  treatments, the Chance/Community Chest card backs, the money layout, Mr. Monopoly), the *wording*
  of rules and cards, and specific property names.
- **"Monopoly" is a live trademark** (Hasbro/Parker Brothers) and is additionally a famous mark, so
  dilution and blurring apply — a name evoking it closely is risky even if the game itself is legal.
- The 1983 *Anti-Monopoly* ruling that the mark had become generic was effectively reversed by
  Congress in 1984. Do not rely on it.
- Non-commercial distribution is not a defence.
- A clear, visible non-affiliation statement helps but is not a licence.

**Decision.** PARCEL ships an original theme — its own city, districts, card text, palette, tokens —
and an explicit non-affiliation notice in the README and in-game footer. The board is a JSON file, so
users who want to play with their own city can do so; we will not ship protected names.

Sources: [ABA, *Not Playing Around: Board Games and IP Law*](https://www.americanbar.org/groups/intellectual_property_law/resources/landslide/archive/not-playing-around-board-games-intellectual-property-law/),
[Law StackExchange on Monopoly copyright/trademark](https://law.stackexchange.com/questions/18776/is-monopoly-protected-by-copyright-trademark),
[History of Monopoly (Wikipedia)](https://en.wikipedia.org/wiki/History_of_Monopoly),
[Board & Card Games SE](https://boardgames.stackexchange.com/questions/4297/can-i-create-my-own-version-of-monopoly-and-distribute-it).
*Not legal advice.*

---

## 6. Thesis

> **PARCEL is the Monopoly-shaped game you can actually finish, because it is designed around the
> next decision rather than around the whole board.**

Three commitments follow, and every subsequent document is accountable to them:

1. **One decision at a time.** A phase machine with one legal primary action; the UI renders that
   action, not a toolbar of possibilities.
2. **Complete and provable rules.** A pure engine; every rule in [04](04-rules-spec.md) has a test;
   bot-vs-bot simulations must finish thousands of games with no invariant violation.
3. **Nothing is ever lost.** Persistence, reconnect, action log, and no destructive automation.

## 7. What we deliberately will not build

- 3D board, camera controls, unlockables, skins, loot, ads, telemetry.
- Accounts, passwords, profiles, friends lists, matchmaking queues.
- A daily-challenge/meta-game layer.
- Cross-server state. One process, one room registry, optional Redis later.
- Anything that requires the client to be trusted.

Those are all defensible product choices *for someone*. They are not this.
