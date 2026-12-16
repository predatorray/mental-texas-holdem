import { describe, expect, it } from 'vitest';
import { LocalHub, LocalTransport } from './LocalTransport';
import { createIdentity } from './identity';
import { createPeer, type PeerStack } from './createPeer';

const waitFor = async (cond: () => boolean, timeoutMs = 20000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('in-memory mesh running the unchanged protocol', () => {
  it('three local peers play a hand where everyone checks/calls to showdown', async () => {
    const hub = new LocalHub();
    const hostId = await createIdentity();
    const host = createPeer({ identity: hostId, transport: new LocalTransport(hub, hostId.peerId) });
    const peers: PeerStack[] = [host];
    for (let i = 0; i < 2; i++) {
      const id = await createIdentity();
      peers.push(createPeer({ identity: id, transport: new LocalTransport(hub, id.peerId), hostId: hostId.peerId }));
    }
    await waitFor(() => host.gameRoom.members.length === 3);

    const holes = new Map<string, Set<string>>();
    let winner: unknown;
    for (const p of peers) {
      holes.set(p.peerId, new Set());
      p.holdem.listener.on('hole', (_r, whose) => holes.get(p.peerId)!.add(whose));
      // Every peer acts for itself when it is its turn: call/check.
      p.holdem.listener.on('whoseTurn', (round, whose, meta) => {
        if (whose === p.peerId) void p.holdem.bet(round, meta?.callAmount ?? 0);
      });
    }
    host.holdem.listener.on('winner', (r) => (winner = r));

    await host.holdem.startNewRound({ initialFundAmount: 100 });
    await waitFor(() => winner !== undefined, 50000);
    expect((winner as { how: string }).how).toBe('Showdown');
    // Before showdown each peer only learned its own hole; at showdown all are revealed.
    for (const p of peers) expect(holes.get(p.peerId)!.has(p.peerId)).toBe(true);
    peers.forEach((p) => p.close());
  });
});
