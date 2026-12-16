import type { PeerStack } from '../net/createPeer';
import { TableTracker, type TableSnapshot } from '../table/TableTracker';
import { legalActionsFor, toProtocolAction, type ActionRequest, type LegalActions } from '../table/legal';
import { BotAgent } from './bot';
import { buildPlayerView } from './view';
import type { Agent, AgentConfig, AgentDecision, InfoTools } from './types';

export interface BotNote {
  thinking: boolean;
  /** Short status, e.g. "thinking…", "downloading model 40%", an error. */
  status?: string;
  reasoning?: string;
  lastDecisionMs?: number;
  errors: number;
  /** Set when the configured provider failed and the rule bot took over. */
  fallback?: boolean;
}

export interface BotControllerOptions {
  /** Minimum time a decision takes (so humans can follow the action). */
  minThinkMs?: number;
  /** Post the reasoning to the table chat after acting. */
  talk?: boolean;
  onNote?: (note: BotNote) => void;
}

const BOARD_FOR_STREET = [0, 3, 4, 5];

/**
 * Drives one bot peer. The bot only ever looks at its own peer's {@link TableTracker}, which is
 * fed by its own TexasHoldemGameRoom: it sees its own hole cards and nothing else hidden.
 */
export class BotController {
  readonly tracker: TableTracker;
  private readonly peer: PeerStack;
  private agent: Agent;
  private readonly fallbackAgent: BotAgent;
  private opts: BotControllerOptions;
  private note: BotNote = { thinking: false, errors: 0 };
  private wasMyTurn = false;
  private pendingTurn = false;
  private deciding = false;
  private closed = false;
  private abort?: AbortController;
  private readonly unsubscribe: () => void;

  constructor(peer: PeerStack, agent: Agent, opts: BotControllerOptions = {}) {
    this.peer = peer;
    this.agent = agent;
    this.fallbackAgent = new BotAgent({ ...agent.config, provider: 'bot', botStyle: 'balanced' });
    this.opts = opts;
    this.tracker = new TableTracker(peer.holdem, peer.chat);
    this.unsubscribe = this.tracker.subscribe((s) => this.onSnapshot(s));
  }

  setOptions(p: Partial<BotControllerOptions>) {
    this.opts = { ...this.opts, ...p };
  }

  get config(): AgentConfig {
    return this.agent.config;
  }

  /** Announce the bot's name and warm the agent up (model download etc.). */
  async start(): Promise<void> {
    void this.peer.chat.setMyName(this.agent.config.name);
    if (this.agent.prepare) {
      this.setNote({ status: 'preparing…' });
      try {
        const msg = await this.agent.prepare((m) => this.setNote({ status: m }));
        this.setNote({ status: msg || undefined });
      } catch (e) {
        this.useFallback(e);
      }
    }
  }

  close() {
    this.closed = true;
    this.abort?.abort();
    this.unsubscribe();
    this.tracker.close();
    this.agent.dispose?.();
    this.peer.close();
  }

  private setNote(patch: Partial<BotNote>) {
    this.note = { ...this.note, ...patch };
    this.opts.onNote?.(this.note);
  }

  private useFallback(e: unknown) {
    console.warn(`[bot ${this.agent.config.name}] provider failed, using the rule bot:`, e);
    this.agent.dispose?.();
    this.agent = this.fallbackAgent;
    this.setNote({ fallback: true, status: `fallback: ${(e as Error)?.message ?? e}`.slice(0, 160) });
  }

  private onSnapshot(s: TableSnapshot) {
    const me = this.peer.peerId;
    const myTurn = s.turn?.player === me && !s.result;
    if (myTurn && !this.wasMyTurn) this.pendingTurn = true;
    if (!myTurn) this.pendingTurn = false;
    this.wasMyTurn = myTurn;
    if (this.pendingTurn && !this.deciding && this.ready(s)) {
      this.pendingTurn = false;
      void this.decide();
    }
  }

  /** The turn may be announced before this peer has decrypted the new street's cards. */
  private ready(s: TableSnapshot): boolean {
    const me = this.peer.peerId;
    const expectedBoard = BOARD_FOR_STREET[Math.min(3, s.streetsCompleted)];
    return (s.holes[me]?.length ?? 0) === 2 && s.board.length >= expectedBoard;
  }

  private async decide() {
    this.deciding = true;
    const started = Date.now();
    const s = this.tracker.snapshot;
    const round = s.round!;
    const legal = legalActionsFor(s, this.peer.peerId);
    if (!legal) {
      this.deciding = false;
      return;
    }
    this.setNote({ thinking: true, status: 'thinking…' });
    let decision: AgentDecision | null = null;
    try {
      decision = await this.ask(this.agent, s, legal);
    } catch (e) {
      if (this.closed) return;
      this.setNote({ errors: this.note.errors + 1 });
      console.warn(`[bot ${this.agent.config.name}] decision failed:`, e);
      try {
        decision = await this.ask(this.fallbackAgent, s, legal);
      } catch {
        decision = null;
      }
    }
    const wait = (this.opts.minThinkMs ?? 0) - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (this.closed) return;
    const req: ActionRequest = decision?.action ?? { type: legal.canCheck ? 'check' : 'fold' };
    const action = toProtocolAction(req, legal);
    this.setNote({ thinking: false, status: undefined, reasoning: decision?.reasoning, lastDecisionMs: Date.now() - started });
    this.deciding = false;
    // Only act if it is still our turn in the same hand.
    const now = this.tracker.snapshot;
    if (now.round !== round || now.turn?.player !== this.peer.peerId) return;
    if (action.kind === 'fold') await this.peer.holdem.fold(round);
    else await this.peer.holdem.bet(round, action.amount);
    if (this.opts.talk && decision?.reasoning) void this.peer.chat.sendTextMessage(decision.reasoning);
  }

  private async ask(agent: Agent, s: TableSnapshot, legal: LegalActions): Promise<AgentDecision> {
    const nameOf = (id: string) => this.tracker.nameOf(id);
    const view = buildPlayerView(s, this.peer.peerId, legal, nameOf);
    const tools: InfoTools = {
      getGameState: () => view,
      getHandHistory: (n) => handHistory(this.tracker.snapshot, n),
      getTableInfo: () => ({
        blinds: { smallBlind: 1, bigBlind: 2 },
        handsPlayed: s.handsPlayed,
        players: s.players.map((p) => ({
          name: nameOf(p),
          stack: s.stacks[p] ?? 0,
          rebuys: s.borrowed[p] ?? 0,
          net: (s.stacks[p] ?? 0) - (s.borrowed[p] ?? 0),
        })),
      }),
    };
    this.abort = new AbortController();
    const timeoutMs = agent.config.timeoutMs ?? 60_000;
    const timer = setTimeout(() => this.abort?.abort(), timeoutMs);
    try {
      return await agent.decide({ view, legal, tools, signal: this.abort.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Completed hands as text blocks, most recent last. */
export function handHistory(s: TableSnapshot, lastN: number): string[] {
  const hands: string[][] = [];
  for (const e of s.log) {
    if (e.text.startsWith('*** HAND #')) hands.push([]);
    if (hands.length) hands[hands.length - 1].push(e.text);
  }
  const done = s.result ? hands : hands.slice(0, -1);
  return done.slice(-lastN).map((h) => h.join('\n'));
}
