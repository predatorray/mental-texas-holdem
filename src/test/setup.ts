import { vi } from 'vitest';

// The protocol-layer tests in src/lib were written for Jest; they only use `jest.fn()`
// and friends, which vitest's `vi` provides with the same API.
(globalThis as unknown as { jest: typeof vi }).jest = vi;

// sessionStorage shim for node (the protocol layer stores per-round keys there).
if (typeof globalThis.sessionStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => void store.delete(k),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
  };
}
