// Local bag stored only in the visitor's browser; it is also the cart that checkout sends.
// The bag records its owner (null for a guest) so a shared device never shows one customer's
// bag to another. This module has no imports so the unit tests can load it directly.
const STORAGE_KEY = 'nathjaid:bag';
const VERSION = 2;
export const MAX_QUANTITY = 10;
export const BAG_CHANGE = 'bag:change';

export type BagContents = Record<string, number>;

interface StoredBag {
  v: typeof VERSION;
  owner: string | null;
  items: BagContents;
}

function clamp(quantity: number): number {
  return Math.max(0, Math.min(MAX_QUANTITY, Math.floor(quantity)));
}

function emptyBag(owner: string | null = null): StoredBag {
  return { v: VERSION, owner, items: {} };
}

function readStored(): StoredBag {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    // Bags saved before owners were recorded (no version) are discarded.
    if (!parsed || typeof parsed !== 'object' || (parsed as StoredBag).v !== VERSION) return emptyBag();
    const { owner, items } = parsed as StoredBag;
    const bag = emptyBag(typeof owner === 'string' && owner ? owner : null);
    if (items && typeof items === 'object') {
      for (const [slug, quantity] of Object.entries(items)) {
        if (typeof quantity === 'number' && clamp(quantity) > 0) bag.items[slug] = clamp(quantity);
      }
    }
    return bag;
  } catch {
    return emptyBag();
  }
}

function writeStored(bag: StoredBag): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bag));
  } catch {
    // Storage unavailable (private mode or blocked); the bag simply won't persist.
  }
  window.dispatchEvent(new CustomEvent(BAG_CHANGE, { detail: bag.items }));
}

export function readBag(): BagContents {
  return readStored().items;
}

/** The account the bag belongs to, or null for a guest bag. */
export function bagOwner(): string | null {
  return readStored().owner;
}

export function setQuantity(slug: string, quantity: number): BagContents {
  const bag = readStored();
  const next = clamp(quantity);
  if (next > 0) bag.items[slug] = next;
  else delete bag.items[slug];
  writeStored(bag);
  return bag.items;
}

/** Adds to the bag and returns the new quantity, which never exceeds MAX_QUANTITY. */
export function addToBag(slug: string, quantity = 1): number {
  const current = readBag()[slug] ?? 0;
  return setQuantity(slug, current + quantity)[slug] ?? 0;
}

export function removeFromBag(slug: string): BagContents {
  return setQuantity(slug, 0);
}

/** Empties the bag (after a completed checkout and on every sign-out). */
export function clearBag(): void {
  writeStored(emptyBag());
}

/**
 * Keeps the bag with the person who filled it. Call with the signed-in user's ID, or null.
 * - A guest bag passes to the account that signs in.
 * - A bag owned by an account is emptied when that account is no longer signed in,
 *   or when a different account signs in.
 */
export function syncBagOwner(userId: string | null): void {
  const bag = readStored();
  if (bag.owner === userId) return;
  if (bag.owner === null && userId) {
    writeStored({ ...bag, owner: userId });
    return;
  }
  writeStored(emptyBag(userId));
}

export function bagCount(bag: BagContents = readBag()): number {
  return Object.values(bag).reduce((sum, quantity) => sum + quantity, 0);
}

/** Calls back on changes from this tab and from other tabs. */
export function onBagChange(callback: (bag: BagContents) => void): void {
  window.addEventListener(BAG_CHANGE, () => callback(readBag()));
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) callback(readBag());
  });
}
