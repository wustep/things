/**
 * Some things on the shelf give off light: the lamps, the bulbs, a display. Their light falls on
 * the wall behind them (data/lights.json says where it comes from and how far it goes), on the
 * shelf and up close alike. The layers here are drawn in fractions of the picture's own box, so
 * whoever places them only has to give them the picture's size and position.
 */
import type { Item } from '../shared/types.ts';
import lightsJson from '../data/lights.json';

/** The object's box inside its padded picture: left, top, width, height as fractions (Hero.subject in media.ts). */
type Subject = [number, number, number, number];

export interface Light {
  /** The middle of the light, as fractions of the object's box. */
  at: [number, number];
  /** Its width and height, as fractions of the object's box. */
  size: [number, number];
  /** How far the glow spreads, as a multiple of its size. */
  reach: number;
  color: string;
  /** Opacity of the glow on the wall. */
  strength: number;
  /** How much the lit part of the picture takes on the light's colour (a lamp photographed off). */
  shade?: number;
}

const LIGHTS = lightsJson as unknown as Record<string, Light[] | string>;

export function lightsFor(item: Item): Light[] {
  const l = LIGHTS[item.id];
  return Array.isArray(l) ? l : [];
}

/** A light's box inside the picture (which has padding around the object), in percent. */
export function boxOf(light: Light, subject: Subject): { x: number; y: number; w: number; h: number } {
  const [sl, st, sw, sh] = subject;
  return {
    x: (sl + light.at[0] * sw) * 100,
    y: (st + light.at[1] * sh) * 100,
    w: light.size[0] * sw * 100,
    h: light.size[1] * sh * 100,
  };
}

/** The glow on the wall, to go behind the picture. */
export function glow(lights: Light[], subject: Subject, className: string): HTMLSpanElement {
  const layer = document.createElement('span');
  layer.className = className;
  layer.ariaHidden = 'true';
  for (const light of lights) {
    const b = boxOf(light, subject);
    const g = document.createElement('span');
    g.className = 'glow';
    g.style.left = `${b.x}%`;
    g.style.top = `${b.y}%`;
    g.style.width = `${b.w * light.reach}%`;
    g.style.height = `${b.h * light.reach}%`;
    g.style.setProperty('--glow', light.color);
    g.style.opacity = String(light.strength);
    layer.append(g);
  }
  return layer;
}

/**
 * The lit shade, to go over the picture: the light's colour, cut to the picture's own silhouette
 * (the same file the picture shows, so nothing more is downloaded). Null when no light needs one.
 */
export function shade(lights: Light[], subject: Subject, img: HTMLImageElement, className: string): HTMLSpanElement | null {
  const lit = lights.filter((l) => l.shade);
  if (!lit.length) return null;
  const layer = document.createElement('span');
  layer.className = className;
  layer.ariaHidden = 'true';
  layer.style.backgroundImage = lit
    .map((l) => {
      const b = boxOf(l, subject);
      const a = Math.round(l.shade! * 100);
      const mix = (n: number, colour = l.color) => `color-mix(in srgb, ${colour} ${n}%, transparent)`;
      // Nearly white in the middle, where the bulb is, and deeper in colour toward the shade's edge.
      return `radial-gradient(${b.w * 0.62}% ${b.h * 0.72}% at ${b.x}% ${b.y}%, ${mix(a * 1.25, '#fff3dc')}, ${mix(a * 1.1, `color-mix(in srgb, ${l.color} 50%, #fff3dc)`)} 42%, ${mix(a)} 80%, ${mix(a * 0.5)} 92%, transparent)`;
    })
    .join(', ');
  const cut = () => {
    if (img.currentSrc) cutShade(layer, img.currentSrc);
  };
  if (img.complete && img.naturalWidth) cut();
  // Not once: the picture may move on to a sharper file later.
  img.addEventListener('load', cut);
  return layer;
}

/**
 * Cuts a shade to the silhouette in a picture file and lights it: the picture's own, or the
 * shelf's copy while that stands in for a big one still on its way (main.ts, glide()).
 */
export function cutShade(layer: HTMLElement, src: string) {
  const url = `url("${src}")`;
  layer.style.maskImage = url;
  layer.style.setProperty('-webkit-mask-image', url);
  layer.classList.add('is-lit');
}
