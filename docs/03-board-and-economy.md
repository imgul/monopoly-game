# 03 · Board & economy

The game ships **one canonical board** and treats it as data, not as art: `board/vantage-city.json`.
That file is the single source of truth for both the engine (which needs prices and rents) and the
client (which needs names and colours). Custom boards are a JSON swap, not a code change.

Everything below is original content written for this project. Nothing is copied from any published
edition.

---

## 1. Theme

**City:** *Vantage* — a river city of forty parcels, eight neighbourhoods, four transit lines and two
municipal services, where the players are developers bidding for the future of the place.

**Why this theme:** it lets every space name be short enough to fit on a tile (8–16 characters,
one or two lines at 11 px), it makes the colour groups read as *neighbourhoods* rather than as
arbitrary colours, and it makes the utility/transit spaces feel native rather than bolted on. It also
avoids Atlantic City entirely, which is the point (see [01 §5](01-research-thesis.md#5-ip-posture)).

**Title:** `PARCEL` — a parcel is a plot of land, and the whole game is about who ends up holding the
parcels. It is one word, one syllable-and-a-half, monogram-friendly (`P`), and unclaimed in this
  use class at the time of writing (a trademark search is an open question — see [10](10-open-questions.md)).

**Tagline:** *Own the next decision.*

**Voice:** a dry referee. See [02 §5](02-design-principles.md#5-tone).

---

## 2. The 40 spaces

Reading clockwise from the bottom-right corner, as on any 40-space track. `idx` is the canonical
engine index and never changes.

| idx | Type | Name | Group | Price | Note |
| ---: | --- | --- | --- | ---: | --- |
| 0 | corner | **START** | — | — | Collect $200 on passing or landing |
| 1 | property | **Ferrow St** | OLD (terracotta) | 60 | |
| 2 | deck | **CIVIC** | — | — | Draw a Civic card |
| 3 | property | **Kiln Row** | OLD (terracotta) | 60 | |
| 4 | tax | **City Levy** | — | — | Pay $200 |
| 5 | transit | **Northgate Line** | TRANSIT | 200 | Rent 25 / 50 / 100 / 200 |
| 6 | property | **Brine Walk** | CANAL (sky) | 100 | |
| 7 | deck | **FORTUNE** | — | — | Draw a Fortune card |
| 8 | property | **Loom Ln** | CANAL (sky) | 100 | |
| 9 | property | **Quay Pl** | CANAL (sky) | 120 | |
| 10 | corner | **HOLDING** | — | — | In holding, or just passing |
| 11 | property | **Spice Row** | MARKET (rose) | 140 | |
| 12 | utility | **Vantage Power** | UTILITY | 150 | Rent 4× dice, or 10× with both |
| 13 | property | **Copper St** | MARKET (rose) | 140 | |
| 14 | property | **Guild Ave** | MARKET (rose) | 160 | |
| 15 | transit | **Canal Line** | TRANSIT | 200 | Rent 25 / 50 / 100 / 200 |
| 16 | property | **Anvil St** | FOUNDRY (amber) | 180 | |
| 17 | deck | **CIVIC** | — | — | Draw a Civic card |
| 18 | property | **Bellow Ave** | FOUNDRY (amber) | 180 | |
| 19 | property | **Furnace Row** | FOUNDRY (amber) | 200 | |
| 20 | corner | **PARK** | — | — | Nothing happens (rulebook) |
| 21 | property | **Cloister Ave** | LANTERN (crimson) | 220 | |
| 22 | deck | **FORTUNE** | — | — | Draw a Fortune card |
| 23 | property | **Bellfound Ln** | LANTERN (crimson) | 220 | |
| 24 | property | **Lantern Row** | LANTERN (crimson) | 240 | |
| 25 | transit | **Foundry Line** | TRANSIT | 200 | Rent 25 / 50 / 100 / 200 |
| 26 | property | **Aviary Walk** | MERIDIAN (gold) | 260 | |
| 27 | property | **Orangery St** | MERIDIAN (gold) | 260 | |
| 28 | utility | **Vantage Water** | UTILITY | 150 | Rent 4× dice, or 10× with both |
| 29 | property | **Pavilion Way** | MERIDIAN (gold) | 280 | |
| 30 | corner | **SUMMONS** | — | — | Go to HOLDING; do not collect $200 |
| 31 | property | **Terrace Row** | HIGHLINE (emerald) | 300 | |
| 32 | property | **Atrium Ave** | HIGHLINE (emerald) | 300 | |
| 33 | deck | **CIVIC** | — | — | Draw a Civic card |
| 34 | property | **Observatory Rise** | HIGHLINE (emerald) | 320 | |
| 35 | transit | **Summit Line** | TRANSIT | 200 | Rent 25 / 50 / 100 / 200 |
| 36 | deck | **FORTUNE** | — | — | Draw a Fortune card |
| 37 | property | **Summit Pl** | CROWN (indigo) | 350 | |
| 38 | tax | **Luxury Toll** | — | — | Pay $100 |
| 39 | property | **Aurora Tower** | CROWN (indigo) | 400 | |

Group counts: 2 + 3 + 3 + 3 + 3 + 3 + 3 + 2 = **22 properties**, plus 4 transit, 2 utilities,
3 Civic, 3 Fortune, 2 tax, 4 corners = **40**.

> **Naming rules for boards:** 1–2 words, ≤ 16 characters, no punctuation except a single trailing
> abbreviation from `{St, Ave, Row, Ln, Pl, Way, Walk, Rise}`, and unique across the board. The client
> renders a hard error in development if a name overflows its tile at the smallest breakpoint.

---

## 3. Rent tables

Baseline edition: current US *Classic* rules (2025 revision). `[h1..h4]` are the rents with 1–4
houses; `hotel` is the rent with a hotel. `house` is the cost per house/hotel; `mortgage` is half the
price, rounded down.

| Group | Name | Price | Base rent | h1 | h2 | h3 | h4 | Hotel | House | Mortgage |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| OLD | Ferrow St | 60 | 2 | 10 | 30 | 90 | 160 | 250 | 50 | 30 |
| OLD | Kiln Row | 60 | 4 | 20 | 60 | 180 | 320 | 450 | 50 | 30 |
| CANAL | Brine Walk | 100 | 6 | 30 | 90 | 270 | 400 | 550 | 50 | 50 |
| CANAL | Loom Ln | 100 | 6 | 30 | 90 | 270 | 400 | 550 | 50 | 50 |
| CANAL | Quay Pl | 120 | 8 | 40 | 100 | 300 | 450 | 600 | 50 | 60 |
| MARKET | Spice Row | 140 | 10 | 50 | 150 | 450 | 625 | 750 | 100 | 70 |
| MARKET | Copper St | 140 | 10 | 50 | 150 | 450 | 625 | 750 | 100 | 70 |
| MARKET | Guild Ave | 160 | 12 | 60 | 180 | 500 | 700 | 900 | 100 | 80 |
| FOUNDRY | Anvil St | 180 | 14 | 70 | 200 | 550 | 750 | 950 | 100 | 90 |
| FOUNDRY | Bellow Ave | 180 | 14 | 70 | 200 | 550 | 750 | 950 | 100 | 90 |
| FOUNDRY | Furnace Row | 200 | 16 | 80 | 220 | 600 | 800 | 1000 | 100 | 100 |
| LANTERN | Cloister Ave | 220 | 18 | 90 | 250 | 700 | 875 | 1050 | 150 | 110 |
| LANTERN | Bellfound Ln | 220 | 18 | 90 | 250 | 700 | 875 | 1050 | 150 | 110 |
| LANTERN | Lantern Row | 240 | 20 | 100 | 300 | 750 | 925 | 1100 | 150 | 120 |
| MERIDIAN | Aviary Walk | 260 | 22 | 110 | 330 | 800 | 975 | 1150 | 150 | 130 |
| MERIDIAN | Orangery St | 260 | 22 | 110 | 330 | 800 | 975 | 1150 | 150 | 130 |
| MERIDIAN | Pavilion Way | 280 | 24 | 120 | 360 | 850 | 1025 | 1200 | 150 | 140 |
| HIGHLINE | Terrace Row | 300 | 26 | 130 | 390 | 900 | 1100 | 1275 | 200 | 150 |
| HIGHLINE | Atrium Ave | 300 | 26 | 130 | 390 | 900 | 1100 | 1275 | 200 | 150 |
| HIGHLINE | Observatory Rise | 320 | 28 | 150 | 450 | 1000 | 1200 | 1400 | 200 | 160 |
| CROWN | Summit Pl | 350 | 35 | 175 | 500 | 1100 | 1300 | 1500 | 200 | 175 |
| CROWN | Aurora Tower | 400 | 50 | 200 | 600 | 1400 | 1700 | 2000 | 200 | 200 |

**Transit** ($200 each, mortgage 100): rent 25 / 50 / 100 / 200 for 1 / 2 / 3 / 4 lines held.
**Utilities** ($150 each, mortgage 75): rent 4 × dice with one, 10 × dice with both.

**Derived constants** (engine, not data): mortgage value = `floor(price / 2)`; unmortgage cost =
`mortgage + ceil(mortgage × 0.10)`; building sale refund = `floor(house cost / 2)`.

> Note on rent scale: the classic economy is famously steep at the top end (a hotel on Aurora Tower
> costs $500 to reach and returns $2,000). We keep the ratio because it is what makes the late game
> dramatic, but the balance work is *how the game ends*, not the numbers — see
> [04 §9](04-rules-spec.md#9-endgame) for the optional round-cap and net-worth endings.

---

## 4. Starting conditions and money

| Constant | Value |
| --- | --- |
| Starting cash | **$1,500** per player |
| Salary on passing/landing START | **$200** |
| Players | 2–6 (4 recommended) |
| Bank | unlimited cash (never goes bankrupt) |
| Bank inventory | **32 houses**, **12 hotels** — a real limit |
| Tokens | 8 available, one per player, first-come |
| Denominations (cash display) | 1, 5, 10, 20, 50, 100, 500 |

---

## 5. Colour groups

Eight groups, ordered cheapest to dearest. Each carries a **two-letter tag** used as a redundant
hue-free channel (required by P10), and a hue chosen to be distinguishable in the three common
forms of colour-vision deficiency (checked with the Okabe–Ito palette as a starting point).

| Group | Tag | Hue | Hex | Text on tile |
| --- | --- | --- | --- | --- |
| Old Quarter | `OQ` | terracotta | `#B5603F` | white |
| Canalside | `CS` | sky | `#5B9BC4` | ink |
| Market Ward | `MW` | rose | `#C4587A` | white |
| Foundry | `FD` | amber | `#C99537` | ink |
| Lantern Hill | `LH` | crimson | `#A33B3B` | white |
| Meridian Park | `MP` | gold | `#D0A92C` | ink |
| Highline | `HL` | emerald | `#2F7B5F` | white |
| Crown | `CW` | indigo | `#3B4C8C` | white |

Accessibility rules:
- The tag is printed on the tile, the deed, the portfolio row and the trade chip, so group membership
  never depends on colour alone.
- A mortgaged tile shows a diagonal hatch whose pattern (not just colour) is visible at 100% greyscale.
- Ownership is shown by a **border and an initial chip**, not by tinting the tile, because tinting
  fights the group colour.

---

## 6. Tokens

Eight original tokens, drawn as inline SVG (no image assets, no 3D): **kite, teapot, compass,
paperclip, bell, lantern, anchor, rocket**. Each is a single-path silhouette at 24 × 24, tinted per
player, with a 2 px light outline so it survives on any tile colour. Tokens stack when co-located:
a column of up to 6 in a 4 × 6 grid with a `+n` overflow chip.

---

## 7. Decks

Two decks of **16**. Order is shuffled once at game start with the server's seeded RNG (seed stored in
the room so a game is reproducible in tests and replays). Cards are drawn from the top, replaced at the
bottom unless the card leaves the deck (Get Out of Holding, which is held by a player until used).

### 7.1 FORTUNE (16)

| # | Text | Effect |
| ---: | --- | --- |
| F1 | **Back to the start.** Advance to START and collect $200. | move → 0, +200 |
| F2 | **A parcel on Lantern Row is yours by lottery.** Advance to Lantern Row. | move → 24 |
| F3 | **The Market Ward is calling.** Advance to Spice Row. If you pass START, collect $200. | move → 11 |
| F4 | **Power surge.** Advance to the nearest utility. If unowned you may buy it; if owned, pay **10 × dice**. | move → next utility |
| F5 | **The lines are running badly.** Advance to the nearest transit line. If owned, pay **double rent**. | move → next transit |
| F6 | **The lines are running badly.** Advance to the nearest transit line. If owned, pay **double rent**. | move → next transit |
| F7 | **Dividend day.** The bank pays you $50. | +50 |
| F8 | **Get out of Holding free.** Keep this card until you need it. | +GOJF |
| F9 | **Detour.** Go back three spaces. | move −3 |
| F10 | **Summons.** Go directly to HOLDING. Do not pass START; do not collect $200. | jail |
| F11 | **Repairs.** Pay $25 per house and $100 per hotel you own. | −(25h + 100H) |
| F12 | **Jaywalking fine.** Pay $15. | −15 |
| F13 | **The north end of the city.** Advance to the Northgate Line. | move → 5 |
| F14 | **The penthouse is for sale.** Advance to Aurora Tower. | move → 39 |
| F15 | **You are elected chair of the development board.** Pay each other player $50. | −50 × (n−1) |
| F16 | **Your construction loan matures.** Collect $150. | +150 |

### 7.2 CIVIC (16)

| # | Text | Effect |
| ---: | --- | --- |
| C1 | **Back to the start.** Advance to START and collect $200. | move → 0, +200 |
| C2 | **Bank error in your favour.** Collect $200. | +200 |
| C3 | **Clinic bill.** Pay $50. | −50 |
| C4 | **Share sale.** Collect $50. | +50 |
| C5 | **Get out of Holding free.** Keep this card until you need it. | +GOJF |
| C6 | **Summons.** Go directly to HOLDING. Do not pass START; do not collect $200. | jail |
| C7 | **Holiday fund matures.** Collect $100. | +100 |
| C8 | **Levy refund.** Collect $20. | +20 |
| C9 | **It is your birthday.** Collect $10 from every other player. | +10 × (n−1) |
| C10 | **Insurance payout.** Collect $100. | +100 |
| C11 | **Hospital fees.** Pay $100. | −100 |
| C12 | **School fees.** Pay $50. | −50 |
| C13 | **Consultancy fee.** Collect $25. | +25 |
| C14 | **Street repairs.** Pay $40 per house and $115 per hotel you own. | −(40h + 115H) |
| C15 | **Second prize, city fair.** Collect $10. | +10 |
| C16 | **Inheritance.** Collect $100. | +100 |

**Deck invariants**
- A "nearest" advance (F4, F5, F6) wraps and collects $200 if it passes START; if the target is
  unowned the player may buy it *or* it goes to auction, exactly as if landed on.
- F9 "go back three" can land on a tax, deck or property — resolve it as a normal landing (and if the
  target is a deck, draw from *that* deck).
- A card that sends you to HOLDING ends your turn and skips the rest of the movement resolution.
- F15/C9 are the only cards whose effect depends on the number of solvent players; they use the
  players *currently in the game*, excluding the drawing player.
- Get-out-of-Holding cards are **tradable** and tradable individually; the deck position is restored
  when the card is used.

---

## 8. Board JSON shape

The engine imports this type; the client renders from it. Keep names and coordinates in data only.

```jsonc
{
  "id": "vantage-city",
  "version": 1,
  "title": "Vantage City",
  "currency": "$",
  "startCash": 1500,
  "salary": 200,
  "groups": {
    "OQ": { "name": "Old Quarter", "tag": "OQ", "hex": "#B5603F", "on": "light" },
    "CS": { "name": "Canalside", "tag": "CS", "hex": "#5B9BC4", "on": "dark" }
    // … six more
  },
  "spaces": [
    { "idx": 0,  "type": "corner", "corner": "start", "name": "START",
      "sub": "Collect $200" },
    { "idx": 1,  "type": "property", "name": "Ferrow St", "group": "OQ",
      "price": 60, "rent": [2, 10, 30, 90, 160], "hotelRent": 250,
      "houseCost": 50, "mortgage": 30 },
    { "idx": 5,  "type": "transit", "name": "Northgate Line", "price": 200,
      "rent": [25, 50, 100, 200], "mortgage": 100 },
    { "idx": 12, "type": "utility", "name": "Vantage Power", "price": 150,
      "multiplier": [4, 10], "mortgage": 75 },
    { "idx": 2,  "type": "deck", "deck": "civic", "name": "CIVIC" },
    { "idx": 4,  "type": "tax", "name": "City Levy", "amount": 200 },
    { "idx": 10, "type": "corner", "corner": "holding", "name": "HOLDING",
      "sub": "Just passing" },
    { "idx": 20, "type": "corner", "corner": "park", "name": "PARK", "sub": "Rest" },
    { "idx": 30, "type": "corner", "corner": "summons", "name": "SUMMONS",
      "sub": "Go to Holding" }
  ],
  "decks": { "fortune": [ /* 16 cards */ ], "civic": [ /* 16 cards */ ] },
  "tokens": ["kite", "teapot", "compass", "paperclip", "bell", "lantern", "anchor", "rocket"]
}
```

Validation at load (and in tests): exactly 40 spaces with contiguous `idx` 0–39; exactly 22
properties across 8 groups whose sizes are `[2,3,3,3,3,3,3,2]`; exactly 4 transit and 2 utilities;
exactly 2 tax; 4 corners with the *start / holding / park / summons* roles; 3 `deck(civic)`,
3 `deck(fortune)`; each deck 16 cards; every mortgage value equals `floor(price/2)`; every rent array
is monotonically non-decreasing; no duplicate names; every name ≤ 16 characters.

---

## 9. Custom boards

Because the board is a JSON file with a validator, a user can ship "your city" as a static asset and
pass `?board=./boards/karachi.json` (client) or `BOARD=…` (server). The rules engine is
board-agnostic: it reads group membership and prices and computes everything else. The only hard
requirements are the validator's shape constraints, so the engine's invariants can never be violated
by a bad board.
