import type { PeerStack } from './createPeer';

/**
 * Resolves once this peer knows the Raft leader. Joining peers one at a time, each after the
 * cluster has a leader, avoids election churn (a joiner whose election timer fires before it
 * hears the leader's heartbeat starts a new term and stalls the table for seconds).
 */
export function waitForLeader(peer: PeerStack, timeoutMs = 15000): Promise<void> {
  if (peer.mesh.leaderId) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      peer.mesh.off('leaderChanged', onLeader);
      resolve();
    };
    const onLeader = (l: string | null) => l && done();
    const timer = setTimeout(done, timeoutMs);
    peer.mesh.on('leaderChanged', onLeader);
  });
}
