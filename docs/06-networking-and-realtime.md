# 06 · Networking & realtime

**Architecture:** one Node process. Express serves the built client and a small JSON API; Socket.IO
carries the game. The server is authoritative for every rule; clients send intents and render state.

```
browser ──HTTP──▶ static client ──WS──▶ room registry ──▶ engine.reduce()
                                            │
                                            └──▶ room journal (NDJSON on disk)
```

Why Socket.IO rather than raw `ws`: automatic reconnect with backoff, transport fallback for
restrictive networks, rooms, and per-event acks (needed for action receipts). The cost is ~40 KB.

Why not WebRTC/P2P (`polypoly`-style): P2P makes the host a trust boundary (a modified client can
cheat) and requires a TURN server on hostile networks. We want a server anyway for persistence.

---

## 1. Transport and deployment shape

| Concern | Decision |
| --- | --- |
| Hosting | One web service (Render/Fly/Railway/Coolify), or `docker run`, or a LAN box |
| State store | In-process memory + NDJSON journal. Redis adapter optional for multi-instance (later). |
| Sticky sessions | Not required while single-instance |
| Static assets | Served by the same process, immutable-hashed, `Cache-Control: public, max-age=31536000` |
| Health | `GET /healthz` → `{ ok, rooms, uptime, commit }`; used by hosts and by the UI's cold-start banner |
| Config | Env: `PORT`, `ORIGIN`, `MAX_ROOMS`, `JOURNAL_DIR`, `SEED_SALT`, `BOT_ENABLED`, `TURN_TIMER` |
| CORS | Not needed: same origin. If a dev server is used, Vite proxies `/api` and `/ws`. |

The single-process choice is deliberate and is stated in the README: it removes CORS, removes a
database, and makes "one URL to share" true. `polypoly` and `Poorup` independently arrived at the same
conclusion.

---

## 2. Identity: seats, not accounts

- The server issues **`seatId`** (opaque, 128-bit, crypto-random) at first join and stores a hash of it
  with the seat.
- The client stores `{ roomCode, seatId }` in **`localStorage`** (browser) and **`sessionStorage`**
  (tab). On connect, it presents the seat token from the medium with the strongest claim:
  1. `window.name` / tab-scoped token → this tab's seat (survives F5, invisible to other tabs),
  2. `sessionStorage` → this tab,
  3. `localStorage` → this browser's most recent seat in that room.
  This ordering is the one thing `jesujo5/monopoly` got exactly right and we copy it explicitly.
- **Seat takeover:** if a seat already has a live socket and the same token connects from a new tab,
  the oldest connection receives `SEAT_TAKEN` with a "Use here" button; it does not silently
  disconnect, because silently disconnecting a friend is worse than a duplicate.
- No passwords, no email, no profile. A display name and a token.
- **Host** is a role on a seat, not a separate identity. It transfers to the next connected seat if the
  host leaves.

---

## 3. Protocol

All messages are JSON. Every client→server game message carries a **`seq`** (a per-seat monotonically
increasing integer) and an idempotency `opId` so a retried send is not applied twice.

### 3.1 Client → server

```ts
type ClientMsg =
  | { t: 'HELLO';     room: string; seat?: string; name?: string; token?: string;
                      ack: string }                       // → WELCOME | REJECT
  | { t: 'JOIN';      room: string; name: string; token: string }
  | { t: 'CREATE';    name: string; settings: Settings }
  | { t: 'READY';     ready: boolean }
  | { t: 'START' }                                          // host only
  | { t: 'ACTION';    opId: string; seq: number; action: Action }
  | { t: 'CHAT';      text: string }                        // ≤ 280 chars, rate-limited
  | { t: 'PING';      at: number };                         // latency + clock offset
```

### 3.2 Server → client

```ts
type ServerMsg =
  | { t: 'WELCOME';   you: PlayerId; seat: string; state: GameState; events: Event[] }
  | { t: 'REJECT';    code: 'ROOM_FULL'|'GAME_STARTED'|'BAD_SEAT'|'RATE_LIMIT'; message: string }
  | { t: 'STATE';     state: GameState; events: Event[]; hash: string; seq: number }
  | { t: 'ACK';       opId: string; ok: true }
  | { t: 'NACK';      opId: string; code: string; message: string }   // plain-language reason
  | { t: 'PRESENCE';  players: { id: PlayerId; connected: boolean; name: string }[] }
  | { t: 'CHAT';      from: PlayerId; text: string; at: number }
  | { t: 'TOAST';     kind: 'join'|'leave'|'disconnect'|'reconnect'; player: PlayerId }
  | { t: 'SEAT_TAKEN'; room: string }
  | { t: 'PONG';      at: number };
```

**State vs. events.** The authoritative unit is the whole `state` plus the `events` that produced the
last transition. The client's job is to animate the events, then adopt the state. Because state is
small (a 6-player game is ~8 KB of JSON) we send the whole thing rather than deltas. This makes
reconnect trivial (one message) and eliminates a whole class of patch bugs; at 60 actions per minute
it is ~8 KB/s per player, which is nothing.

**`hash`** is included so the client can detect divergence: if `hash(stateFromServer) !== hash(state)`
on the client's own engine copy, the client hard-reloads its state from the server and reports a
`STATE_DIVERGENCE` telemetry-free log line to console. Never trust the client's copy, but always
notice when it is wrong.

---

## 4. Reconnect and presence

- `PRESENCE` is broadcast on every connect/disconnect, debounced 250 ms so flapping doesn't spam.
- A disconnected player's **turn timer keeps running** (see §5). Their seat is held for the whole game;
  seats are never recycled.
- On reconnect the client sends `HELLO` with the seat token; the server replies `WELCOME` with the
  full state and the last 50 events so the client can render the log immediately.
- If the seat token is unknown (e.g. the room was archived), the client falls back to
  "game not found — ask the host for a new invite", never silently into a new seat.
- **Multi-tab:** each tab is a distinct ephemeral connection but the same seat; the server marks the
  newest connection as the *controller* and downgrades older ones to read-only "watch" mode, with a
  banner offering "Use here".

---

## 5. Timers

Timers are **server-side**, shipped to the client as absolute deadlines (`turnDeadlineAt`) so a
slow/lagging client cannot extend or shorten a turn. The client renders a countdown from its own clock
corrected by `PING` offset.

| Timer | Default | Behaviour on expiry |
| --- | --- | --- |
| Turn | 45 s + 15 s **time bank** per player per game | First expiry burns the time bank and restarts at 45 s. Second expiry: **skip** the turn (roll if required, resolve landing, then end). Never liquidate, never auto-buy, never auto-bid. |
| Purchase decision | 30 s | Treated as **decline** → auction. |
| Auction | 20 s per bid, 90 s hard cap | Highest bid wins. |
| Trade offer | 60 s | Expires. |
| Lobby idle | 30 min | Room archived. |
| Disconnected | turn timer only | Seat held indefinitely; host may replace with a bot (see §7). |

**Design rationale:** the complaint we are answering is not "turns take too long"; it is *"auto-sell
when you run out of time literally ruins games."* So expiry never disposes of assets. If a player is
present but slow, they get the time bank, and the dock shows "Bo is thinking · 0:32" rather than a
scary red number. Time pressure is a legibility feature, not a punishment.

Optional `turns.concurrent` = off. There is exactly one turn at a time.

---

## 6. Room lifecycle and persistence

```
CREATED ──▶ LOBBY ──start──▶ PLAYING ──▶ FINISHED ──(everyone leaves)──▶ ARCHIVED
   │                            │
   └──(empty 30 min)──▶ ARCHIVED
```

- **Journal.** Every applied action is appended to `JOURNAL_DIR/<roomId>.ndjson` as
  `{"seq":n,"opId":"…","player":"p2","action":{…},"hash":"…"}`. A period snapshot (every 25 actions)
  stores the full state. Worst case on boot: read a snapshot and replay ≤ 25 actions.
- **Cost control.** A finished room is kept for 24 h (so people can look at the final board), then the
  journal is deleted. Lobbies are in memory only.
- **Restart test in CI:** start server → play 40 actions → SIGKILL → start → reconnect → assert state
  hash equality.
- **Room codes** are 6 characters from an unambiguous alphabet (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`,
  excluding `I O 0 1`), checked against the live registry, with an invite URL `/<code>`.
- **Room discovery** is opt-in: the lobby lists rooms whose host ticked "public". Private is the
  default, because a link that anyone can find is not an invitation.
- **Capacity:** `MAX_ROOMS` (default 500) and a per-IP create rate limit (5/minute) to keep a free
  instance from being trivially exhausted.

---

## 7. Bots on the wire

A bot is a client that lives **inside** the server process but speaks the same `ACTION` path through
the same `guard`. It is not a privileged code path — there is one rules implementation.

- A bot seat acts after a humanising delay (700–1800 ms, seeded) so the table can read what happened.
- `BOT_ENABLED` defaults on. `botTakeover` (optional) lets the host replace a disconnected seat with a
  conservative bot; the human reclaims by reconnecting.
- Bots never see hidden information (there is none in this game; decks are the only hidden state, and
  bots draw from the same shuffled deck as everyone).

See [08 · Bots](08-bots.md).

---

## 8. Security and fairness

| Threat | Mitigation |
| --- | --- |
| Forged action (e.g. buying someone's property) | Every action re-validated by `guard` against server state and the sender's seat. |
| Acting out of turn | Same. `guard` checks the actor. |
| Bid above cash | Server re-derives cash; `NACK` with the actual figure. |
| State tampering | The server never accepts client state. `hash` is diagnostic only. |
| Chat abuse | 280 chars, 1 msg/2 s, no HTML (rendered as text), no link previews, block list per room. |
| Name abuse | 16 chars, stripped of control chars/zero-width, and a small reserved-name list. |
| Room enumeration | Private by default; codes are 6 × 32 bits ≈ 1.07 B combinations. |
| DoS | Per-IP connection cap, per-room action rate cap (20/s), payload size cap (16 KB). |
| Passive observation | TLS via the host; `wss://` automatically when the page is HTTPS. |
| Cheating by collusion | Not preventable (it is a party game); we do prevent *asset gifting during a debt* (E14) because that is the one degenerate case. |

No accounts means no auth. That is a stated design choice, not an omission: the worst a hostile
stranger can do is lose a game of Monopoly with you.

---

## 9. Client-side state model

```
ws ──▶ inbox queue ──▶ event player (animations, ~2 s max) ──▶ engine state (adopted)
                 └──▶ log append
dock ◀── legalActions(state, you) ──▶ sheet renderer
```

- Only one animation queue; a burst of messages collapses to the latest state with a
  "skip animations" affordance.
- Optimistic UI is intentionally **not** used for money movement. The only optimistic interactions are
  hover/focus, opening a sheet, and typing a bid. A roll of the dice waits for the server (with a
  spinning die that is *honest* — it does not fabricate an outcome).
- Offline: a banner ("Reconnecting… your game is safe") and the last known board, frozen, with
  `aria-live` status. No gameplay continues locally.

---

## 10. Load targets

| Metric | Target |
| --- | --- |
| 6-player room, action broadcast | < 30 ms p95 server-side |
| Server memory, 100 active rooms | < 120 MB |
| Cold start to playable | < 1.5 s (no framework, one JS bundle) |
| Reconnect to rendered board | < 400 ms |
| Concurrent rooms on a 512 MB instance | 200+ |
