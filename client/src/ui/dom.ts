/**
 * The smallest possible DOM helper. No virtual DOM, no templates, no framework: elements are built
 * once per render from plain data, which for a board this size is fast enough that a diff is pointless
 * (docs/07 §3.1). The helper exists so the view code reads like structure instead of `createElement`.
 */

type Attrs = Record<string, string | number | boolean | null | undefined>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'text') el.textContent = String(value);
    else if (key === 'style' && typeof value === 'string') el.setAttribute('style', value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

/** Replace an element's children in one shot. */
export function fill(el: Element, ...children: Child[]): void {
  el.replaceChildren(
    ...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false),
  );
}

export function qs<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`missing element: ${selector}`);
  return el as T;
}

/** `$1,440` without importing the engine's formatter into view code. */
export function money(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}

/** The owner colour for a seat index (0-based), always paired with an initial in the UI (P10). */
export function seatColor(index: number): string {
  return `var(--p${(index % 6) + 1})`;
}

export function initials(name: string): string {
  const clean = name.trim();
  if (clean.length === 0) return '?';
  const parts = clean.split(/\s+/);
  if (parts.length > 1) return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

/** Floats a `+$200` / `−$24` chip over an element (docs/07 §3, motion catalogue). */
export function cashChip(host: HTMLElement, delta: number): void {
  if (delta === 0) return;
  const chip = h(
    'span',
    {
      class: 'cashchip',
      style: `position:absolute;left:50%;top:0;transform:translate(-50%,-70%);font:600 11px/1 var(--mono);padding:2px 4px;border-radius:4px;background:var(--surface-3);border:1px solid var(--line);color:${
        delta > 0 ? 'var(--pos)' : 'var(--neg)'
      };pointer-events:none;z-index:5;transition:transform 600ms ease-out,opacity 600ms ease-out;`,
      'aria-hidden': 'true',
    },
    `${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`,
  );
  if (!host.style.position) host.style.position = 'relative';
  host.append(chip);
  requestAnimationFrame(() => {
    chip.style.transform = 'translate(-50%,-160%)';
    chip.style.opacity = '0';
  });
  window.setTimeout(() => chip.remove(), 700);
}
