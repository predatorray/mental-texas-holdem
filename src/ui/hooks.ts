import { createContext, useContext, useSyncExternalStore } from 'react';
import type { GameSession, SessionState } from '../net/session';
import type { TableSnapshot } from '../table/TableTracker';

export const SessionContext = createContext<GameSession | null>(null);

export function useSession(): GameSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error('No GameSession');
  return s;
}

export function useTable(): TableSnapshot {
  const session = useSession();
  return useSyncExternalStore(
    (cb) => session.tracker.subscribe(cb),
    () => session.tracker.snapshot,
  );
}

export function useSessionState(): SessionState {
  const session = useSession();
  return useSyncExternalStore(
    (cb) => session.subscribe(cb),
    () => session.snapshot,
  );
}

export const SEAT_COLORS = ['#4fc3f7', '#ffb74d', '#ba68c8', '#81c784', '#f06292', '#ffd54f', '#4db6ac', '#e57373', '#9575cd', '#aed581'];

const assigned = new Map<string, string>();

/** Distinct seat colors, assigned in the order this tab first sees each player. */
export function colorOf(peerId: string): string {
  let c = assigned.get(peerId);
  if (!c) {
    c = SEAT_COLORS[assigned.size % SEAT_COLORS.length];
    assigned.set(peerId, c);
  }
  return c;
}

/** Display name for a peer: chosen name, else a short id. */
export function useNameOf() {
  const t = useTable();
  return (id: string) => t.names[id] ?? `Player ${id.slice(0, 4)}`;
}
