import type { Transport, TransportEventName, TransportEvents } from 'dandelion-mesh';

type Listeners = { [E in TransportEventName]: Set<TransportEvents[E]> };

const newListeners = (): Listeners => ({
  open: new Set(),
  peerConnected: new Set(),
  peerDisconnected: new Set(),
  message: new Set(),
  error: new Set(),
  close: new Set(),
});

/** FIFO macrotask scheduler: keeps message order and never starves the UI with microtasks. */
const schedule: (fn: () => void) => void = (() => {
  if (typeof window !== 'undefined' && typeof MessageChannel !== 'undefined') {
    const queue: Array<() => void> = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const batch = queue.splice(0, queue.length);
      for (const fn of batch) fn();
    };
    return (fn) => {
      queue.push(fn);
      if (queue.length === 1) channel.port2.postMessage(0);
    };
  }
  return (fn) => void setTimeout(fn, 0);
})();

/**
 * Registry of the in-memory peers living in the same JavaScript realm (browser tab).
 * Used to attach AI bots to the local human's peer without any network round trip.
 */
export class LocalHub {
  private readonly nodes = new Map<string, LocalTransport>();

  has(peerId: string): boolean {
    return this.nodes.has(peerId);
  }

  get(peerId: string): LocalTransport | undefined {
    return this.nodes.get(peerId);
  }

  /** @internal */
  register(t: LocalTransport) {
    if (this.nodes.has(t.peerId)) throw new Error(`Peer ${t.peerId} is already registered on this hub`);
    this.nodes.set(t.peerId, t);
  }

  /** @internal */
  unregister(t: LocalTransport) {
    if (this.nodes.get(t.peerId) === t) this.nodes.delete(t.peerId);
  }
}

/**
 * An in-memory implementation of dandelion-mesh's `Transport`. Messages are deep-copied with
 * `structuredClone` (like a real wire would serialize them) and delivered asynchronously in
 * FIFO order.
 */
export class LocalTransport implements Transport {
  readonly peerId: string;
  private readonly hub: LocalHub;
  private readonly peers = new Set<string>();
  private readonly listeners = newListeners();
  private opened = false;
  private closed = false;

  constructor(hub: LocalHub, peerId: string) {
    this.hub = hub;
    this.peerId = peerId;
    hub.register(this);
    schedule(() => {
      if (this.closed) return;
      this.opened = true;
      this.emit('open', peerId);
    });
  }

  get localPeerId(): string | undefined {
    return this.opened ? this.peerId : undefined;
  }

  get connectedPeers(): ReadonlyArray<string> {
    return Array.from(this.peers);
  }

  /** Whether `remotePeerId` lives on the same hub (and can be reached by this transport). */
  canReach(remotePeerId: string): boolean {
    return this.hub.has(remotePeerId);
  }

  connect(remotePeerId: string): void {
    if (this.closed || remotePeerId === this.peerId || this.peers.has(remotePeerId)) return;
    const remote = this.hub.get(remotePeerId);
    if (!remote) {
      schedule(() => this.emit('error', new Error(`Local peer ${remotePeerId} not found`)));
      return;
    }
    this.peers.add(remotePeerId);
    remote.acceptConnection(this.peerId);
    schedule(() => {
      if (this.peers.has(remotePeerId)) this.emit('peerConnected', remotePeerId);
    });
  }

  /** @internal called by the dialing side */
  acceptConnection(fromPeerId: string) {
    if (this.closed || this.peers.has(fromPeerId)) return;
    this.peers.add(fromPeerId);
    schedule(() => {
      if (this.peers.has(fromPeerId)) this.emit('peerConnected', fromPeerId);
    });
  }

  /** @internal */
  dropConnection(fromPeerId: string) {
    if (!this.peers.delete(fromPeerId)) return;
    schedule(() => this.emit('peerDisconnected', fromPeerId));
  }

  /** @internal */
  deliver(fromPeerId: string, data: unknown) {
    if (this.closed || !this.peers.has(fromPeerId)) return;
    this.emit('message', fromPeerId, data);
  }

  async send(remotePeerId: string, data: unknown): Promise<void> {
    if (this.closed) throw new Error('Transport is closed');
    const remote = this.hub.get(remotePeerId);
    if (!remote || !this.peers.has(remotePeerId)) throw new Error(`Not connected to ${remotePeerId}`);
    const copy = structuredClone(data);
    const from = this.peerId;
    schedule(() => remote.deliver(from, copy));
  }

  async broadcast(data: unknown): Promise<void> {
    await Promise.all(Array.from(this.peers).map((p) => this.send(p, data).catch(() => undefined)));
  }

  on<E extends TransportEventName>(event: E, listener: TransportEvents[E]): void {
    (this.listeners[event] as Set<TransportEvents[E]>).add(listener);
  }

  off<E extends TransportEventName>(event: E, listener: TransportEvents[E]): void {
    (this.listeners[event] as Set<TransportEvents[E]>).delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.peers) this.hub.get(p)?.dropConnection(this.peerId);
    this.peers.clear();
    this.hub.unregister(this);
    this.emit('close');
  }

  private emit<E extends TransportEventName>(event: E, ...args: Parameters<TransportEvents[E]>) {
    for (const l of Array.from(this.listeners[event])) {
      try {
        (l as (...a: Parameters<TransportEvents[E]>) => void)(...args);
      } catch (e) {
        console.error(`[LocalTransport] ${String(event)} listener failed`, e);
      }
    }
  }
}
