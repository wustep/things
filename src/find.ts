/**
 * Finding a thing by typing part of its name. Every word typed has to start a word of the thing's
 * maker, name, case or platform ("peak bl" finds the black Peak Design pouch). When no name has it,
 * the shop's words are tried too, so "bulb" still finds the Hue lights.
 */
import type { Item } from '../shared/types.ts';

/** Lowercase words, without accents or punctuation: "24″ × 48″" is "24 48", "Joss & Main" is "joss main". */
export function words(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function findThings(items: Item[], query: string): Item[] {
  const asked = words(query);
  if (!asked.length) return items;
  const having = (text: (it: Item) => (string | undefined)[]) =>
    items.filter((it) => {
      const has = words(text(it).filter(Boolean).join(' '));
      return asked.every((q) => has.some((w) => w.startsWith(q)));
    });
  const named = having((it) => [it.brand, it.title, it.section, ...(it.platforms ?? [])]);
  return named.length ? named : having((it) => [it.brand, it.title, it.section, it.description]);
}
