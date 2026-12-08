# 10 · Open questions

Decisions that need a human, in priority order. Each has a recommendation — say "go with the
recommendation" and they all close.

| # | Question | Options | Recommendation |
| ---: | --- | --- | --- |
| Q1 | **Name.** Is `PARCEL` clear, and is a trademark search warranted before launch? | `PARCEL` · `Deed` · `Corner` · `Vantage` | Keep `PARCEL`; it is descriptive of the mechanic and monogram-friendly. Run a USPTO/EUIPO search in class 9/41 before any public launch. |
| Q2 | **Port of entry.** Should the first screen be "Play with bots" or "Create a room"? | Bots first · Room first · Both, equal weight | **Bots first** (one button, playable in 15 s). Rooms is the second button, with the code field inline. |
| Q3 | **Turn timer default.** 45 s is aggressive for a thinking game; 90 s makes a 6-player game long. | 45 s · 60 s · 90 s · off | **60 s + 30 s bank**, and off in the Beginner preset. |
| Q4 | **Auctions on the clock.** A per-bid timer (20 s) vs. a total timer (90 s) vs. no timer in private rooms. | per-bid · total · none | **Per-bid with a hard cap**, none in private rooms. |
| Q5 | **Do we ship a "no auction" toggle at all?** It is the most common house rule and it distorts the game. | Yes, labelled · No | **Yes, in the Short/Chaos presets only**, never as a standalone default. |
| Q6 | **Spectators.** v1 has eliminated players watching; do we allow strangers? | None · link-only · public | **Link-only** (an eliminated player's seat can be handed to a spectator link). |
| Q7 | **Persistence duration.** 24 h vs. forever (with export). | 24 h · 7 d · forever | **7 d**, plus "export this game as JSON" on the game-over screen — it costs nothing and it is the best bug-report format. |
| Q8 | **Chat.** Built-in text chat, or reactions only? | Text · reactions · both | **Text + 6 reactions.** Bounded, no history after the game. |
| Q9 | **i18n at launch.** The card/board text is data, so translation is cheap. | English only · English + 3 | **English + a `board/*.es.json` example** to prove the seam, full translations after v1. |
| Q10 | **Hosting.** Do we run a public instance? | Yes · self-host only | **Self-host by default**, one public demo instance with a "no promises" note and accounts for nothing. |
| Q11 | **`handoverInterest` default.** 2025 rules removed it; many players learned the older rule. | Off (2025) · On (older) | **Off**, with the footnote shown on the deed when a mortgaged property changes hands. |
| ~~Q12~~ | ~~**Game-end style.** Last-standing only, or a round cap by default?~~ | Last standing · round cap | **Closed: last standing, no cap** (product owner, 2026-12). Measured median ~160 turns at four seats, so the classic ending needs no cap. |
| Q13 | **Board art.** Pure CSS/SVG (as prototyped) or illustrated tiles? | CSS/SVG · illustrated | **CSS/SVG**, with an optional illustration seam (`board.artUrl`) for later. Illustrated tiles at 60 px are what make other implementations unreadable on phones. |
| Q14 | **Repo layout.** Single package or workspaces? | Single · workspaces | **Workspaces** (`engine`, `server`, `client`, `protocol`), because the engine must be provably importable by tests and bots without a server. |

---

## Assumptions we are making unless told otherwise

1. **Original theme** — no Hasbro names, art, or card text ships in the repo or on a public demo.
2. **MIT** for code and original content.
3. **Baseline rules = US Classic 2025**, with edition variants as options.
4. **2–6 players**, 4 recommended, 2 supported exactly like the rulebook.
5. **No accounts, no telemetry, no analytics, no third-party runtime requests.**
6. **Vanilla TypeScript client, Vite build, no CSS framework, system fonts.**
7. **One Node process, NDJSON persistence, no database.**
8. **English UI copy**, with the seam for translations.
9. **The prototype is the visual contract** — implementation follows it, and changes to it change
   this document.
