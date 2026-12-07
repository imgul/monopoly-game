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

    fill(actions, ...normal, ...(danger.length ? [h('div', { class: 'dock-rule' }), ...danger] : []));
  }

  fill(el, head, actions);
  return { el, render };
}
