import assert from 'node:assert/strict';
import test from 'node:test';
import items from '../data/items.json' with { type: 'json' };
import lights from '../data/lights.json' with { type: 'json' };
import { boxOf, lightsFor, type Light } from '../src/light.ts';
import type { Item } from '../shared/types.ts';

const shelf = items as unknown as Item[];
const entries = Object.entries(lights).filter(([id]) => id !== '_note') as unknown as [string, Light[]][];

test('every light belongs to a thing on the shelf', () => {
  for (const [id] of entries) assert.ok(shelf.some((it) => it.id === id), `${id} is on the shelf`);
});

test('every light is inside its thing, and faint enough for the room', () => {
  for (const [id, list] of entries) for (const l of list) {
    for (const n of l.at) assert.ok(n >= 0 && n <= 1, `${id} at ${l.at}`);
    for (const n of l.size) assert.ok(n > 0 && n <= 1, `${id} size ${l.size}`);
    assert.ok(l.reach >= 1, `${id} reach`);
    assert.ok(l.strength > 0 && l.strength <= 0.4, `${id} strength`);
    assert.match(l.color, /^#[0-9a-f]{6}$/, `${id} colour`);
  }
});

test('most things give off no light', () => {
  assert.deepEqual(lightsFor({ id: 'ikea-b292ec09' } as Item), []);
  assert.deepEqual(lightsFor({ id: '_note' } as Item), []);
});

test('boxOf: the object’s box, inside its padded picture', () => {
  const l = { at: [0.5, 0], size: [1, 0.5], reach: 2, color: '#ffffff', strength: 0.2 } as Light;
  assert.deepEqual(boxOf(l, [0.25, 0.1, 0.5, 0.8]), { x: 50, y: 10, w: 50, h: 40 });
});
