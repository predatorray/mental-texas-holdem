import { describe, expect, it } from 'vitest';
import { legalActionsFor, toProtocolAction } from './legal';
import type { TableSnapshot } from './TableTracker';

const snap = (p: Partial<TableSnapshot>): TableSnapshot =>
  ({
    status: 'PeerServerConnected', members: [], names: {}, players: ['a', 'b', 'c'], stacks: { a: 99, b: 98, c: 100 },
    borrowed: {}, committed: { a: 1, b: 2 }, streetBets: { a: 1, b: 2 }, folded: [], allIn: [], lastAction: {}, board: [],
    holes: {}, pot: 3, turn: { player: 'c', callAmount: 2 }, stage: 'preflop', streetsCompleted: 0, handsPlayed: 0, log: [], chat: [],
    round: 1, ...p,
  }) as TableSnapshot;

describe('legal actions', () => {
  it('only for the player to act', () => {
    expect(legalActionsFor(snap({}), 'a')).toBeNull();
    const l = legalActionsFor(snap({}), 'c')!;
    expect(l).toMatchObject({ canCheck: false, canCall: true, callAmount: 2, canRaise: true, minRaiseTo: 4, maxRaiseTo: 100, isBet: false });
  });

  it('maps requests to protocol bets (chips added) and clamps', () => {
    const l = legalActionsFor(snap({}), 'c')!;
    expect(toProtocolAction({ type: 'call' }, l)).toEqual({ kind: 'bet', amount: 2 });
    expect(toProtocolAction({ type: 'check' }, l)).toEqual({ kind: 'bet', amount: 2 });
    expect(toProtocolAction({ type: 'raise', amount: 6 }, l)).toEqual({ kind: 'bet', amount: 6 });
    expect(toProtocolAction({ type: 'raise', amount: 1 }, l)).toEqual({ kind: 'bet', amount: 4 });
    expect(toProtocolAction({ type: 'raise', amount: 1e6 }, l)).toEqual({ kind: 'bet', amount: 100 });
    expect(toProtocolAction({ type: 'allin' }, l)).toEqual({ kind: 'bet', amount: 100 });
    expect(toProtocolAction({ type: 'fold' }, l)).toEqual({ kind: 'fold' });
  });

  it('raise TO is relative to what the player already has in on this street', () => {
    const s = snap({ streetBets: { a: 6, b: 2 }, turn: { player: 'b', callAmount: 4 } });
    const l = legalActionsFor(s, 'b')!;
    expect(toProtocolAction({ type: 'raise', amount: 12 }, l)).toEqual({ kind: 'bet', amount: 10 });
  });

  it('short stack can only call all-in or fold; nobody left to raise against', () => {
    const s = snap({ stacks: { a: 99, b: 98, c: 1 } });
    const l = legalActionsFor(s, 'c')!;
    expect(l.callAmount).toBe(1);
    expect(l.canRaise).toBe(false);
    expect(toProtocolAction({ type: 'raise', amount: 50 }, l)).toEqual({ kind: 'bet', amount: 1 });
    const allInOthers = legalActionsFor(snap({ allIn: ['a', 'b'] }), 'c')!;
    expect(allInOthers.canRaise).toBe(false);
  });

  it('check when nothing to call', () => {
    const l = legalActionsFor(snap({ streetBets: {}, turn: { player: 'a', callAmount: 0 } }), 'a')!;
    expect(l.canCheck).toBe(true);
    expect(l.isBet).toBe(true);
    expect(toProtocolAction({ type: 'check' }, l)).toEqual({ kind: 'bet', amount: 0 });
  });
});
