import type { Transport, TransportEventName, TransportEvents } from 'dandelion-mesh';
import type { LocalTransport } from './LocalTransport';

type AnyListener = (...args: unknown[]) => void;

/**
 * Combines a network transport (PeerJS / WebRTC, for remote humans) with an in-memory
 * {@link LocalTransport} (for AI bots running in this tab) under one peer id.
 *
 * Routing: peers reachable on the local hub go through the local transport, everything else
 * through the remote one. `open` fires as soon as the transport the mesh needs first is up:
 * the local one when this peer founds a game (`openOn: 'local'`, so a local-only game works
 * even with no signaling server), the remote one when joining a remote host.
 */
export class HybridTransport implements Transport {
  private readonly remote: Transport;
  private readonly local: LocalTransport;
  private readonly listeners = new Map<TransportEventName, Set<AnyListener>>();
  private readonly openOn: 'local' | 'remote';
  private opened = false;
  private readonly peerId: string;

  constructor(opts: { remote: Transport; local: LocalTransport; openOn: 'local' | 'remote' }) {
    this.remote = opts.remote;
    this.local = opts.local;
    this.openOn = opts.openOn;
    this.peerId = opts.local.peerId;

    const forward = (event: TransportEventName) => (...args: unknown[]) => this.emit(event, ...args);
    for (const t of [this.remote, this.local]) {
      t.on('peerConnected', forward('peerConnected'));
      t.on('peerDisconnected', forward('peerDisconnected'));
      t.on('message', forward('message') as TransportEvents['message']);
      t.on('error', forward('error') as TransportEvents['error']);
    }
    this.local.on('close', forward('close'));
    const openFrom = (which: 'local' | 'remote') => () => {
      if (which === this.openOn && !this.opened) {
        this.opened = true;
        this.emit('open', this.peerId);
      }
    };
    this.local.on('open', openFrom('local'));
    this.remote.on('open', openFrom('remote'));
  }

  get localPeerId(): string | undefined {
    return this.opened ? this.peerId : undefined;
  }

  get connectedPeers(): ReadonlyArray<string> {
    return [...this.local.connectedPeers, ...this.remote.connectedPeers.filter((p) => !this.local.connectedPeers.includes(p))];
  }

  private route(peerId: string): Transport {
    return this.local.connectedPeers.includes(peerId) || this.local.canReach(peerId) ? this.local : this.remote;
  }

  connect(remotePeerId: string): void {
    this.route(remotePeerId).connect(remotePeerId);
  }

  send(remotePeerId: string, data: unknown): Promise<void> {
    return this.route(remotePeerId).send(remotePeerId, data);
  }

  async broadcast(data: unknown): Promise<void> {
    await Promise.all([this.local.broadcast(data), this.remote.broadcast(data).catch(() => undefined)]);
  }

  on<E extends TransportEventName>(event: E, listener: TransportEvents[E]): void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(listener as AnyListener);
  }

  off<E extends TransportEventName>(event: E, listener: TransportEvents[E]): void {
    this.listeners.get(event)?.delete(listener as AnyListener);
  }

  close(): void {
    try {
      this.remote.close();
    } finally {
      this.local.close();
    }
  }

  private emit(event: TransportEventName, ...args: unknown[]) {
    for (const l of Array.from(this.listeners.get(event) ?? [])) {
      try {
        l(...args);
      } catch (e) {
        console.error(`[HybridTransport] ${event} listener failed`, e);
      }
    }
  }
}
