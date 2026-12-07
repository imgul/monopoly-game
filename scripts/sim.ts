/**
 * Balance report: bot-vs-bot games over many seeds.
 *
 * Run with `npm run sim` (or `npm run sim -- --games 200 --players 4`). This is the measuring stick for
 * "is the game fun to play", not a test: it prints how often games finish, how long they last, which seat
 * wins and how much trading happens. The numbers in docs/09-bots.md come from this script.
 */

import { runSim } from '../engine/test/sim.ts';
import type { BotPreset } from '../engine/src/bot.ts';
import { hashState } from '../engine/src/hash.ts';

interface Args {
  games: number;
  players: number[];
  maxTurns: number;
  presets: BotPreset[];
  quiet: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { games: 40, players: [4], maxTurns: 800, presets: ['balanced'], quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    switch (flag) {
      case '--games':
        args.games = Number(value ?? args.games);
        i++;
        break;
      case '--players':
        args.players = (value ?? '4').split(',').map(Number);
        i++;
        break;
      case '--max-turns':
        args.maxTurns = Number(value ?? args.maxTurns);
        i++;
        break;
      case '--presets':
        args.presets = (value ?? 'balanced').split(',') as BotPreset[];
        i++;
        break;
      case '--quiet':
        args.quiet = true;
        break;
      default:
        throw new Error(`unknown flag ${flag}`);
    }
  }
  return args;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
}

const args = parseArgs(process.argv.slice(2));
const report: Record<string, unknown> = {};

for (const seats of args.players) {
  const rows: {
    seed: number;
    finished: boolean;
    turns: number;
    winner: string | null;
    winnerIndex: number;
    proposed: number;
    accepted: number;
    hash: string;
  }[] = [];

  for (let seed = 1; seed <= args.games; seed++) {
    const presets = Array.from({ length: seats }, (_, i) => args.presets[i % args.presets.length] ?? 'balanced');
    const result = runSim({ seed, players: seats, presets, maxTurns: args.maxTurns });
    const state = result.state;
    const winnerIndex = state.winner ? state.players.findIndex((p) => p.id === state.winner) : -1;
    rows.push({
      seed,
      finished: result.finished,
      turns: result.turns,
      winner: result.winner,
      winnerIndex,
      proposed: result.tradeStats.proposed,
      accepted: result.tradeStats.accepted,
      hash: hashState(state),
    });
    if (result.errors.length > 0) {
      console.error(`seed ${seed} (${seats}p) stopped: ${result.reason} — ${result.errors[0]}`);
    }
  }

  const finished = rows.filter((r) => r.finished);
  const turns = finished.map((r) => r.turns);

  // Seat advantage: how often each starting position wins, against the 1/seats baseline.
  const seatWins = Array.from({ length: seats }, (_, i) => rows.filter((r) => r.winnerIndex === i).length);
  const seatRate = seatWins.map((w) => Number(((w / Math.max(1, finished.length)) * seats).toFixed(2)));

  const summary = {
    players: seats,
    games: args.games,
    finished: `${finished.length}/${args.games}`,
    turns: { min: Math.min(...turns), p10: quantile(turns, 0.1), median: median(turns), p90: quantile(turns, 0.9), max: Math.max(...turns) },
    tradeOffers: rows.reduce((n, r) => n + r.proposed, 0),
    tradesAccepted: rows.reduce((n, r) => n + r.accepted, 0),
    seatWinRate: seatRate,
  };
  report[`${seats}p`] = summary;

  if (!args.quiet) {
    console.log(`\n${seats} players · ${args.games} games · presets ${args.presets.join('/')}`);
    console.log(`  finished        ${summary.finished}`);
    console.log(`  turns (p10/med/p90)  ${summary.turns.p10} / ${summary.turns.median} / ${summary.turns.p90}`);
    console.log(`  trade offers    ${summary.tradeOffers} (${summary.tradesAccepted} accepted)`);
    console.log(`  seat win rate   ${seatRate.join(' · ')}  (1.00 = even)`);
  }
}

console.log(`\n${JSON.stringify(report, null, 2)}`);
