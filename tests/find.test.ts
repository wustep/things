import assert from 'node:assert/strict';
import test from 'node:test';
import items from '../data/items.json' with { type: 'json' };
import type { Item } from '../shared/types.ts';
import { findThings, words } from '../src/find.ts';

const shelf = items as unknown as Item[];
const names = (q: string) => findThings(shelf, q).map((it) => it.title);

test('words: lowercase, no accents or punctuation', () => {
  assert.deepEqual(words('Joss & Main'), ['joss', 'main']);
  assert.deepEqual(words('Sway Standing Desk, 24″ × 48″'), ['sway', 'standing', 'desk', '24', '48']);
  assert.deepEqual(words('Café (Pausé)'), ['cafe', 'pause']);
  assert.deepEqual(words('  –  '), []);
});

test('nothing typed finds everything, in order', () => {
  assert.deepEqual(findThings(shelf, ''), shelf);
  assert.deepEqual(findThings(shelf, '  & '), shelf);
});

test('part of a maker or a name finds the thing', () => {
  assert.deepEqual(names('nelson'), ['Nelson Cigar Lotus Floor Lamp']);
  assert.ok(findThings(shelf, 'peak').every((it) => it.brand === 'Peak Design'));
  assert.equal(findThings(shelf, 'peak').length, 3);
});

test('every word has to match, each from the start of a word', () => {
  assert.deepEqual(names('peak bl'), ['Small Tech Pouch, Black']);
  assert.ok(!names('amp').some((t) => /lamp/i.test(t)), '"amp" is not the start of "lamp"');
});

test('a case or a platform finds what is in it', () => {
  assert.ok(findThings(shelf, 'music').length >= shelf.filter((it) => it.section === 'Music').length);
  assert.ok(findThings(shelf, 'software ios').every((it) => it.platforms?.includes('iOS')));
});

test('the shop’s words are only tried when no name has it', () => {
  assert.ok(findThings(shelf, 'bulb').some((it) => it.id === 'philips-hue-9e653c7b'));
  assert.ok(findThings(shelf, 'lamp').every((it) => /lamp/i.test(it.title)));
  assert.deepEqual(findThings(shelf, 'zzzz'), []);
});
