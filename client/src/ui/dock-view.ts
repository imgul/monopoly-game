/**
 * The dock (docs/07 §4): a pure projection of `dockModel()`.
 *
 * It renders context → actions, and nothing else. If a decision needs more than one button plus an
 * escape hatch, that decision belongs in a sheet, not here. This is the file that keeps the UI *simple*
 * in the sense the product requires: one next action, always, with a reason when it is unavailable.
 */

import type { Action } from '../../../engine/src/index.ts';
import type { DockModel, DockSheet } from '../state/dock-model.ts';
import { h, fill } from './dom.ts';

export interface DockView {
  el: HTMLElement;
  render(model: DockModel, handlers: DockHandlers): void;
  /** collapse to context + primary so the board can breathe (phones only; docs/07 §12.3) */
  setPeeking(peek: boolean): void;
  readonly peeking: boolean;
  /**
   * The story feed: what has happened, newest first. The dock was a mostly-empty column with one
   * button at the bottom, which is a lot of screen for very little — this is what fills it, and it is
   * also the answer to "I looked away and missed three turns".
   */
  setFeed(rows: { text: string; tone: string; who: string }[]): void;
}

export interface DockHandlers {
  onAction(action: Action): void;
  /** a dock button that opens a sheet instead of acting (trade) */
  onOpenSheet(sheet: DockSheet): void;
}

export function createDockView(): DockView {
  const el = h('aside', { class: 'dock', 'aria-label': 'Actions' });
  const head = h('div');
  const actions = h('div', { class: 'dock-actions' });

  /**
   * The handle only exists for touch. It is a real button so it can be found and pressed without a
   * drag, which matters for anyone using a switch or a screen reader on a phone.
   */
  // The panel above the controls: whose turn it is now, and what just happened.
  const nowLine = h('div', { class: 'dock-now' });
  const feedBox = h('ol', { class: 'dock-feed', 'aria-label': 'What just happened' });

  const handle = h('button', {
    class: 'dock-handle',
    type: 'button',
    'aria-label': 'Show or hide the extra actions',
    'aria-expanded': 'true',
  });

  let peek = false;
  const setPeeking = (next: boolean) => {
    peek = next;
    el.classList.toggle('peeking', next);
    handle.setAttribute('aria-expanded', next ? 'false' : 'true');
  };
  handle.addEventListener('click', () => setPeeking(!peek));

  function render(model: DockModel, handlers: DockHandlers): void {
    fill(
      head,
      h('div', { class: 'context', 'aria-live': 'polite' }, model.context),
      model.detail ? h('div', { class: 'detail' }, model.detail) : null,
    );

    const byId = new Map<string, HTMLElement>();
    for (const a of model.actions) {
      const label = h('span', {}, a.label);
      const btn = h(
        'button',
        {
          class: `btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}${!a.primary && !a.danger ? ' ghost' : ''}`,
          type: 'button',
          'data-dock': a.id,
          'aria-keyshortcuts': a.key ?? null,
          disabled: a.disabled ? true : null,
        },
        label,
        a.key && a.primary ? h('span', { class: 'key', 'aria-hidden': 'true' }, a.key.toUpperCase()) : null,
      );
      btn.addEventListener('click', () => {
        if (a.sheet) handlers.onOpenSheet(a.sheet);
        else handlers.onAction(a.action);
      });
      byId.set(a.id, btn);
    }

    // The danger action is isolated from the primary by a rule and real space (P2).
    const normal = model.actions.filter((a) => !a.danger).map((a) => byId.get(a.id)!);
    const danger = model.actions.filter((a) => a.danger).map((a) => byId.get(a.id)!);

    const extras = normal.slice(1).map((node) => h('div', { class: 'dock-extra dock-less' }, node));
    const dangerBlock = danger.length ? [h('div', { class: 'dock-rule dock-less' }), ...danger] : [];
    fill(actions, ...normal.slice(0, 1), ...extras, ...dangerBlock);
  }

  const setFeed = (rows: { text: string; tone: string; who: string }[]) => {
    fill(
      feedBox,
      ...rows.slice(0, 6).map((r) =>
        h('li', { class: `feed-row ${r.tone}`, 'data-who': r.who }, h('span', {}, r.text)),
      ),
    );
    nowLine.textContent = rows[0]?.text ?? '';
  };

  fill(el, handle, nowLine, head, feedBox, actions);
  return {
    el,
    render,
    setPeeking,
    setFeed,
    get peeking() {
      return peek;
    },
  };
}
