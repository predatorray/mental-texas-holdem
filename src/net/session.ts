import { PeerJSTransport, SessionStorageRaftLog } from 'dandelion-mesh';
import { LocalHub, LocalTransport } from './LocalTransport';
import { HybridTransport } from './HybridTransport';
import { createIdentity, getOrCreateSessionIdentity } from './identity';
import { createPeer, type PeerStack } from './createPeer';
import { waitForLeader } from './waitForLeader';
import { TableTracker, type TableSnapshot } from '../table/TableTracker';
import { legalActionsFor, toProtocolAction, type ActionRequest } from '../table/legal';
import { BotController, type BotNote } from '../agents/BotController';
import { createAgent } from '../agents/factory';
import type { AgentConfig } from '../agents/types';

const SESSION_BOOTSTRAP_PEERS = 'mental-holdem:bootstrapPeers';
const NAME_KEY = 'mental-holdem:name';
const SETTINGS_KEY = 'mental-holdem:settings';

export type RemoteStatus = 'connecting' | 'online' | 'offline';

export interface GameSettings {
  /** Chips every player (re)buys in for. */
  initialFundAmount: number;
  /** Key size (bits) of the mental poker SRA keys. */
  bits: number;
  /** Host deals the next hand automatically. */
  autoDeal: boolean;
  autoDealDelayMs: number;
  /** Minimum bot "thinking" time so humans can follow. */
  botMinThinkMs: number;
  /** Bots post their reasoning to the table chat. */
  botTalk: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  initialFundAmount: 100,
  bits: 32,
  autoDeal: true,
  autoDealDelayMs: 4000,
  botMinThinkMs: 900,
  botTalk: false,
};

export interface BotEntry {
  id: string;
  config: AgentConfig;
  note: BotNote;
}

export interface SessionState {
  remoteStatus: RemoteStatus;
  remoteError?: string;
  bots: BotEntry[];
  settings: GameSettings;
  /** The host has asked for a new hand and the deck is being shuffled. */
  dealing: boolean;
  /** Next hand is scheduled (auto deal) at this time. */
  nextDealAt?: number;
  error?: string;
}

function peerServerOverride() {
  const env = import.meta.env;
  const host = env.VITE_PEERJS_HOST as string | undefined;
  if (!host) return undefined;
  return {
    host,
    port: Number(env.VITE_PEERJS_PORT ?? '9000'),
    path: (env.VITE_PEERJS_PATH as string | undefined) ?? '/',
    secure: env.VITE_PEERJS_SECURE === 'true',
  };
}

/**
 * TURN/STUN servers from metered.ca when `VITE_METERED_API_KEY` is set at build time
 * (the publish workflow injects it); PeerJS defaults otherwise.
 */
async function fetchMeteredIceServers(): Promise<RTCIceServer[] | undefined> {
  const apiKey = import.meta.env.VITE_METERED_API_KEY as string | undefined;
  if (!apiKey) return undefined;
  try {
    const res = await fetch(`https://predatorray.metered.live/api/v1/turn/credentials?apiKey=${apiKey}`);
    if (!res.ok) throw new Error(`metered.ca responded with ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error('Failed to fetch ICE servers; falling back to PeerJS defaults.', err);
    return undefined;
  }
}

function loadSettings(): GameSettings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Everything running in this tab: the human's peer (PeerJS for remote humans + an in-memory
 * link for bots) and the bot peers the host added.
 */
export class GameSession {
  readonly hub: LocalHub;
  readonly human: PeerStack;
  readonly tracker: TableTracker;
  /** Peer id of the host this tab joined; undefined when this tab hosts the game. */
  readonly hostId?: string;
  private readonly bots = new Map<string, BotController>();
  private state: SessionState;
  private readonly subscribers = new Set<(s: SessionState) => void>();
  private autoDealTimer?: ReturnType<typeof setTimeout>;
  /** Bots join one at a time (see waitForLeader). */
  private joinQueue: Promise<unknown> = Promise.resolve();
  private lastAutoDealtRound?: number;

  private constructor(human: PeerStack, remote: PeerJSTransport, hub: LocalHub) {
    this.hub = hub;
    this.human = human;
    this.hostId = human.hostId;
    this.tracker = new TableTracker(human.holdem, human.chat);
    this.state = { remoteStatus: 'connecting', bots: [], settings: loadSettings(), dealing: false };
    remote.on('open', () => this.patch({ remoteStatus: 'online', remoteError: undefined }));
    remote.on('error', (e) => {
      if (this.state.remoteStatus !== 'online') this.patch({ remoteStatus: 'offline', remoteError: e.message });
    });
    this.tracker.subscribe((s) => this.onTable(s));
    // Persist known peers so a refreshed guest can reconnect.
    human.gameRoom.listener.on('members', (members: string[]) => {
      const others = members.filter((id) => id !== human.peerId && !this.hub.has(id));
      if (others.length) sessionStorage.setItem(SESSION_BOOTSTRAP_PEERS, JSON.stringify(others));
    });
    const name = this.myName;
    if (name) void human.chat.setMyName(name);
  }

  static async create(): Promise<GameSession> {
    const identity = await getOrCreateSessionIdentity();
    const iceServers = await fetchMeteredIceServers();
    const hostFromUrl = new URLSearchParams(window.location.search).get('gameRoomId') ?? undefined;
    const stored: string[] = JSON.parse(sessionStorage.getItem(SESSION_BOOTSTRAP_PEERS) || '[]');
    const hostId = hostFromUrl && hostFromUrl !== identity.peerId ? hostFromUrl : undefined;
    const bootstrapPeers = hostId ? [hostId] : stored;
    const peerServer = peerServerOverride();
    const remote = new PeerJSTransport({
      peerId: identity.peerId,
      ...(iceServers || peerServer
        ? { peerOptions: { ...(peerServer ?? {}), ...(iceServers ? { config: { iceServers } } : {}) } }
        : {}),
    });
    const hub = new LocalHub();
    const local = new LocalTransport(hub, identity.peerId);
    const transport = new HybridTransport({ remote, local, openOn: hostId ? 'remote' : 'local' });
    const human = createPeer({
      identity,
      transport,
      hostId,
      bootstrapPeers,
      raftLog: new SessionStorageRaftLog('mental-holdem'),
    });
    const session = new GameSession(human, remote, hub);
    window.addEventListener('beforeunload', () => session.close());
    return session;
  }

  get isHost(): boolean {
    return !this.hostId;
  }

  get myId(): string {
    return this.human.peerId;
  }

  get myName(): string {
    return localStorage.getItem(NAME_KEY) ?? '';
  }

  get snapshot(): SessionState {
    return this.state;
  }

  /** Link other humans open to join this game. */
  get inviteUrl(): string {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('gameRoomId', this.hostId ?? this.myId);
    return url.toString();
  }

  subscribe(fn: (s: SessionState) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  private patch(p: Partial<SessionState>) {
    this.state = { ...this.state, ...p };
    for (const s of Array.from(this.subscribers)) s(this.state);
  }

  setName(name: string) {
    localStorage.setItem(NAME_KEY, name);
    void this.human.chat.setMyName(name);
  }

  updateSettings(p: Partial<GameSettings>) {
    const settings = { ...this.state.settings, ...p };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    this.patch({ settings });
    for (const c of this.bots.values()) c.setOptions({ minThinkMs: settings.botMinThinkMs, talk: settings.botTalk });
    if (p.autoDeal === false) this.cancelAutoDeal();
    else if (p.autoDeal) this.onTable(this.tracker.snapshot);
  }

  sendChat(text: string) {
    void this.human.chat.sendTextMessage(text);
  }

  isBot(peerId: string): boolean {
    return this.bots.has(peerId);
  }

  addBot(config: Omit<AgentConfig, 'id'>): Promise<string> {
    const p = this.joinQueue.then(() => this.joinBot(config));
    this.joinQueue = p.catch(() => undefined);
    return p;
  }

  private async joinBot(config: Omit<AgentConfig, 'id'>): Promise<string> {
    await waitForLeader(this.human);
    const identity = await createIdentity();
    const transport = new LocalTransport(this.hub, identity.peerId);
    const peer = createPeer({ identity, transport, hostId: this.myId });
    const cfg: AgentConfig = { ...config, id: identity.peerId };
    const agent = await createAgent(cfg);
    const entry: BotEntry = { id: identity.peerId, config: cfg, note: { thinking: false, errors: 0 } };
    const controller = new BotController(peer, agent, {
      minThinkMs: this.state.settings.botMinThinkMs,
      talk: this.state.settings.botTalk,
      onNote: (note) => this.patch({ bots: this.state.bots.map((b) => (b.id === entry.id ? { ...b, note } : b)) }),
    });
    this.bots.set(identity.peerId, controller);
    this.patch({ bots: [...this.state.bots, entry] });
    void controller.start();
    await waitForLeader(peer);
    return identity.peerId;
  }

  removeBot(id: string) {
    const c = this.bots.get(id);
    if (!c) return;
    c.close();
    this.bots.delete(id);
    this.patch({ bots: this.state.bots.filter((b) => b.id !== id) });
  }

  get handInProgress(): boolean {
    const s = this.tracker.snapshot;
    return this.state.dealing || (s.round !== undefined && !s.result);
  }

  async startHand(): Promise<void> {
    if (!this.isHost || this.handInProgress) return;
    this.cancelAutoDeal();
    this.patch({ dealing: true, error: undefined });
    try {
      const { initialFundAmount, bits } = this.state.settings;
      await this.human.holdem.startNewRound({ initialFundAmount, bits });
    } catch (e) {
      this.patch({ error: (e as Error).message });
    } finally {
      this.patch({ dealing: false });
    }
  }

  /** Send the human's action (clamped to a legal one). */
  async act(req: ActionRequest): Promise<void> {
    const s = this.tracker.snapshot;
    const legal = legalActionsFor(s, this.myId);
    if (!legal || s.round === undefined) return;
    const a = toProtocolAction(req, legal);
    if (a.kind === 'fold') await this.human.holdem.fold(s.round);
    else await this.human.holdem.bet(s.round, a.amount);
  }

  cancelAutoDeal() {
    if (this.autoDealTimer) clearTimeout(this.autoDealTimer);
    this.autoDealTimer = undefined;
    if (this.state.nextDealAt) this.patch({ nextDealAt: undefined });
  }

  private onTable(s: TableSnapshot) {
    if (!this.isHost || !this.state.settings.autoDeal || !s.result || s.round === undefined) return;
    if (this.autoDealTimer || this.lastAutoDealtRound === s.round) return;
    this.lastAutoDealtRound = s.round;
    const delay = this.state.settings.autoDealDelayMs;
    this.patch({ nextDealAt: Date.now() + delay });
    this.autoDealTimer = setTimeout(() => {
      this.autoDealTimer = undefined;
      this.patch({ nextDealAt: undefined });
      if (this.human.gameRoom.members.length >= 2) void this.startHand();
    }, delay);
  }

  close() {
    this.cancelAutoDeal();
    for (const id of Array.from(this.bots.keys())) this.removeBot(id);
    this.tracker.close();
    this.human.close();
  }

  /** Leave the current game and start over with a fresh identity (new game room). */
  static resetAndReload() {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('mental-holdem')) sessionStorage.removeItem(k);
    window.location.href = window.location.pathname;
  }
}
