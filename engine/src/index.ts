/**
 * @parcel/engine — the public surface.
 *
 * Consumers (server, client, bots, tests) import from here only. There is no second rules
 * implementation anywhere in the project (docs/05 §1).
 */

// --- construction -------------------------------------------------------------------------------
export { createGame, startGame, setConnected, expireTurn, tryAction, type CreateGameOptions } from './setup.ts';
export { createLobby, rollOff, emptyTiles, emptyDecks, DEFAULT_SETTINGS, cardOf, type NewGameOptions, type NewPlayer } from './state.ts';
export { loadBoard, BoardError, ownable, ownableIndices, propertiesInGroup, groupOf, allGroups, countType, nearestOfType } from './board.ts';

// --- the reducer and the authority layer ---------------------------------------------------------
export { reduce, type ReduceOptions } from './reduce.ts';
export { guardAction, legalActions, primaryAction, SYSTEM, spectator, type Actor } from './guard.ts';
export { checkInvariants, assertInvariants } from './invariants.ts';

// --- rules the client also needs (inspection, previews, the debt panel) --------------------------
export {
  computeRent,
  canBuild,
  canSellHouse,
  canSellHotel,
  canMortgage,
  canUnmortgage,
  unmortgageCost,
  liquidationValue,
  netWorth,
  ownsGroup,
  groupTiles,
  groupHasBuildings,
  groupHasMortgage,
} from './rules.ts';
export { canDeclareBankruptcy, liquidationCeiling, raiseSuggestions } from './debt.ts';
export { validateTradeDraft } from './trade.ts';

// --- utilities ----------------------------------------------------------------------------------
export { fmtMoney, fmtSigned, fmtCashDelta, moneyRange } from './format.ts';
export { at, player, current, ownedTiles, solvent, levelOf } from './util.ts';
export { rollDice, nextDie, shuffle, scriptedDice, mixSeed } from './rng.ts';

// --- types --------------------------------------------------------------------------------------
export type * from './types.ts';
export { BOARD_SIZE, BANK_HOUSES, BANK_HOTELS, GO_FINE } from './types.ts';

export { stableStringify, hashState } from './hash.ts';
