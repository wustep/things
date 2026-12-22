/**
 * The cabinet: one case per section, each a stack of shelves. Things stand on the shelf at a
 * believable relative size (see media.ts), bottoms on the shelf line, with a small tag on the edge
 * below each one. The packing into shelves depends on the width, so it is recomputed on resize.
 * Each shelf has a lamp over it, which leans toward the thing being looked at.
 */
import type { Item } from '../shared/types.ts';
import { titleWithoutBrand } from '../shared/text.ts';
import { groupItems, isSoftware } from './sections.ts';
import { glow, lightsFor, shade } from './light.ts';
import { heroFor, picture, realSizeCm, REFERENCE_CM, SCALE_EXPONENT } from './media.ts';
import { itemPath, slugify } from './route.ts';
import { pack } from './pack.ts';

interface Metrics {
  /** On-screen size of the largest side of a REFERENCE_CM thing. */
  unit: number;
  /** Nothing is drawn smaller than this, however small it really is. */
  minObject: number;
  /** Narrowest slot, so the tag under a small thing still has room. */
  minSlot: number;
  /** Air between neighbours. */
  gap: number;
  /** Room above the tallest thing on a shelf. */
  headroom: number;
}

function metricsFor(width: number): Metrics {
  const phone = width < 560;
  return {
    unit: phone ? Math.max(88, width * 0.27) : Math.min(196, Math.max(130, width * 0.125)),
    // On a phone the smallest things (a card holder, a pen) still need to be big enough to see and tap.
    minObject: phone ? 62 : 70,
    minSlot: phone ? 104 : 136,
    gap: phone ? 18 : 40,
    headroom: phone ? 16 : 34,
  };
}

export interface Placed {
  item: Item;
  slot: number;
  imgW: number;
  imgH: number;
  objW: number;
  objH: number;
  /** How far the image hangs below the shelf line (its padding under the object). */
  drop: number;
  /** Horizontal shift so the object, not the padded image, is centred in its slot. */
  shift: number;
}

export function place(item: Item, m: Metrics): Placed {
  const hero = heroFor(item);
  const [sl, st, sw, sh] = hero.subject;
  const subjW = sw * hero.width;
  const subjH = sh * hero.height;
  const target = Math.max(m.minObject, m.unit * Math.pow(realSizeCm(item) / REFERENCE_CM, SCALE_EXPONENT));
  const scale = target / Math.max(subjW, subjH);
  const imgW = hero.width * scale;
  const imgH = hero.height * scale;
  const objW = subjW * scale;
  const objH = subjH * scale;
  return {
    item,
    slot: Math.max(m.minSlot, objW + m.gap),
    imgW,
    imgH,
    objW,
    objH,
    drop: (1 - st - sh) * imgH,
    shift: ((1 - sl - sw) - sl) * imgW / 2,
  };
}

export interface ShelfHandlers {
  open(item: Item, from: HTMLElement): void;
  /** A thing is probably about to be opened: hovered a moment, focused, or touched. */
  intent?(item: Item): void;
  /** A case's label was pressed. */
  label?(button: HTMLButtonElement): void;
}

/** How long the pointer rests on a thing before it counts as intent (not just passing over). */
const HOVER_INTENT_MS = 90;
/** How long a shelf's lamp stays on the last thing before it swings back to the middle. */
const LAMP_REST_MS = 500;

export class Shelf {
  private items: Item[] = [];
  private slugs = new Map<string, string>();
  private lastWidth = 0;
  /** The thing last focused or picked, where the arrows pick up when focus is elsewhere. */
  private lastId: string | null = null;
  private eager = true;
  private hoverTimer = 0;
  private lampTimer = 0;
  /** The shelf whose lamp is leaning toward something. */
  private leaning: HTMLElement | null = null;
  /** The pictures on the shelf, kept across redraws (a resize, finding a thing), so none blinks. */
  private pics = new Map<string, { src: string; pic: HTMLPictureElement }>();
  private readonly observer: ResizeObserver;

  constructor(private readonly root: HTMLElement, private readonly handlers: ShelfHandlers) {
    this.observer = new ResizeObserver(() => {
      const w = this.innerWidth();
      if (Math.abs(w - this.lastWidth) >= 1) this.render();
    });
    this.observer.observe(root);
    root.addEventListener('click', (e) => this.onClick(e));
    // At the document, so the arrows still walk the shelf after a click on its background left
    // focus on <body>; they pick up from the thing last focused.
    document.addEventListener('keydown', (e) => this.onKey(e));
    root.addEventListener('focusin', (e) => {
      const link = (e.target as Element).closest<HTMLAnchorElement>('a.thing-link');
      if (link?.dataset.id) this.lastId = link.dataset.id;
      this.intent(link);
      if (link?.matches(':focus-visible')) this.lean(link);
    });
    root.addEventListener('focusout', () => this.lean(null));
    // Intent to open: warm the thing's big picture before the click lands.
    root.addEventListener('pointerover', (e) => {
      clearTimeout(this.hoverTimer);
      if (e.pointerType !== 'mouse') return;
      const link = (e.target as Element).closest<HTMLAnchorElement>('a.thing-link');
      if (link) this.hoverTimer = window.setTimeout(() => this.intent(link), HOVER_INTENT_MS);
      if (link) this.lean(link);
    });
    root.addEventListener('pointerout', (e) => {
      clearTimeout(this.hoverTimer);
      if (e.pointerType === 'mouse') this.lean(null);
    });
    // iOS Safari only applies :active (the press lift in style.css) where a touch listener exists;
    // a touch is also the earliest sign of intent on a phone, so it warms the big picture too.
    root.addEventListener('touchstart', (e) => this.intent((e.target as Element).closest<HTMLAnchorElement>('a.thing-link')), { passive: true });
    root.addEventListener('pointerdown', (e) => this.intent((e.target as Element).closest<HTMLAnchorElement>('a.thing-link')));
  }

  /**
   * `eager: false` when the shelf starts out covered (a link straight to a thing): then none of its
   * pictures jump the queue ahead of the one being looked at.
   */
  set(items: Item[], slugs: Map<string, string>, opts: { eager?: boolean; slide?: boolean } = {}) {
    this.items = items;
    this.slugs = slugs;
    this.eager = opts.eager ?? true;
    const before = opts.slide ? this.places() : null;
    this.render();
    if (before) this.slideFrom(before);
  }

  /** The cases, in order, for getting around. */
  cases(): { id: string; label: string; count: number; section: HTMLElement }[] {
    return [...this.root.querySelectorAll<HTMLElement>('.case[id]')].map((section) => ({
      id: section.id,
      label: section.dataset.label ?? '',
      count: section.querySelectorAll('.thing').length,
      section,
    }));
  }

  /** Focus on the first thing (of a case, or of the whole shelf), where the arrows then walk from. */
  focusFirst(within: HTMLElement = this.root) {
    within.querySelector<HTMLAnchorElement>('a.thing-link')?.focus({ preventScroll: true });
  }

  /** The link for an item, to hand focus back to after the detail view closes. */
  linkFor(id: string): HTMLAnchorElement | null {
    return this.root.querySelector<HTMLAnchorElement>(`a[data-id="${CSS.escape(id)}"]`);
  }

  private innerWidth(): number {
    const cs = getComputedStyle(this.root);
    return this.root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  }

  private render() {
    const width = this.innerWidth();
    this.lastWidth = width;
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.id;
    const m = metricsFor(width);
    const frag = document.createDocumentFragment();
    let eager = this.eager ? 6 : 0; // the first shelf's worth loads right away; the rest as they scroll near

    this.leaning = null;

    if (this.items.length === 0) {
      frag.append(emptyCase(document.documentElement.classList.contains('is-finding')));
    }
    for (const [gi, group] of groupItems(this.items).entries()) {
      const label = group.label ?? 'Everything else';
      const section = el('section', 'case');
      section.id = `case-${slugify(label)}`;
      section.dataset.label = label;
      const headingId = `case-label-${gi}`;
      section.setAttribute('aria-labelledby', headingId);
      // The label stays at the top of the window while its case goes by, and opens the way around.
      const h = el('h2', 'case-label');
      h.id = headingId;
      const open = el('button', 'case-open');
      open.type = 'button';
      open.dataset.case = section.id;
      open.setAttribute('aria-label', `${label} ${group.items.length} ${isSoftware(group.items[0]) ? 'app' : 'thing'}${group.items.length === 1 ? '' : 's'}`);
      open.setAttribute('aria-expanded', 'false');
      open.setAttribute('aria-controls', 'finder');
      open.append(`${label} `, Object.assign(el('span', 'case-count'), { textContent: String(group.items.length) }));
      h.append(open);
      section.append(h);

      for (const row of pack(group.items.map((it) => place(it, m)), width)) {
        const stageH = Math.ceil(Math.max(...row.map((p) => p.objH)) + m.headroom);
        const tier = el('div', 'tier');
        tier.style.setProperty('--stage', `${stageH}px`);
        const lamp = el('div', 'tier-lamp');
        lamp.append(el('span', 'lamp-pool'));
        const list = el('ul', 'tier-things');
        list.setAttribute('role', 'list');
        // A shelf that isn't full gives its things a little more air (up to one more gap each), and
        // whatever is left stays as even margins at both ends rather than all on the right.
        const slack = width - row.reduce((sum, p) => sum + p.slot, 0);
        const air = Math.max(0, Math.min(slack / row.length, m.gap));
        for (const p of row) list.append(this.thing(p, stageH, eager-- > 0, air));
        const lip = el('div', 'lip');
        lip.append(el('span', 'lip-gleam'));
        tier.append(lamp, list, lip);
        section.append(tier);
      }
      frag.append(section);
    }
    this.root.replaceChildren(frag);
    this.root.setAttribute('aria-busy', 'false');
    if (focusedId) this.linkFor(focusedId)?.focus({ preventScroll: true });
  }

  private thing(p: Placed, stageH: number, eager: boolean, air = 0): HTMLLIElement {
    const { item } = p;
    const hero = heroFor(item);
    const name = titleWithoutBrand(item.title, item.brand);
    const li = el('li', 'thing');
    li.style.width = `${p.slot + air}px`;

    const a = el('a', 'thing-link') as HTMLAnchorElement;
    a.href = itemPath(this.slugs.get(item.id) ?? item.id);
    a.dataset.id = item.id;

    const stage = el('span', 'thing-stage');
    stage.style.height = `${stageH}px`;
    stage.style.setProperty('--tone', hero.tone);
    stage.style.setProperty('--obj-w', `${p.objW}px`);
    const pic = this.pictureOf(item, hero, `${Math.ceil(p.imgW)}px`, eager);
    pic.className = `thing-pic is-${hero.mode}`;
    const layers: HTMLElement[] = [pic];
    const lights = lightsFor(item);
    if (lights.length) {
      layers.unshift(glow(lights, hero.subject, 'thing-pic thing-glow'));
      const lit = shade(lights, hero.subject, pic.querySelector('img')!, 'thing-pic thing-shade');
      if (lit) layers.push(lit);
    }
    for (const layer of layers) {
      layer.style.width = `${p.imgW}px`;
      layer.style.height = `${p.imgH}px`;
      layer.style.setProperty('--drop', `${p.drop}px`);
      layer.style.setProperty('--shift', `${p.shift}px`);
    }
    stage.append(...layers);
    if (pic.dataset.state) stage.classList.add(pic.dataset.state);

    const tag = el('span', 'tag');
    // The spaces between are for being read out: the tag is a grid, so they take no room.
    if (item.brand) tag.append(Object.assign(el('span', 'tag-maker'), { textContent: item.brand }), ' ');
    tag.append(Object.assign(el('span', 'tag-name'), { textContent: name }));
    if (item.platforms?.length) tag.append(' ', Object.assign(el('span', 'tag-platform'), { textContent: item.platforms.join(' + ') }));

    a.append(stage, tag);
    li.append(a);
    return li;
  }

  /** A thing's picture: the one already on the shelf when it has one, so a redraw never reloads it. */
  private pictureOf(item: Item, hero: ReturnType<typeof heroFor>, sizes: string, eager: boolean): HTMLPictureElement {
    const src = hero.base || (hero.fallback ?? '');
    const kept = this.pics.get(item.id);
    if (kept?.src === src) {
      kept.pic.querySelectorAll('source').forEach((s) => {
        if (s.sizes !== sizes) s.sizes = sizes;
      });
      return kept.pic;
    }
    const pic = picture(hero, { alt: '', sizes, eager, className: 'thing-img' });
    watchLoad(pic);
    this.pics.set(item.id, { src, pic });
    return pic;
  }

  /** The shelf's lamp leans toward a thing on it; with null, it swings back to the middle after a moment. */
  private lean(link: HTMLAnchorElement | null) {
    clearTimeout(this.lampTimer);
    const tier = link?.closest<HTMLElement>('.tier') ?? null;
    const rest = () => {
      if (this.leaning) aim(this.leaning, null);
      this.leaning = null;
    };
    if (!link || !tier) {
      this.lampTimer = window.setTimeout(rest, LAMP_REST_MS);
      return;
    }
    if (this.leaning !== tier) rest();
    this.leaning = tier;
    const t = tier.getBoundingClientRect(), l = link.getBoundingClientRect();
    aim(tier, l.left + l.width / 2 - (t.left + t.width / 2));
  }

  /** Where each thing stands now, by id. */
  private places(): Map<string, DOMRect> {
    return new Map([...this.root.querySelectorAll<HTMLElement>('a.thing-link')].map((a) => [a.dataset.id!, a.getBoundingClientRect()]));
  }

  /** After a redraw: the things that stay slide over from where they stood, the others fade in. */
  private slideFrom(before: Map<string, DOMRect>) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const near = (r: DOMRect) => r.bottom > -200 && r.top < window.innerHeight + 200;
    const moves = [...this.root.querySelectorAll<HTMLElement>('a.thing-link')].map((a) => ({ a, to: a.getBoundingClientRect(), from: before.get(a.dataset.id!) }));
    for (const { a, to, from } of moves) {
      if (!near(to)) continue;
      const known = from && near(from);
      const dx = known ? from.left + from.width / 2 - (to.left + to.width / 2) : 0;
      const dy = known ? from.top - to.top : 0;
      if (known && Math.abs(dx) + Math.abs(dy) < 1) continue;
      a.animate(
        known ? { transform: [`translate(${dx}px, ${dy}px)`, 'none'] } : { opacity: [0, 1] },
        { duration: known ? 420 : 320, easing: 'cubic-bezier(0.2, 0.7, 0.1, 1)' },
      );
    }
  }

  private intent(link: HTMLAnchorElement | null) {
    const item = link && this.items.find((it) => it.id === link.dataset.id);
    if (item) this.handlers.intent?.(item);
  }

  private onClick(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const label = (e.target as HTMLElement).closest<HTMLButtonElement>('.case-open');
    if (label) {
      this.handlers.label?.(label);
      return;
    }
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a.thing-link');
    const item = a && this.items.find((it) => it.id === a.dataset.id);
    if (!a || !item) return;
    e.preventDefault();
    this.lastId = item.id;
    this.handlers.open(item, a);
  }

  /** Arrow keys walk the shelf in reading order; Tab still works as usual. */
  private onKey(e: KeyboardEvent) {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || this.root.inert || this.root.hidden) return;
    const links = [...this.root.querySelectorAll<HTMLAnchorElement>('a.thing-link')];
    if (!links.length) return;
    let i = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (i < 0) {
      // Nothing on the shelf has focus. Left/Right (which never scroll the page) take it back to
      // where you were; Up/Down/Home/End are left to scroll the page as usual.
      const active = document.activeElement;
      const idle = !active || active === document.body || this.root.contains(active);
      if (!idle || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const last = this.lastId ? links.findIndex((l) => l.dataset.id === this.lastId) : -1;
      e.preventDefault();
      if (last < 0) {
        links[0].focus();
        return;
      }
      i = last;
    }
    let next = i;
    if (e.key === 'ArrowRight') next = i + 1;
    else if (e.key === 'ArrowLeft') next = i - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = links.length - 1;
    else next = nearestInDirection(links, i, e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0 || next >= links.length || next === i) {
      if (document.activeElement !== links[i]) links[i].focus();
      return;
    }
    e.preventDefault();
    links[next].focus();
    links[next].scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

/** The thing on the shelf above/below whose centre is closest horizontally. */
function nearestInDirection(links: HTMLElement[], i: number, dir: 1 | -1): number {
  const here = links[i].getBoundingClientRect();
  const cx = here.left + here.width / 2;
  let best = -1, bestScore = Infinity;
  for (const [j, l] of links.entries()) {
    const r = l.getBoundingClientRect();
    const dy = (r.top - here.top) * dir;
    if (dy < 8) continue;
    const score = dy * 4 + Math.abs(r.left + r.width / 2 - cx);
    if (score < bestScore) {
      bestScore = score;
      best = j;
    }
  }
  return best;
}

/** Swings a shelf's lamp (its pool on the wall and its gleam on the lip) by `x` px from the middle. */
function aim(tier: HTMLElement, x: number | null) {
  tier.classList.toggle('is-leaning', x !== null);
  tier.querySelectorAll<HTMLElement>('.lamp-pool, .lip-gleam').forEach((n) => {
    n.style.transform = x === null ? '' : `translate3d(${Math.round(x)}px, 0, 0)`;
  });
}

/**
 * Fade in when decoded; if the file is missing, the tag still stands on an outline of the space.
 * The state is kept on the picture, which outlives the stage it stands on.
 */
function watchLoad(pic: HTMLPictureElement) {
  const img = pic.querySelector('img')!;
  const mark = (state: 'is-loaded' | 'is-missing') => {
    pic.dataset.state = state;
    pic.closest('.thing-stage')?.classList.add(state);
  };
  if (img.complete && img.naturalWidth) mark('is-loaded');
  else {
    img.addEventListener('load', () => mark('is-loaded'), { once: true });
    img.addEventListener('error', () => mark('is-missing'), { once: true });
  }
}

function emptyCase(finding = false): HTMLElement {
  const section = el('section', 'case case-empty');
  const tier = el('div', 'tier');
  tier.style.setProperty('--stage', '180px');
  const note = el('div', 'empty');
  note.innerHTML = finding ? '<p class="empty-title">Not on the shelf.</p>' : import.meta.env.DEV
    ? '<p class="empty-title">Nothing on the shelf yet.</p><p class="empty-hint">Paste a product link anywhere on this page to put it here.</p>'
    : '<p class="empty-title">Nothing on the shelf yet.</p><p class="empty-hint">Add things with <code>npm run ingest -- &lt;url&gt;</code>, then <code>npm run images</code>.</p>';
  tier.append(note, el('div', 'lip'));
  section.append(tier);
  return section;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}
