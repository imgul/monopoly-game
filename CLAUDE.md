# Claude Code / agent working agreement for PARCEL

This repo is **design-first**. Read `docs/` before writing code, and treat these files as the
specification of record:

| File | Authority |
| --- | --- |
| `docs/04-rules-spec.md` | **Normative.** Every rule and edge case. Change the doc before the code. |
| `docs/07-ui-spec.md` | **Normative** for the client. Components and phases are enumerated there. |
| `board/vantage-city.json` | **Data.** Never hard-code prices, names or rents in code. |
| `docs/02-design-principles.md` | The clutter budget. A UI change that breaks it is a bug. |
| `docs/10-open-questions.md` | Open decisions — do not silently pick one; ask. |

## Hard rules

1. **The engine is pure.** `engine/` must not import `node:*`, `fs`, `ws`, `express`, or touch
   `Date`, `Math.random`, `performance`, `window`, `document`. Time and randomness are injected.
2. **One rules implementation.** The client imports the engine; the server imports the engine. If you
   are about to write a second copy of a rule (a price, a rent, a phase check), stop.
3. **The UI renders `legalActions()`.** The dock must never offer an action the engine would reject.
   No conditionals in the client that re-derive rules.
4. **Every money movement is a `transfer()`** with a `cause`, and produces a log line. An unexplained
   cash change is a failing invariant, not a shortcut.
5. **Never automate a decision.** No auto-buy, auto-build, auto-bid, auto-liquidate. Turn expiry may
   skip a turn; it may never sell a player's assets.
6. **Every rule has a test named after it** (`E07 even build`). Bug fixes ship the failing test in the
   same commit.
7. **No new runtime dependency** without a note in the PR explaining what it replaces. No CSS
   framework. System fonts only. Client budget ≤ 120 KB gzip.
8. **No protected IP.** No Hasbro street names, card text, board art, logo, or trade dress — not in
   code, comments, fixtures, tests, or screenshots. See `docs/01-research-thesis.md#5-ip-posture`.
9. **No telemetry, analytics, or third-party runtime requests.** Ever.
10. **Accessibility is a merge criterion**, not a follow-up ticket: keyboard path, `aria-label` on
    every interactive element, contrast ≥ 4.5:1, reduced-motion honoured.

## Commands (target surface, M0+)

```bash
npm run dev        # client :5173 proxied to server :3000
npm run build && npm start
npm test           # unit + edge cases
npm run test:fuzz  # 20k-game invariant fuzz
npm run test:e2e   # Playwright
npm run sim 2000   # bot-vs-bot simulation
npm run replay <seed>
node scripts/validate-board.mjs board/vantage-city.json
```

## Style

- TypeScript strict + `noUncheckedIndexedAccess`; no `any` in the engine (use `unknown` + a guard).
- Commit messages: `engine: even-build on sell (E08)` — scope, what, and the ID it closes.
- Copy: plain, brief, refereeing. No emoji in game text. Errors name what *is* possible.
- CSS: design tokens only (`--bg`, `--ink`, `--accent`, …); no magic hex values in components.

## When in doubt

1. Does the rulebook say it? Check `docs/04`, then the sources it cites.
2. Does it fit the clutter budget? Check `docs/02 §2`.
3. Is it the *next decision*? If not, it belongs behind a sheet.
4. If two readings of a rule are defensible, add it to the edge-case register with a `[resolution]`
   note rather than making the behaviour accidental.
