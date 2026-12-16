import { describe, expect, it } from 'vitest';
import { LocalHub, LocalTransport } from '../net/LocalTransport';
import { createIdentity } from '../net/identity';
import { waitForLeader } from '../net/waitForLeader';
import { createPeer, type PeerStack } from '../net/createPeer';
import { BotController } from './BotController';
import { BotAgent } from './bot';
import type { BotStyle } from './types';

const waitFor = async (cond: () => boolean, timeoutMs = 30000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('bots-only game over the in-memory mesh', () => {
  it('plays several hands; every peer agrees and chips are conserved', async () => {
    const hub = new LocalHub();
    const styles: BotStyle[] = ['aggressive', 'loose', 'balanced', 'random'];
    const peers: PeerStack[] = [];
    const bots: BotController[] = [];
    for (let i = 0; i < styles.length; i++) {
      const identity = await createIdentity();
      const peer = createPeer({
        identity,
        transport: new LocalTransport(hub, identity.peerId),
        hostId: i === 0 ? undefined : peers[0].peerId,
      });
      peers.push(peer);
      await waitForLeader(peer);
      const bot = new BotController(peer, new BotAgent({ id: `b${i}`, name: `Bot ${i}`, provider: 'bot', botStyle: styles[i] }, i + 1));
      bots.push(bot);
      await bot.start();
    }
    const host = peers[0];
    const hostView = bots[0].tracker;
    await waitFor(() => host.gameRoom.members.length === 4);
    await waitFor(() => Object.keys(hostView.snapshot.names).length === 4);

    const HANDS = 4;
    for (let h = 1; h <= HANDS; h++) {
      await host.holdem.startNewRound({ initialFundAmount: 100 });
      await waitFor(() => bots.every((b) => b.tracker.snapshot.handsPlayed === h), 60000);
      // payouts are applied right after the winner event
      await new Promise((r) => setTimeout(r, 50));
      const r = hostView.snapshot.result!;
      const paid = Object.keys(r.payouts).filter((p) => r.payouts[p] > 0);
      expect(r.winners.sort()).toEqual(paid.sort());
    }

    for (const b of bots) {
      const s = b.tracker.snapshot;
      expect(s.handsPlayed).toBe(HANDS);
      const totalStacks = Object.values(s.stacks).reduce((a, x) => a + x, 0);
      const totalBuyIns = Object.values(s.borrowed).reduce((a, x) => a + x, 0);
      expect(totalStacks).toBe(totalBuyIns);
    }
    // Every peer agrees on the stacks.
    const ref = JSON.stringify(bots[0].tracker.snapshot.stacks);
    for (const b of bots) expect(JSON.stringify(b.tracker.snapshot.stacks)).toBe(ref);
    bots.forEach((b) => b.close());
  }, 240_000);
});
