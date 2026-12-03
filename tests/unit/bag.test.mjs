// Bag ownership scenarios. Run with `npm run test:unit` (Node strips the TypeScript types).
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser globals for src/scripts/bag.ts.
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};
globalThis.window = new EventTarget();

const bag = await import('../../src/scripts/bag.ts');

const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';

beforeEach(() => store.clear());

describe('bag storage', () => {
  test('adds, caps at the maximum, and removes', () => {
    bag.addToBag('pumpkin-chai');
    bag.addToBag('pumpkin-chai', 20);
    assert.equal(bag.readBag()['pumpkin-chai'], bag.MAX_QUANTITY);
    bag.removeFromBag('pumpkin-chai');
    assert.deepEqual(bag.readBag(), {});
  });

  test('discards bags saved before owners were recorded', () => {
    store.set('nathjaid:bag', JSON.stringify({ 'pumpkin-chai': 2 }));
    assert.deepEqual(bag.readBag(), {});
  });

  test('ignores malformed storage', () => {
    store.set('nathjaid:bag', '{not json');
    assert.deepEqual(bag.readBag(), {});
    store.set('nathjaid:bag', JSON.stringify({ v: 2, owner: null, items: { a: 'x', b: -3, c: 2.7 } }));
    assert.deepEqual(bag.readBag(), { c: 2 });
  });

  test('clearBag empties the bag and forgets the owner', () => {
    bag.syncBagOwner(ALICE);
    bag.addToBag('vanilla-amber');
    bag.clearBag();
    assert.deepEqual(bag.readBag(), {});
    assert.equal(bag.bagOwner(), null);
  });
});

describe('bag ownership', () => {
  test('a guest bag passes to the account that signs in', () => {
    bag.addToBag('cedar-and-fig', 2);
    bag.syncBagOwner(ALICE);
    assert.equal(bag.bagOwner(), ALICE);
    assert.deepEqual(bag.readBag(), { 'cedar-and-fig': 2 });
  });

  test('the same account keeps its bag', () => {
    bag.syncBagOwner(ALICE);
    bag.addToBag('cedar-and-fig');
    bag.syncBagOwner(ALICE);
    assert.deepEqual(bag.readBag(), { 'cedar-and-fig': 1 });
  });

  test("an account's bag is emptied once nobody is signed in", () => {
    bag.syncBagOwner(ALICE);
    bag.addToBag('apple-cider-hearth');
    bag.syncBagOwner(null);
    assert.deepEqual(bag.readBag(), {});
    assert.equal(bag.bagOwner(), null);
  });

  test("a different account never sees the previous account's bag", () => {
    bag.syncBagOwner(ALICE);
    bag.addToBag('apple-cider-hearth', 3);
    bag.syncBagOwner(BOB);
    assert.deepEqual(bag.readBag(), {});
    assert.equal(bag.bagOwner(), BOB);
  });

  test('a guest bag stays a guest bag while signed out', () => {
    bag.addToBag('pumpkin-chai');
    bag.syncBagOwner(null);
    assert.deepEqual(bag.readBag(), { 'pumpkin-chai': 1 });
  });

  test('changes are announced to listeners', () => {
    let calls = 0;
    bag.onBagChange(() => calls++);
    bag.addToBag('pumpkin-chai');
    assert.equal(calls, 1);
  });
});
