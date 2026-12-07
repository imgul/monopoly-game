# 04 · Rules specification

This is the **normative** document. The engine implements this, the UI renders it, and the test suite
asserts it. Where the published rulebooks disagree, an edition is named and the difference becomes an
option. Where they are silent, a resolution is written down here and marked **[resolution]** so it is
never an accident.

**Baseline edition:** *Monopoly Classic* (US), 2025 revision — 2–6 players, $1,500 start, $200 salary,
mandatory auction, no handover interest on mortgaged property, flat $200 Income Tax.

**Edition variants exposed as options** (defaults in bold): auction on decline (**on**/off) ·
handover interest on a mortgaged property received by trade or bankruptcy (**off**/10%) ·
Income Tax (**flat $200**/10% of net worth) · Free Parking pot (**off**/on) · round cap
(off/**off**, with an optional "fast game" preset) · big-dice / double salary (off/off).

---

## 1. Setup

1. Host creates a room, chooses the board (default `vantage-city`), the player limit (2–6), and the
   option set. A **seed** is generated server-side and stored with the room.
2. Players join, choose a token, and mark ready. Tokens are exclusive.
3. Start requires ≥ 2 players. Turn order is a **seeded roll-off** (highest total first, ties re-rolled),
   and the resulting order is fixed for the game.  **[resolution]** — the rulebook says highest roll
   starts; rolling *for order* is an equivalent, and it makes the first player fair.
4. Each player receives **$1,500**. The bank receives **32 houses** and **12 hotels** as physical
   inventory. Both decks are shuffled from the seed. All properties, transit and utilities are
   unowned. No player starts in Holding.

**Bank inventory is a hard constraint.** If 32 houses are built, no further house may be built by
anyone until some return to the bank. Same for 12 hotels.

---

## 2. Turn structure

A turn is a state machine. Each state names **exactly one** primary action and **who** may act. The
client's dock is a renderer of this table; the server rejects any action not legal in the current
state.

| # | State | Actor | Legal actions | Next |
| ---: | --- | --- | --- | --- |
| 1 | `TURN_START` | current | `payFine`, `useJailCard`, `roll` (if not in holding) | 2 / 3 |
| 2 | `HELD_DECISION` | current (in Holding) | `payFine`, `useJailCard`, `rollForDoubles` | 3 / `TURN_END` |
| 3 | `ROLLING` | current | `roll` (server resolves) | 4 |
| 4 | `MOVING` | system | — (animated, 90 ms/tile) | 5 |
| 5 | `RESOLVE_LANDING` | system | — | one of 6–11 |
| 6 | `AWAIT_PURCHASE` | current (or none if can't afford) | `buy`, `decline` (→ auction) | 9 / 7 |
| 7 | `AUCTION` | all solvent players | `bid`, `pass` | 8 |
| 8 | `AUCTION_SETTLE` | system | — | 9 |
| 9 | `POST_ROLL` | current | `build`, `sell`, `mortgage`, `unmortgage`, `trade`, `endTurn` | 10 or 3 (doubles) |
| 10 | `DEBT` | debtor | `liquidate`, `proposeTrade`, `declareBankruptcy` | 9 / `ELIMINATED` |
| 11 | `TURN_END` | system | 10 s grace for out-of-turn trades, then next player | 1 |

Notes:

- **Doubles.** If the roll was doubles and the player is not in Holding and was not sent to Holding
  during resolution, the turn returns to `ROLLING` (step 3) — one extra roll. **Three doubles in a
  row sends the player to Holding immediately, before moving for the third roll**, and the turn ends.
- **Out-of-turn building, mortgaging and trading** are legal in the rulebook and are legal in PARCEL,
  but they are *not* new dock states: they are always available through the player's portfolio
  outside a blocking decision. The engine validates them against the same rules table.
- **`TURN_END` grace.** The rulebook allows trades at any time. To keep the game legible, entering
  `TURN_END` opens a 10 s window during which proposals may be accepted, then the next turn starts.
  **[resolution]**

### 2.1 Resolution order for a landing

`RESOLVE_LANDING` applies these steps in order and stops at the first that blocks:

1. **Passing START**: if the path crossed index 0, credit `salary`. (Landing exactly on 0 also
   credits `salary`.)
2. **Space type**:
   - `property` / `transit` / `utility`, unowned → `AWAIT_PURCHASE` (or, if unaffordable, straight to
     `AUCTION`).
   - owned by another solvent player, not mortgaged → **rent** = see §3.
   - owned by the lander, or mortgaged → **nothing**.
   - `tax` → debt of the printed amount to the **bank**.
   - `deck` → draw; apply the card's effects (a card may itself cause a move, a debt or Holding).
   - `corner`:
     - `start` → nothing further.
     - `park` → nothing (unless the Free Parking pot option is on).
     - `holding` → nothing (Just Visiting).
     - `summons` → move to Holding immediately; **no salary**; end the turn.
3. **Post-landing**: if a debt remains outstanding → `DEBT`; otherwise `POST_ROLL`.

---

## 3. Rent

Rent is collected **automatically** by the engine (the rulebook requires the owner to ask; every
digital implementation collects, and we log the transaction so it stays legible). **[resolution]**

| Situation | Rent |
| --- | --- |
| Street, owner has the full group, no buildings on the street | 2 × base rent |
| Street with 1–4 houses | printed `rent[h]` |
| Street with a hotel | printed `hotelRent` |
| Street that is mortgaged | **$0** |
| Street in a group where *another* member is mortgaged | group double **still applies** to unbuilt, unmortgaged members |
| Transit, owner has 1 / 2 / 3 / 4 lines | 25 / 50 / 100 / 200 |
| Utility, owner has 1 / 2 | 4 × dice / 10 × dice (the **actual** roll, not the movement total after cards) |
| Owned by a player who is in Holding | rent is still due (Holding does not suspend ownership) |
| Owner is bankrupt/eliminated | property is not owned by anyone; nothing is due |
| Lander is in Holding (e.g. moved by a card) | still owes rent on the destination |

**Utility multiplier** always uses the dice total of the roll that produced the landing. Cards that
move a player (e.g. "advance to the nearest utility") use a multiplier of **10** only if the owner
holds both, and the roll used is the **last dice roll**; if a card moved the player without a roll
(the rare case), the engine uses the card's declared `diceForRent` value and logs it. **[resolution]**

A rent that the lander cannot pay is a **debt to that owner**, not to the bank (§8).

---

## 4. Purchase

In `AWAIT_PURCHASE` the current player may:

- **`buy`** — pay the printed price to the bank, receive the deed. Legal only if cash ≥ price.
- **`decline`** — the property **must** go to auction (§5). It does **not** stay with the bank.

If a player lands on an unowned property and cannot afford it, they may not buy; the property goes
directly to auction. **[resolution]** — the rulebook's auction is mandatory on decline, and an
unaffordable player has effectively declined.

Purchase is never automatic. There is no "auto-buy" option.

---

## 5. Auctions

Triggered by a decline (or by an unaffordable landing), and by a bank-seized property after a
bankruptcy to the bank (§8.3).

- **Eligible bidders:** every player not eliminated who is not in debt, including the player who
  declined. A player may bid **up to their cash**; a bid above cash is rejected. Eligibility is fixed
  when the auction opens; a player who goes broke mid-auction drops out of the order.
- **Opening:** the auction opens at **$10**. A bid may exceed the previous bid by **any whole dollar
  amount ≥ $1**.
- **Turn order closes the auction.** Bidding proceeds **seat by seat in turn order**, starting with
  the player who declined (who is therefore also the opener). Only the seat on the clock may bid or
  pass. A pass is final for that round of bidding; when the clock comes back around to a player who
  has already passed, or only one bidder remains, the highest bid wins. **[resolution]** — a free-for-
  all auction has **no termination pressure**: at equal pace a rival can raise by $1 indefinitely, and
  a bot with a margin over the current bid will. Turn order gives every auction a bounded number of
  bids (at most one action per seat per round) and makes the outcome depend on who wants the property
  most, not on who is willing to click longest.
- **Timer:** default 20 s per auction, **reset by any bid**, hard cap 90 s. On expiry, the clock
  holder's turn is forfeited as a pass, and the auction settles on the same rule as above; if there
  are no bids at all the property stays with the bank (unsold) and no money moves.
- **Settlement:** the winner pays the bank and receives the deed. Winning an auction does **not**
  grant a turn and does **not** refund a starting bid.
- **Ties** are impossible because each bid must strictly exceed the last.
- **One auction at a time.** A second declined property queues behind the first.
- **Auctions block trading** for the whole table until settled.
- **Disconnection:** a disconnected player's standing bid remains valid; they cannot be outbid into a
  loss, and they cannot be forced to bid.

**Why mandatory:** the "no auction" house rule is the most common deviation and it distorts the game
badly (it makes declining free). It is available as an explicit option, off by default.

---

## 6. Building

Legal at **any time** for the owner (subject to the global constraints), not only on their turn.
**[rulebook]** — and the single most-violated rule in digital clones.

### 6.1 Build
- Requires the owner to hold **every** property in the colour group.
- Requires **no property in the group to be mortgaged**.
- **Even build:** the number of houses on any one street may not exceed the minimum in the group by
  more than 1. Equivalently: you may always build on the street(s) with the fewest houses, and never
  on a street that would then be 2 ahead of any other in the group.
- Cost: `houseCost` per house, paid to the bank; the bank must have a house in inventory.
- **Hotel:** only from **4 houses** on that street. Pay `houseCost` again, return the 4 houses to the
  bank, and take 1 hotel. The bank must have a hotel in inventory.
- A street has at most **4 houses**, or at most **1 hotel** (never both).

### 6.2 Sell
- Refund is **half** the purchase price, rounded down (`floor(houseCost / 2)` per house,
  `floor((4 × houseCost) / 2)` for a hotel, or equivalently `2 × houseCost`).
- **Selling houses is also even:** you must sell from the street(s) with the *most* houses, and the
  result may not leave a street 2 or more behind another in the group.
- **Selling a hotel** returns **4 houses** to that street, and credits the refund for the hotel *plus*
  the four houses separately only when the player then sells those houses. **[resolution]** —
  the rulebook swaps the hotel for 4 houses; the player then sells houses one at a time (and must
  keep the group even). The engine models the swap as an atomic `SELL_HOTEL` action that credits
  `2 × houseCost` and places 4 houses, and then requires the usual even-sell if houses are sold.
  If the bank has fewer than 4 houses in inventory, the hotel converts to as many houses as the bank
  has, and the shortfall is credited at `floor(houseCost / 2)` per missing house. **[resolution]**
  Either way the neighbourhood must stay within one house of its siblings: with a short bank the
  conversion is `min(4, houses in bank)`, and it is refused if that number would leave this street more
  than one ahead of (or behind) its neighbours. A player in that spot sells houses elsewhere first.
- Buildings **cannot be traded** and **cannot be sold to another player**. They go to the bank only.

### 6.3 Scarce buildings
If the bank has no houses (or hotels) left, building is **blocked** with an explicit message
("The bank has no houses left — 32 are in play"). The official rule lets the banker auction scarce
buildings; that is available as the option `auctionScarceBuildings` (**off** by default) because it is
rare and it complicates the dock. Documented deviation.

---

## 7. Mortgage

- **`mortgage`**: legal only if the group has **no buildings** (sell them all first, at half price).
  Collect the printed `mortgage` value (= `floor(price/2)`) from the bank. The deed is turned face
  down; the property earns **no rent** and cannot be built on.
- **`unmortgage`**: pay `mortgage + ceil(mortgage × 0.10)` to the bank. Default 2025 rule: **no**
  interest is charged merely for *receiving* a mortgaged property via trade or bankruptcy; interest is
  charged when it is lifted. Option `handoverInterest` (**off**) restores the older 10% handover fee.
- A mortgaged property still counts for **group rent doubling** of the *other* members, and still
  counts toward "owns every property in the group" for building eligibility — but **you may not
  build while any member is mortgaged**.
- Mortgaging is legal at any time, including during your own debt resolution and outside your turn.
- You may mortgage the last unbuilt property you own in a group while another member is mortgaged; the
  constraint is only on *building*.

---

## 8. Debt, liquidation, bankruptcy

### 8.1 Raising cash
When a payment is due and cash < amount, the debtor enters `DEBT`. They may, in any order and any
number of times:
1. **Sell buildings** back to the bank at half price (§6.2).
2. **Mortgage** unbuilt properties (§7).
3. **Trade** with other players for cash (§9) — including a trade that raises cash from a rival.
4. **Pay** once cash ≥ amount.

They may **not** be forced to liquidate, and the engine never does it for them. **[P9]**

The debt panel shows three numbers, always: **owed**, **cash**, **liquidation value** — where
liquidation value is `cash + Σ(mortgage value of unmortgaged, unbuilt properties) + Σ(building refunds)
+ Σ(mortgage value of already-mortgaged properties × 0)`. If `liquidation value < owed`, the UI says
plainly: *"You cannot cover this. You must declare bankruptcy."*

### 8.2 Bankruptcy to a player
The debtor transfers **everything** to the creditor:
- all cash,
- all deeds, **retaining their mortgaged status**,
- all Get-out-of-Holding cards.

Buildings are **sold to the bank at half price first**, and that cash goes to the creditor. The
creditor then holds the properties; the 10% handover interest applies only if `handoverInterest` is on.
The debtor is eliminated: their token leaves the board, their turn ends, and they become a spectator
(they may keep watching and reading the log; they may not act).

### 8.3 Bankruptcy to the bank
The debtor's buildings return to the bank, all mortgages are **cancelled**, all deeds go to the bank,
and their Get-out-of-Holding cards go to the **bottom of their deck**. Then **each property is
auctioned immediately** (§5), one at a time, in board order. The debtor is eliminated.

### 8.4 When a player may declare bankruptcy
Only when `liquidation value < owed`. The engine will not accept `declareBankruptcy` otherwise and
will say how much the player can still raise. **[resolution]** — this prevents "rage-quitting into a
gift to an ally", which is otherwise a way to collude.

### 8.5 Game end
- **Last solvent player wins** — the game ends the moment only one non-bankrupt player remains.
- Optional endings: **round cap** (highest net worth after N rounds) and **net-worth target**.
- **Net worth** = cash + Σ(printed price of unmortgaged properties) + Σ(floor(price/2) of mortgaged
  properties) + Σ(purchase cost of buildings on the board). Transit and utilities use the same rule.
  **[resolution]** — the rulebook counts cash and property only; counting buildings at cost keeps the
  ranking honest when everyone is liquidating.

---

## 9. Holding (jail)

Sent to Holding by: the SUMMONS corner, a card, or a third double in one turn. Movement is direct —
**no salary**, and the turn **ends**.

**While held** the player may still: collect rent, bid in auctions, buy/sell buildings, mortgage,
unmortgage and trade. They may not move by dice until released.

At the start of each held turn the player chooses **one**:
1. **Pay $50** to the bank, then roll and move normally.
2. **Use a Get-out-of-Holding card** (returned to the bottom of its deck), then roll and move normally.
3. **Roll for doubles.** Doubles release them and they move by that roll — **but they do not get
   another roll for the doubles**. If not doubles:
   - attempts 1 and 2 → the turn ends, they remain held;
   - attempt 3 → they **must pay $50** and move by that roll (the engine charges automatically and
     logs it; if they cannot pay, it becomes a debt and they move anyway).

---

## 10. Trading

Legal at any time, for any player, as long as no blocking decision is pending for the *trade's
participants* (auction, or a debt being resolved). **[resolution]**

**Tradable:** cash, deeds (mortgaged or not), Get-out-of-Holding cards. **Not tradable:** buildings,
"future rent waivers", loans.

Constraints, all enforced by the engine:
- A property may be traded only if its **group has no buildings** (all sold to the bank first).
- Cash offered may not exceed the offerer's cash **at acceptance time** (re-validated).
- Buildings may not be included in any trade, ever — not even as a gift.
- A trade may not be used to dodge a debt: while a participant is in `DEBT`, a trade may not reduce
  that participant's liquidation value. **[resolution]** — otherwise a losing player can gift their
  assets to an ally.
- Receiving a mortgaged property: the new owner may lift it immediately or keep it. With
  `handoverInterest` on, they pay 10% of the mortgage value immediately.

**Lifecycle:** `PROPOSED → (COUNTERED?) → ACCEPTED | DECLINED | WITHDRAWN | EXPIRED` (60 s default).
One pending offer per pair; a counter-offer replaces the previous offer and resets the timer. Accepted
offers are re-validated atomically (cash, ownership, buildings) before executing; if validation fails
the offer is withdrawn with a plain explanation, and nothing moves.

---

## 11. Doubles

- Doubles = an extra roll, once per turn, up to two extra rolls.
- **Three doubles in a row → Holding**, and the third roll's movement does **not** happen.
- A doubles roll that frees a held player does **not** grant an extra roll.
- Rolling doubles while held on attempt 1 or 2 releases the player; the turn moves them, then ends.
- Cards that move a player never grant an extra roll. A card can, however, land the player on a space
  that triggers a purchase decision or a deck — those resolve before `POST_ROLL`.

---

## 12. Cards

Cards are data (§03.7). Resolution rules:

- Drawn from the top of the deck; after resolution, placed at the **bottom** of the same deck, except
  Get-out-of-Holding which is **removed from the deck** and held by the player.
- If a deck is empty when drawn, its discard pile is shuffled and becomes the deck.
- A card that moves the player **resolves the destination fully** (rent, purchase decision, tax, or
  another deck) before play continues. **[resolution]** — no infinite loops are possible: no card
  sends you to a deck space except "go back three" from FORTUNE (idx 36 → 33 is CIVIC), and each card
  is consumed, so a chain is bounded by the deck size.
- A card that creates a debt you cannot pay enters `DEBT` **before** the turn can end.
- "Pay each player" / "collect from each player": processed player by player in turn order; each
  recipient's receipt is logged separately. If the drawing player cannot pay one of them, they enter
  `DEBT` with that creditor and the rest of the card's recipients are paid after resolution.
- **The reverse direction ("collect from every player")**: the *payer* is the one short, not the drawer.
  Each payer who cannot cover the amount enters `DEBT` with the drawer and the card stops there; the
  remaining payers are settled after that debt resolves. **[resolution]** — the spec previously only
  covered the drawer paying out, and the engine threw an error on this path until the fuzz suite found
  it. Only one debt may be open at a time, and a debt is always one payer to one payee, so this stays
  simple.
- **A seat that leaves the game (`CONCEDE`) hands everything back to the bank**: buildings return to
  inventory, deeds clear their mortgages and queue for auction, and held Get-out-of-Holding cards go to
  the bottom of their deck. **[resolution]** — identical to a bankruptcy to the bank (§8.3). Leaving
  must never strand a deed with an eliminated seat.
- Card effects that require a choice (none in the baseline decks) would create a dock state; the
  baseline decks have none by design, which keeps the loop simple.

---

## 13. Edge-case register

Every one of these is a named test case in `engine/test/edge-cases.spec.ts`.

| ID | Situation | Resolution |
| --- | --- | --- |
| E01 | Land on unowned property you cannot afford | Straight to auction; you may still bid. |
| E02 | Decline a property, then win the auction at $10 | You pay $10, not the printed price. |
| E03 | Land on your own mortgaged property | Nothing happens. |
| E04 | Own all 3 properties of a group, one mortgaged, land on an unbuilt unmortgaged one | Double rent applies. |
| E05 | Own all 3, one has 1 house, land on the unbuilt one | Base rent only (no double, no buildings). |
| E06 | Build on the group while one member is mortgaged | Rejected: unmortgage first. |
| E07 | Build 2 houses on one street when the others have 0 | Rejected (even build). |
| E08 | Sell a house from a street with 2 when another has 3 | Rejected (even sell). |
| E09 | Hotel sold when the bank has 2 houses | 4 houses replaced by 2; shortfall credited at half house cost. |
| E10 | 32 houses in play, request a 33rd | Rejected with an explanation; no auction unless enabled. |
| E11 | Trade a property whose group has buildings | Rejected: sell buildings first. |
| E12 | Trade a mortgaged property with `handoverInterest` off | Transfers mortgaged, no fee; new owner may unmortgage later at 110%. |
| E13 | Receive a mortgaged property and immediately unmortgage | Pay `mortgage + ceil(mortgage × .1)`. |
| E14 | Trade while in `DEBT` that lowers liquidation value | Rejected. |
| E15 | Declare bankruptcy while `liquidation value ≥ debt` | Rejected; must raise first. |
| E16 | Bankrupt to a player who then cannot afford the mortgages | The creditor keeps the mortgages; they may mortgage/raise later. No forced payment. |
| E17 | Bankrupt to the bank, 5 properties | Auctions run in board order, one at a time, all before the next turn starts. |
| E18 | Last two players: one declares bankruptcy | Game ends immediately; the other wins; holdings are not re-auctioned. |
| E19 | Doubles three times; third roll would land on a property | No movement, no purchase, straight to Holding. |
| E20 | In Holding, roll doubles, land on an unowned property | May buy or decline → auction; **no** extra roll. |
| E21 | In Holding on the third failed attempt, cannot pay $50 | Debt of $50 to the bank; movement still happens. |
| E22 | Card sends you to a property you cannot afford rent for | `DEBT` to the owner. |
| E23 | Card "advance to nearest utility" while both utilities are owned by one player | 10 × the last dice roll. |
| E24 | Card "advance to nearest transit, pay double rent" when unowned | Player may buy at face value or decline → auction. |
| E25 | Card "go back three" lands on a deck space | Draw from that deck and resolve. |
| E26 | Auction where the only bidder is the one who declined | Wins at their bid; no minimum price. |
| E27 | Auction with zero bids | Property stays with the bank, unsold, unowned. |
| E28 | Bid above cash | Rejected at the server with the bidder's cash. |
| E29 | Player disconnects during their turn | Timer runs; at expiry the turn is **skipped** (never liquidated). With `botTakeover` on, a conservative bot plays it and the human may reclaim. |
| E30 | Player disconnects mid-auction | Their standing bid holds; the auction continues with the rest. |
| E31 | Two players trade during the auction of a bank-seized property | Trades blocked for all while any auction is live. |
| E32 | Free Parking pot on, and a player lands there | Take the pot (option only). |
| E33 | Income Tax with 10% option, a player who has mortgaged everything | 10% of net worth, computed per §8.5, may be $0. |
| E34 | A property is transferred to a player who is currently in `DEBT` | Allowed only if it does not reduce their liquidation value. |
| E35 | Everyone is bankrupt but one, who is in Holding | Still wins; the game ends on elimination count, not on position. |

---

## 14. Presets

| Preset | Diff from baseline |
| --- | --- |
| **Standard** | Baseline. No options. |
| **Short** | $2,500 start, round cap 12, no auctions (properties stay with the bank when declined), salary $300. Explicitly labelled a house-rule set. |
| **Beginner** | Auctions **on** but auto-bid hints; no timers; tooltips always on. |
| **Chaos (house)** | Free Parking pot, double salary on GO, 10% income tax, no auctions. Clearly marked as folklore, never the default. |

The preset name is shown on the lobby card and in the log header, so nobody is ever surprised by the
rules mid-game.

---

## 15. Global invariants (asserted after every action in tests and in dev builds)

1. Every player's cash is ≥ 0.
2. The sum of houses on the board + houses in the bank = 32; same for hotels = 12.
3. No street has houses and a hotel; no street has > 4 houses.
4. No street has buildings while any street in its group is mortgaged.
5. Even-build holds across every group at all times.
6. Every property has at most one owner, and an owner is solvent.
7. Total deeds held by players + deeds held by the bank = 28.
8. No property is owned by an eliminated player.
9. The deck plus the discard pile plus held cards = 16 per deck.
10. Exactly one player is "current", or the game is over.
11. Money is conserved except for explicit `bank` transactions in the log.
12. Every cash delta has a matching log entry with a cause.
