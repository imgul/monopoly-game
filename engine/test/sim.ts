/**
 * Bot-vs-bot simulation harness. Used by the fuzz suite, the balance measurements and `npm run sim`.
 */

import { botAction, botTradeOffer, makeBot, type BotPreset, type BotSeat } from '../src/bot.ts';
import { createGame, reduce, loadBoard, type Board, type GameState, type PlayerId } from '../src/index.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const BOARD_PATH = resolve(HERE, '../../board/vantage-city.json');
let cachedBoard: Board | null = null;

function boardForTests(): Board {
  if (!cachedBoard) cachedBoard = loadBoard(JSON.parse(readFileSync(BOARD_PATH, 'utf8')));
  return cachedBoard;
}

export interface SimOptions {
  /** called before every action (used to trap a failing state) */
  onStep?: (s: GameState, action: import('../src/index.ts').Action, by: PlayerId, board: Board) => void;
  seed: number;
  players?: number;
  presets?: BotPreset[];
  maxActions?: number;
  /** cap on turns, so a pathological seed cannot run forever */
  maxTurns?: number;
  settings?: Record<string, unknown>;
}

export interface SimResult {
  /** trade offers proposed / accepted / declined during the run */
  tradeStats: { proposed: number; accepted: number };
  state: GameState;
  board: Board;
  actions: number;
  turns: number;
  finished: boolean;
  reason: 'last-standing' | 'round-cap' | 'action-limit' | 'turn-limit' | 'stuck';
  winner: PlayerId | null;
  errors: string[];
}

const PRESETS: BotPreset[] = ['balanced', 'aggressive', 'cautious', 'wildcard'];

/**
 * Plays a game to completion. This is the engine's integration test and its performance benchmark.
 */
export function runSim(opts: SimOptions): SimResult {
  const n = opts.players ?? 4;
  const presets = opts.presets ?? PRESETS;
  const players = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay'][i] as string,
    token: ['kite', 'teapot', 'compass', 'paperclip', 'bell', 'lantern'][i] as string,
  }));

  const board = boardForTests();
  const { state: start } = createGame({
    board,
    seed: opts.seed,
    players,
    autoStart: true,
    ...(opts.settings ? { settings: opts.settings as never } : {}),
  });

  let bots: BotSeat[] = players.map((p, i) =>
    makeBot(p.id, presets[i % presets.length] as BotPreset, (opts.seed + i * 7919) | 0),
  );

  let s = start;
  let actions = 0;
  let errors: string[] = [];
  const maxActions = opts.maxActions ?? 8000;
  const maxTurns = opts.maxTurns ?? 600;

  let lastProposalTurn = -1;
  const tradeStats = { proposed: 0, accepted: 0 };

  while (s.phase !== 'GAME_OVER' && actions < maxActions && s.turn < maxTurns) {
    const mover = s.phase === 'AUCTION'
      ? s.auction?.active.find((id) => bots.some((b) => b.id === id))
      : s.currentId;

    if (!mover) {
      // Nobody can act: an auction with no eligible bidder, or a state we do not understand.
      errors.push(`stuck in ${s.phase} with no mover`);
      break;
    }

    const bot = bots.find((b) => b.id === mover);
    if (!bot) {
      errors.push(`no bot for ${mover}`);
      break;
    }

    // A bot proposes a trade when it can complete a set (once per turn, if the table is idle).
    if (
      s.phase === 'POST_ROLL' && s.currentId === bot.id && s.trades.length === 0 &&
      lastProposalTurn !== s.turn
    ) {
      const draft = botTradeOffer(board, s, bot);
      if (draft) {
        lastProposalTurn = s.turn;
        opts.onStep?.(s, { t: 'PROPOSE_TRADE', draft }, bot.id, board);
        const res = reduce(board, s, { t: 'PROPOSE_TRADE', draft }, { id: bot.id, system: false });
        if (!res.error) {
          s = res.state;
          actions++;
          tradeStats.proposed++;
        }
      }
    }

    const decision = botAction(board, s, bot);
    if (!decision) {
      errors.push(`bot ${bot.id} produced no action in ${s.phase}`);
      break;
    }
    bots = bots.map((b) => (b.id === decision.bot.id ? decision.bot : b));

    opts.onStep?.(s, decision.action, bot.id, board);
    const res = reduce(board, s, decision.action, { id: bot.id, system: false });
    if (decision.action.t === 'ACCEPT_TRADE' && !res.error) tradeStats.accepted++;
    if (res.error) {
      errors.push(`refused ${decision.action.t} by ${bot.id}: ${res.error.message}`);
      break;
    }
    s = res.state;
    actions++;
  }

  const finished = s.phase === 'GAME_OVER';
  const reason: SimResult['reason'] = finished
    ? s.standings && s.settings.roundCap !== null
      ? 'round-cap'
      : 'last-standing'
    : actions >= maxActions
      ? 'action-limit'
      : s.turn >= maxTurns
        ? 'turn-limit'
        : 'stuck';

  return { state: s, board, actions, turns: s.turn, finished, reason, winner: s.winner, errors, tradeStats };
}
