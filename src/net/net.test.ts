import { describe, expect, it } from 'vitest';
import { LocalHub, LocalTransport } from './LocalTransport';
import { createIdentity } from './identity';
import { waitForLeader } from './waitForLeader';
import { createPeer, type PeerStack } from './createPeer';
import { BotController } from '../agents/BotController';
import type { Agent } from '../agents/types';

/** Always checks or calls. */
const callingStation = (name: string): Agent => ({
  config: { id: name, name, provider: 'bot' },
  decide: async ({ legal }) => ({ action: { type: legal.canCheck ? 'check' : 'call' }, toolCalls: [] }),
});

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
    await waitForLeader(host);
    for (let i = 0; i < 2; i++) {
      const id = await createIdentity();
      const peer = createPeer({ identity: id, transport: new LocalTransport(hub, id.peerId), hostId: hostId.peerId });
      peers.push(peer);
      await waitForLeader(peer);
    }
    await waitFor(() => host.gameRoom.members.length === 3);

    const holes = new Map<string, Set<string>>();
    let winner: unknown;
    for (const p of peers) {
      holes.set(p.peerId, new Set());
      p.holdem.listener.on('hole', (_r, whose) => holes.get(p.peerId)!.add(whose));
    }
    const controllers = peers.map((p, i) => new BotController(p, callingStation(`P${i}`)));
    host.holdem.listener.on('winner', (r) => (winner = r));

    await host.holdem.startNewRound({ initialFundAmount: 100 });
    await waitFor(() => winner !== undefined, 50000);
    expect((winner as { how: string }).how).toBe('Showdown');
    // Before showdown each peer only learned its own hole; at showdown all are revealed.
    for (const p of peers) expect(holes.get(p.peerId)!.has(p.peerId)).toBe(true);
    controllers.forEach((c) => c.close());
  });
});
