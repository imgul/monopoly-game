/**
 * Money and copy formatting.
 *
 * All user-facing game copy lives in one place so it is testable and translatable (docs/05 §6).
 * Keep sentences short and refereeing in tone (docs/02 §5).
 */

export const fmtMoney = (n: number): string => `$${n.toLocaleString('en-US')}`;
export const fmtSigned = (n: number): string => (n < 0 ? `−${fmtMoney(-n)}` : `+${fmtMoney(n)}`);

export function fmtCashDelta(amount: number): string {
  return amount < 0 ? `−${fmtMoney(-amount)}` : `+${fmtMoney(amount)}`;
}

export function moneyRange(a: number, b: number): string {
  return a === b ? `$${a}` : `$${a}–${b}`;
}
