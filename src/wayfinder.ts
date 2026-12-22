/**
 * The way around the shelf, with nothing on the page until it's asked for. A case's label opens it
 * right where the label is: the cases, to go straight to one, and a line to type part of a name on.
 * Typing anywhere on the shelf starts that line too. While there's something on it, only the things
 * it finds stand on the shelf; Esc (or clearing it) brings the rest back.
 */
import { el } from './shelf.ts';

export interface CaseStop {
  id: string;
  label: string;
  count: number;
}

export interface WayfinderHandlers {
  cases(): CaseStop[];
  /** The case the page is at. */
  current(): string | null;
  /** Go to a case. */
  jump(id: string): void;
  /** What's typed changed; returns how many things it finds. '' puts everything back. */
  find(query: string): number;
  /** Enter: open the first thing found. */
  openFirst(): void;
  /** Down from the line: on to the things found. */
  toShelf(): void;
  /** Whether the shelf is what's showing (nothing is open over it). */
  ready(): boolean;
}

export class Wayfinder {
  private readonly input = el('input', 'finder-input');
  private readonly count = el('span', 'finder-count');
  private readonly list = el('ul', 'finder-cases');
  /** The label it was opened from, by case, to hand focus back to (the shelf redraws under it). */
  private from: string | null = null;
  private query = '';
  private openedAt = 0;

  constructor(private readonly root: HTMLElement, private readonly handlers: WayfinderHandlers) {
    root.setAttribute('role', 'search');
    root.setAttribute('aria-label', 'Find a thing or a case');
    const line = el('div', 'finder-line');
    // Not type=search: its own clear button and Esc differ by browser.
    Object.assign(this.input, { type: 'text', placeholder: 'Find a thing', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' });
    this.input.setAttribute('aria-label', 'Find a thing');
    this.input.setAttribute('autocapitalize', 'off');
    this.input.setAttribute('autocorrect', 'off');
    this.count.setAttribute('role', 'status');
    const clear = el('button', 'finder-clear');
    Object.assign(clear, { type: 'button', textContent: '×', title: 'Close (Esc)' });
    clear.setAttribute('aria-label', 'Close');
    clear.addEventListener('click', () => this.close());
    line.append(this.input, this.count, clear);
    this.list.setAttribute('role', 'list');
    root.append(line, this.list);

    this.input.addEventListener('input', () => this.search(this.input.value));
    root.addEventListener('keydown', (e) => this.onKey(e));
    this.list.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-case]')?.dataset.case;
      if (!id) return;
      this.close({ focus: false });
      handlers.jump(id);
    });

    // Typing anywhere on the shelf: the letter lands on the line, which takes focus before it's typed.
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || !handlers.ready()) return;
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || !/\S/.test(e.key)) return;
      if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === '/') e.preventDefault(); // the usual key for "search": opens the line, isn't typed on it
      if (!this.isOpen) this.open(null);
      this.input.focus({ preventScroll: true });
    });
    // The list steps aside for anything else; a line with something on it stays.
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as Element;
      if (this.isOpen && !this.query && !this.root.contains(t) && !t.closest('.case-open')) this.close({ focus: false });
    });
    window.addEventListener('scroll', () => {
      if (this.isOpen && !this.query && Math.abs(window.scrollY - this.openedAt) > 60) this.close({ focus: false });
    }, { passive: true });
    root.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as Node | null;
      if (to && !this.query && !this.root.contains(to)) this.close({ focus: false });
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** From a case's label (it opens where the label is), or from typing (at the top of the page). */
  toggle(label: HTMLButtonElement) {
    if (this.isOpen && this.from === label.dataset.case) this.close();
    else this.open(label);
  }

  close(opts: { focus?: boolean } = {}) {
    if (!this.isOpen) return;
    const hadFocus = this.root.contains(document.activeElement);
    this.root.hidden = true;
    this.root.style.top = '';
    this.input.value = '';
    if (this.query) this.search('');
    const label = this.label();
    label?.setAttribute('aria-expanded', 'false');
    if (hadFocus) {
      if (opts.focus !== false && label) label.focus({ preventScroll: true });
      else this.input.blur();
    }
    this.from = null;
  }

  private open(label: HTMLButtonElement | null) {
    this.label()?.setAttribute('aria-expanded', 'false');
    this.from = label?.dataset.case ?? null;
    this.openedAt = window.scrollY;
    this.input.value = '';
    this.count.textContent = '';
    const at = this.handlers.current();
    this.list.replaceChildren(
      ...this.handlers.cases().map((c) => {
        const b = el('button', 'finder-case');
        b.type = 'button';
        b.dataset.case = c.id;
        if (c.id === at) b.setAttribute('aria-current', 'true');
        b.append(`${c.label} `, Object.assign(el('span', 'case-count'), { textContent: String(c.count) }));
        const li = el('li');
        li.append(b);
        return li;
      }),
    );
    this.list.hidden = false;
    this.root.hidden = false;
    if (!label) return;
    label.setAttribute('aria-expanded', 'true');
    // Over the label, its first case's text on the label's own line; kept whole near the window's foot.
    const r = label.getBoundingClientRect();
    const top = Math.max(8, Math.min(r.top - 16, window.innerHeight - this.root.offsetHeight - 12));
    this.root.style.top = `${top}px`;
    // On to the list rather than the line, so a phone's keyboard stays down until it's wanted.
    this.list.querySelector<HTMLElement>('[aria-current], button')?.focus({ preventScroll: true });
  }

  private search(text: string) {
    const query = text.trim();
    if (query === this.query) return;
    this.query = query;
    const n = this.handlers.find(query);
    this.count.textContent = query ? String(n) : '';
    this.count.setAttribute('aria-label', query ? `${n} found` : '');
    this.list.hidden = !!query;
    this.openedAt = window.scrollY; // the page moved for it, not the visitor
    if (query) this.root.style.top = ''; // the line goes to the top; what it finds stands under it
  }

  private onKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    const typing = document.activeElement === this.input;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (typing && e.key === 'Enter') {
      e.preventDefault();
      if (this.query) this.handlers.openFirst();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (this.query) {
        if (e.key === 'ArrowDown') this.handlers.toShelf();
        return;
      }
      const stops: HTMLElement[] = [this.input, ...this.list.querySelectorAll<HTMLElement>('button')];
      const i = stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
      stops[(i + stops.length) % stops.length].focus({ preventScroll: true });
    } else if (typing) {
      e.stopPropagation(); // Left, Right, Home and End move the caret, not the shelf
    }
  }

  private label(): HTMLElement | null {
    return this.from ? document.querySelector<HTMLElement>(`.case-open[data-case="${CSS.escape(this.from)}"]`) : null;
  }
}
