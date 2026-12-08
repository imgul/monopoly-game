/**
 * The settlement card (docs/07 §12.4).
 *
 * The single biggest readability problem in the first screenshots was that a bot's whole turn happened
 * in a few hundred milliseconds: rent was charged, cash changed, and the only trace was a status line
 * that had already been replaced. A player could not follow the game.
 *
 * So every consequential event now gets a **card** in the middle of the board — "Ada pays Dee $625
 * rent" — which holds the screen for a beat before the next thing happens. It is the same idea as a
 * slot machine's payout, and it is why the bot pace can feel deliberate without simply being slow.
 *
 * The card is *additive*: it never blocks an action, never takes focus, and is announced politely to a
 * screen reader. If it fails to appear, the log and the status line still carry every fact.
 */

export type SettlementTone = 'gain' | 'loss' | 'neutral' | 'won';

export interface Settlement {
  /** big line: who and what */
  title: string;
  /** optional second line: the arithmetic or the consequence */
  detail?: string;
  tone: SettlementTone;
  /** who to colour the card for */
  player?: string | null;
}

export interface OverlayView {
  el: HTMLElement;
  /** show a settlement for `ms`; a newer call replaces the current one */
  push(s: Settlement, ms?: number): Promise<void>;
  clear(): void;
  /** true while a card is on screen, which the bot pacer uses to wait its turn */
  readonly busy: boolean;
}

export function createOverlay(): OverlayView {
  const el = document.createElement('div');
  el.className = 'settle-layer';
  el.setAttribute('aria-live', 'polite');

  const card = document.createElement('div');
  card.className = 'settle-card';
  el.append(card);

  let timer = 0;
  let busy = false;
  let rejectPending: (() => void) | null = null;

  const clear = () => {
    window.clearTimeout(timer);
    card.classList.remove('in');
    busy = false;
    rejectPending?.();
    rejectPending = null;
  };

  const push = (s: Settlement, ms = 1150): Promise<void> => {
    window.clearTimeout(timer);
    rejectPending?.();
    rejectPending = null;
    busy = true;

    card.className = `settle-card ${s.tone} in`;
    card.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = s.title;
    card.append(title);
    if (s.detail) {
      const detail = document.createElement('span');
      detail.textContent = s.detail;
      card.append(detail);
    }
    if (s.player) card.setAttribute('data-player', s.player);
    else card.removeAttribute('data-player');

    // Restart the entrance if a card is already on screen.
    card.classList.remove('in');
    void card.offsetWidth;
    card.classList.add('in');

    return new Promise<void>((resolve) => {
      rejectPending = resolve;
      timer = window.setTimeout(() => {
        card.classList.remove('in');
        busy = false;
        rejectPending = null;
        resolve();
      }, ms);
    });
  };

  return {
    el,
    push,
    clear,
    get busy() {
      return busy;
    },
  };
}
