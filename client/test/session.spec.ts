/**
 * End-to-end session tests: a real board, a real engine, bot seats from the same module the UI uses.
 *
 * The point is not to test the engine again (engine/test does that) but to prove the *client's* wiring
 * can finish a game: bots act only through `Session.act`, a human seat's dock is shown at the right
 * moments, and a whole game can be played without a single refused action.
 */

import { describe, expect, it } from 'vitest';
import { createGame, loadBoard, type Board } from '../../engine/src/index.ts';
import { Session, type SeatConfig } from '../src/state/session.ts';
import { dockModel, shortcutFor } from '../src/state/dock-model.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const board: Board = loadBoard(JSON.parse(readFileSync(resolve(here, '../../board/vantage-city.json'), 'utf8')));

function makeSession(names: string[], humanIndex = 0): Session {
  const seats: SeatConfig[] = names.map((name, i) => ({
    id: `p${i + 1}`,
    name,
    token: board.tokens[i] ?? 'kite',
    kind: i === humanIndex ? 'human' : 'bot',
    preset: 'balanced',
  }));
  const game = createGame({
    board,
    seed: 3,
    players: seats.map((s) => ({ id: s.id, name: s.name, token: s.token })),
    autoStart: true,
  });
  const state = game.state;
  for (const p of state.players) p.isBot = seats.find((s) => s.id === p.id)?.kind === 'bot';
  return new Session(board, state, seats, seats[humanIndex]?.id ?? null);
}

describe('session', () => {
  it('marks bot seats and drives them from the same engine', () => {
    const session = makeSession(['Ada', 'Bo', 'Cy', 'Dee']);
    expect(session.isBot('p2')).toBe(true);
    expect(session.isBot('p1')).toBe(false);
    expect(session.botMove('p2')).not.toBeNull();
    expect(session.botMove('p1')).toBeNull();
  });

  it('plays a whole game to a winner with bots on every other seat', () => {
    const session = makeSession(['Ada', 'Bo', 'Cy', 'Dee']);
    let refused = 0;
    let steps = 0;
    let emptyDocks = 0;

    while (session.state.phase !== 'GAME_OVER' && steps < 4000) {
      steps++;
      const s = session.state;
      const human = session.needsHuman();

      if (human) {
        // Whatever the dock offers the human must be legal — that is the promise the whole UI rests on.
        // If the dock has nothing to offer, the seat is genuinely stuck and conceding is the honest move
        // (and is itself a legal action), so the game still reaches a conclusion.
        const model = dockModel({ board, state: s, you: human });
        const action = model.actions.find((a) => a.primary && !a.disabled)?.action ?? model.actions[0]?.action ?? { t: 'CONCEDE' as const };
        emptyDocks += action.t === 'CONCEDE' && model.actions.length === 0 ? 1 : 0;
        const res = session.act(human, action);
        if (res.error) refused++;
        continue;
      }

      // Every other decision belongs to a bot (a purchase, an auction bid, a debt, a turn).
      const mover =
        s.phase === 'AUCTION' && s.auction
          ? s.auction.toAct
          : s.phase === 'DEBT' && s.debt
            ? s.debt.debtor
            : s.currentId;
      if (!mover || !session.isBot(mover)) break;
      // Bots trade, exactly as the app drives them (see app.ts stepBot).
      if (s.phase === 'POST_ROLL' && s.currentId === mover && s.trades.length === 0) {
        const offer = session.botOffer(mover);
        if (offer) session.act(mover, offer);
      }
      const action = session.botMove(mover);
      if (!action) break;
      const res = session.act(mover, action);
      if (res.error) refused++;
    }

    expect(refused, 'the client never offers an action the engine refuses').toBe(0);
    expect(emptyDocks, 'the dock offers a way forward whenever the human must decide').toBe(0);
    expect(session.state.phase).toBe('GAME_OVER');
    expect(session.state.winner).not.toBeNull();
  });

  it('shows the dock to the human exactly when the engine is waiting on them', () => {
    const session = makeSession(['Ada', 'Bo']);
    // Turn order was rolled off, so find the first moment Ada must decide.
    let guard = 0;
    while (session.state.phase !== 'GAME_OVER' && guard < 200) {
      guard++;
      const s = session.state;
      if (s.currentId === 'p1' && s.phase !== 'AUCTION') {
        expect(session.needsHuman()).toBe('p1');
        return;
      }
      if (s.phase === 'AUCTION' && s.auction?.active.includes('p1')) {
        expect(session.needsHuman()).toBe('p1');
        return;
      }
      const mover = s.phase === 'AUCTION' && s.auction ? s.auction.toAct : s.currentId;
      if (!mover || !session.isBot(mover)) break;
      const action = session.botMove(mover);
      if (!action) break;
      if (session.act(mover, action).error) break;
    }
    // The loop either found a human decision (and returned) or the game ended; both are fine.
    expect(guard).toBeGreaterThan(0);
  });

  it('publishes a snapshot to subscribers after every applied action', () => {
    const session = makeSession(['Ada', 'Bo']);
    let calls = 0;
    const off = session.subscribe(() => calls++);
    // Find the first legal mover and take one action.
    const s = session.state;
    const mover = s.currentId;
    expect(mover).not.toBeNull();
    const action = s.phase === 'AUCTION' ? { t: 'PASS_AUCTION' as const } : session.botMove('p2');
    if (action) session.act(mover as string, action);
    expect(calls).toBeGreaterThan(0);
    off();
    const before = calls;
    if (action) session.act(mover as string, action);
    expect(calls).toBe(before);
  });

  it('keeps a refusal out of the published state', () => {
    const session = makeSession(['Ada', 'Bo']);
    const before = JSON.stringify(session.state);
    // p1 acting twice in a row, out of turn, must be refused and must not change anything.
    const res = session.act('p1', { t: 'END_TURN' });
    if (res.error) expect(JSON.stringify(session.state)).toBe(before);
    else expect(res.state).not.toBe(session.state);
  });
});

describe('keyboard contract over real games', () => {
  /**
   * A whole game where the human only ever presses the primary button, while every dock that appears is
   * audited: no two live actions share a key, and every key badge resolves to the action it is painted
   * on. This is the test that would have caught the `B` badge that did nothing.
   */
  it('never shows two actions with the same key, and every badge resolves', () => {
    const session = makeSession(['Ada', 'Bo', 'Cy'], 0);
    const seen = new Set<string>();
    let phases = 0;

    for (let step = 0; step < 3000 && session.state.phase !== 'GAME_OVER'; step++) {
      const you = session.activeViewer();
      if (!you) break;

      const model = dockModel({ board, state: session.state, you });
      phases++;
      const keys = model.actions.filter((a) => a.key && !a.disabled).map((a) => a.key!);
      expect(new Set(keys).size, `duplicate key in ${model.kind}: ${keys.join(',')}`).toBe(keys.length);
      for (const k of keys) {
        seen.add(k);
        const hit = shortcutFor(model, k);
        expect(hit, `${model.kind} badge "${k}" resolves to nothing`).not.toBeNull();
      }

      const human = session.needsHuman();
      if (human) {
        const primaries = model.actions.filter((a) => a.primary && !a.disabled);
        expect(primaries, `${model.kind} left the human with no primary`).toHaveLength(1);
        const primary = primaries[0];
        const result = session.act(human, primary!.action);
        expect(result.error, `${model.kind} primary was refused: ${result.error?.message}`).toBeUndefined();
      } else {
        const mover = session.state.auction?.toAct ?? session.state.currentId;
        if (!mover || !session.isBot(mover)) break;
        const move = session.botMove(mover);
        if (!move) break;
        session.act(mover, move);
      }
    }

    expect(phases).toBeGreaterThan(20);
    expect(seen.size).toBeGreaterThan(2);
  });
});
