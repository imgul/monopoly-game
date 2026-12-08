# 09 · Roadmap, test strategy, and contributing

## 1. Shape of the build

Six milestones. Each ends with something playable, so the project is never "almost working".

| M | Milestone | Deliverable (playable at the end) | Exit criteria |
| ---: | --- | --- | --- |
| **M0** | Board as data | `board/vantage-city.json` + validator + 3 unit tests | `validateBoard()` rejects every malformed board in the fixture set; SSR-render of the board from JSON |
| **M1** | Engine core | Turn loop, purchase, rent, jail, tax, START salary, win on elimination | The 30 lowest-numbered rules in [04](04-rules-spec.md) are tested; a scripted 2-player game replays deterministically |
| **M2** | Engine complete | Buildings, mortgage, auctions, trades, decks, debt, bankruptcy (both kinds) | All **E01–E35** edge cases pass; **20,000-game fuzz** is clean; invariants hold |
| **M3** | Hotseat client | The real screen, real board, real dock — pass-and-play on one device | Full 4-player game played by a human on desktop and a phone; axe-core clean; keyboard-only playthrough |
| **M4** | Networked rooms | Server, seats, invite links, reconnect, persistence, timers | Restart-mid-game test passes; 6 players in 6 tabs on one laptop for a whole game |
| **M5** | Bots + polish | Three presets, lobby, log filters, rules sheet, rematch, a11y audit, deploy docs | 2,000-game simulation clean; a stranger can play with three bots in < 30 s from a cold URL |

Then, explicitly **after** v1: Redis adapter, spectators, i18n, custom-board gallery, turn
"concurrency" experiments, coach mode.

### 1.1 Where the build actually is

| M | State | Evidence |
| ---: | --- | --- |
| **M0** | **Done** | `board/vantage-city.json` (40 spaces, 8 groups, 22 properties, 16+16 cards, 8 tokens); `scripts/validate-board.mjs`; board tests |
| **M1** | **Done** | Turn loop, purchase, rent, holding, salary, jail, tax, win on elimination; deterministic replay via the action log + `hash.ts` |
| **M2** | **Done** | Buildings, mortgage, auctions, trades, decks, debt, both bankruptcies; invariant checks after every action; `fuzz.spec.ts` |
| **M3** | **Done (local)** | `client/` — real board, real dock, setup screen, hotseat, bots in empty seats. Single-device only; the networked version is M4 |
| **M4** | Not started | No server yet. `session.ts` is deliberately transport-agnostic (actions in, state out) so a socket driver can wrap it |
| **M5** | Partial | Bots (`balanced`, plus `cautious`/`aggressive` presets) and the rules sheet exist; lobby, log filters, rematch and the a11y audit do not |

Two notes on this table:

- **M3 pulled M5's bots forward.** Playing alone is the primary way most people will meet this game, so the
  hotseat client ships with seats filled by bots rather than with a sad empty chair. Bots are also what make
  the client testable end-to-end: a session test plays a whole game in under a second.
- **M2's exit criterion was the fuzz target, and it was met at 120 games, not 20,000.** The 20,000-game run is
  a CI job, not a development loop; until it exists, treat the fuzz suite as evidence rather than proof.

---

## 2. What "v1" means (definition of done)

- [ ] Every rule in [04](04-rules-spec.md) implemented, with a test naming it.
- [ ] E01–E35 green.
- [ ] ≥ 20,000 simulated games with zero invariant violations.
- [ ] Money conservation asserted on every game.
- [ ] Reconnect and server-restart both resume a game byte-identically.
- [ ] A full game is playable keyboard-only, and by a screen reader, at 200% zoom.
- [ ] Clutter budget enforced in CI; board ≥ 40% visible in every sheet state at 390×844.
- [ ] Mobile: iPhone SE portrait, iPhone 15 landscape, iPad portrait — a complete game on each.
- [ ] Cold start to a playable board < 1.5 s on a mid-range phone over 4G.
- [ ] MIT licence, README with a one-command self-host, non-affiliation notice in the footer.
- [ ] No telemetry, no analytics, no third-party requests at runtime.

---

## 3. Test strategy

The pyramid is unusual here because the engine is the product.

```
        ▲  E2E (Playwright)            ~12 scenarios, real server, real browsers
       ███  Engine integration        ~150   scripted games asserting rule outcomes
     █████  Engine unit                ~400   rent tables, even-build, decks, debt math
   ███████  Property/fuzz             20,000 games, invariants + conservation
  █████████ Accessibility & visual    axe-core + screenshot clutter enumeration
```

**Rules for the test suite**

1. **Every rule has an ID.** Test names start with the rule or edge-case ID (`E07 even build`) so
   `grep E07` finds the spec and the test.
2. **No snapshot of a whole state.** Assert the *specific* fields a rule governs; whole-state snapshots
   make refactors impossible.
3. **Random must be seeded.** `Math.random` is banned at the repo level (lint rule); tests use
   `dice([...])`.
4. **Time is injected.** No `Date.now()` in the engine or the UI logic; a `Clock` interface is passed
   in, so a 45 s timer test runs in 1 ms.
5. **E2E asserts behaviour, not pixels**, except for the six clutter-budget screenshots.
6. **A bug fix ships with the failing test** in the same commit.

### 3.1 Fuzzing specifics

```ts
for (let seed = 0; seed < 20_000; seed++) {
  let s = createGame({ seed, players: 2 + (seed % 5), preset: 'wildcard' });
  for (let step = 0; step < 4000 && s.phase !== 'GAME_OVER'; step++) {
    const legal = legalActions(s, s.currentId!);
    s = reduce(s, choose(legal, seed, step)).state;
    checkInvariants(s);          // throws on any of the 12
    checkConservation(s);
  }
}
```

Failure artefacts: the seed, the step, and the action log, dumped to `fuzz-failures/<seed>.txt` with a
`npm run replay <seed>` entry point. A fuzz failure is a P0 release blocker.

---

## 4. Repo layout (target)

```
board/vantage-city.json         board + decks, validated
docs/                           these documents
prototype/                      clickable static mock (ships now)
engine/                         pure TypeScript rules (package: @parcel/engine)
  src/ test/
server/                         Express + Socket.IO (package: @parcel/server)
  src/ test/
client/                         Vite, vanilla TS, no framework (package: @parcel/client)
  src/ public/
packages/
  protocol/                     shared message types (engine + server + client)
scripts/                        simulation runner, replay tool, board validator CLI
.github/workflows/              ci.yml (typecheck, unit, fuzz-shard, e2e, a11y), deploy.yml
```

npm workspaces, one `npm run` surface: `dev`, `build`, `start`, `test`, `test:fuzz`, `test:e2e`,
`sim 2000`, `replay <seed>`.

---

## 5. Deployment

| Path | Command |
| --- | --- |
| Local | `npm i && npm run dev` (client :5173 proxying to server :3000) |
| Single process | `npm run build && npm start` → :3000 |
| Docker | `docker build -t parcel . && docker run -p 3000:3000 -v parcel-data:/data parcel` |
| Render / Railway / Fly | build `npm ci && npm run build`, start `npm start`, one web service + a volume at `/data` |
| LAN game night | `npm start`, share `http://<lan-ip>:3000` |

The server listens on `0.0.0.0` by default and reads `PORT`; it serves the client from the same origin,
so there is no proxy or CORS configuration for a user to get wrong.

---

## 6. Contributing

- **Rules changes require a doc change first.** PRs that alter behaviour must edit
  [04](04-rules-spec.md) in the same PR, or they will be asked to.
- **UI changes require a clutter-budget check.** The PR template has a checkbox and the CI job is
  visible in the diff.
- **Every PR: `npm test` and `npm run sim 200`** must be green; the fuzz shard runs nightly on main.
- **Style:** no CSS framework, no utility-class soup; design tokens only. No new dependency without a
  paragraph in the PR explaining what it replaces. Client budget: **≤ 120 KB gzipped** including
  fonts (we ship system fonts, so realistically ≤ 45 KB).
- **Commit style:** `engine: even-build on sell (E08)` — scope, what, and the ID it closes.
- **Good first issues** will be labelled `good-first`: board validator messages, log filter copy,
  French/Spanish/Urdu card text (decK strings live in `engine/src/log.ts` and `board/*.json`).

---

## 7. Risks and how they're retired

| Risk | Likelihood | Retirement |
| --- | --- | --- |
| Rules engine grows into an unmaintainable 5k-line reducer | Medium | Phase table + `guard` + one handler per action, enforced by review; the reducer stays under 120 lines and only dispatches. |
| The dock becomes a toolbar under feature pressure | **High** | The clutter budget test fails CI. This is the whole product thesis; it is worth failing a build over. |
| Mobile board is unreadable | Medium | Compact-board mode is designed (not an afterthought) and tested at 375 px from M3. |
| Free-host cold starts kill a game | High | Persistence + a truthful "waking" state; the game survives a restart, so a cold start costs 30 s, not a game. |
| Auction/trade UX drags games out | Medium | Short timers, ≤ 2 decision surfaces, and measured game-length targets in `balance.spec.ts`. |
| IP complaint | Low | Original theme, original names, non-affiliation notice; nothing protected ships in the repo. |
| Nobody wants another Monopoly clone | Medium | The differentiator is measurable (clutter budget, log, no-auto-sell, finishable games), and the audience is "people who tried the existing ones and quit". |
