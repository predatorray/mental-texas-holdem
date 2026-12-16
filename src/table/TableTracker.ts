import type { EventListener } from '../lib/types';
import type { GameRoomStatus } from '../lib/GameRoom';
import type { TexasHoldemGameRoomEvents, WinningResult } from '../lib/texas-holdem/TexasHoldemGameRoom';
import type { ChatRoomEvents } from '../lib/ChatRoom';
import { bestFive, describeHand, handValueName, toCard, type Card } from './cards';

export type Stage = 'idle' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';

export interface LogEntry {
  id: number;
  kind: 'info' | 'action' | 'street' | 'win';
  text: string;
  playerId?: string;
}

export interface ChatMessage {
  id: number;
  from: string;
  text: string;
  at: number;
}

export interface HandResult {
  round: number;
  how: WinningResult['how'];
  /** Players paid when the hand ended (in payout order; side pots can have several). */
  winners: string[];
  /** Chips paid out per player when the hand ended. */
  payouts: Record<string, number>;
  /** Hand name per player that showed down. */
  handNames: Record<string, string>;
  /** Best five cards per winner, for highlighting. */
  winningCards: Card[];
}

export interface TableSnapshot {
  myId?: string;
  status: GameRoomStatus;
  members: string[];
  names: Record<string, string>;
  round?: number;
  /** Players of the current hand in protocol order: [SB, BB, …, button]. */
  players: string[];
  stacks: Record<string, number>;
  /** Total chips borrowed (automatic rebuys) per player. */
  borrowed: Record<string, number>;
  /** Chips put in the pot this hand. */
  committed: Record<string, number>;
  /** Chips put in the pot on the current street. */
  streetBets: Record<string, number>;
  folded: string[];
  allIn: string[];
  lastAction: Record<string, string>;
  board: Card[];
  holes: Record<string, Card[]>;
  pot: number;
  turn: { player: string; callAmount: number } | null;
  stage: Stage;
  /** Number of completed betting rounds in this hand (0 preflop … 3 after the river bet). */
  streetsCompleted: number;
  result?: HandResult;
  handsPlayed: number;
  log: LogEntry[];
  chat: ChatMessage[];
}

const empty = (): TableSnapshot => ({
  status: 'NotReady',
  members: [],
  names: {},
  players: [],
  stacks: {},
  borrowed: {},
  committed: {},
  streetBets: {},
  folded: [],
  allIn: [],
  lastAction: {},
  board: [],
  holes: {},
  pot: 0,
  turn: null,
  stage: 'idle',
  streetsCompleted: 0,
  handsPlayed: 0,
  log: [],
  chat: [],
});

export interface HoldemLike {
  listener: EventListener<TexasHoldemGameRoomEvents>;
  peerIdAsync: Promise<string>;
  members: string[];
}

export interface ChatLike {
  listener: EventListener<ChatRoomEvents>;
}

const MAX_LOG = 200;

/**
 * Framework-free reducer from the (unchanged) TexasHoldemGameRoom/ChatRoom events to an
 * immutable {@link TableSnapshot}. One tracker per peer: what it shows is exactly what that
 * peer is allowed to know (its own hole cards, plus cards revealed at showdown).
 */
export class TableTracker {
  private snap: TableSnapshot = empty();
  private readonly subscribers = new Set<(s: TableSnapshot) => void>();
  private readonly teardown: Array<() => void> = [];
  private nextId = 1;
  /** The first two bets of a hand are the blinds posted by the protocol. */
  private blindsLeft = 0;

  constructor(holdem: HoldemLike, chat?: ChatLike) {
    const on = <E extends keyof TexasHoldemGameRoomEvents>(event: E, fn: TexasHoldemGameRoomEvents[E]) => {
      holdem.listener.on(event, fn as never);
      this.teardown.push(() => holdem.listener.off(event, fn as never));
    };
    let cancelled = false;
    this.teardown.push(() => (cancelled = true));
    holdem.peerIdAsync.then((id) => !cancelled && this.update({ myId: id }));
    if (holdem.members.length) this.update({ members: [...holdem.members] });

    on('connected', (id) => this.update({ myId: id }));
    on('status', (status) => this.update({ status }));
    on('members', (members) => this.update({ members: [...members] }));
    on('players', (round, players) => this.onPlayers(round, players));
    on('fund', (fund, prev, whose, borrowed) => this.onFund(fund, prev, whose, !!borrowed));
    on('bet', (round, amount, who, allin) => this.onBet(round, amount, who, allin));
    on('fold', (round, who) => this.onFold(round, who));
    on('pot', (round, amount) => round === this.snap.round && this.update({ pot: amount }));
    on('whoseTurn', (round, whose, meta) => {
      if (round !== this.snap.round || this.snap.result) return;
      this.update({ turn: whose ? { player: whose, callAmount: meta?.callAmount ?? 0 } : null });
    });
    on('allSet', (round) => this.onAllSet(round));
    on('board', (round, board) => this.onBoard(round, board.map(toCard)));
    on('hole', (round, whose, hole) => this.onHole(round, whose, hole.map(toCard)));
    on('winner', (result) => this.onWinner(result));

    if (chat) {
      const onName = (name: string, whose: string) => this.update({ names: { ...this.snap.names, [whose]: name } });
      const onText = (text: string, from: string) =>
        this.update({ chat: [...this.snap.chat, { id: this.nextId++, from, text, at: Date.now() }].slice(-MAX_LOG) });
      chat.listener.on('name', onName);
      chat.listener.on('text', onText);
      this.teardown.push(() => {
        chat.listener.off('name', onName);
        chat.listener.off('text', onText);
      });
    }
  }

  get snapshot(): TableSnapshot {
    return this.snap;
  }

  subscribe(fn: (s: TableSnapshot) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  close() {
    this.teardown.forEach((t) => t());
    this.subscribers.clear();
  }

  nameOf(id: string): string {
    return this.snap.names[id] ?? `Player ${id.slice(0, 4)}`;
  }

  private update(patch: Partial<TableSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const s of Array.from(this.subscribers)) s(this.snap);
  }

  private log(kind: LogEntry['kind'], text: string, playerId?: string): LogEntry[] {
    return [...this.snap.log, { id: this.nextId++, kind, text, playerId }].slice(-MAX_LOG);
  }

  private onPlayers(round: number, players: string[]) {
    const s = this.snap;
    const lastAction: Record<string, string> = {};
    this.blindsLeft = 2;
    this.update({
      round,
      players: [...players],
      committed: {},
      streetBets: {},
      folded: [],
      allIn: [],
      lastAction,
      board: [],
      holes: {},
      pot: 0,
      turn: null,
      stage: 'preflop',
      streetsCompleted: 0,
      result: undefined,
      log: [...s.log, { id: this.nextId++, kind: 'street' as const, text: `*** HAND #${round} ***` }].slice(-MAX_LOG),
    });
  }

  private onFund(fund: number, prev: number | undefined, whose: string, borrowed: boolean) {
    const s = this.snap;
    const patch: Partial<TableSnapshot> = { stacks: { ...s.stacks, [whose]: fund } };
    if (borrowed) {
      patch.borrowed = { ...s.borrowed, [whose]: (s.borrowed[whose] ?? 0) + fund - (prev ?? 0) };
      patch.log = this.log('info', `${this.nameOf(whose)} buys in for ${fund - (prev ?? 0)}`, whose);
    } else if (s.result && fund > (prev ?? 0)) {
      const won = fund - (prev ?? 0);
      // Winners are whoever the protocol actually paid (side pots can split a hand).
      const winners = s.result.winners.includes(whose) ? s.result.winners : [...s.result.winners, whose];
      const hole = s.holes[whose];
      const winningCards =
        s.result.handNames[whose] && hole && s.board.length === 5 && !s.result.winners.includes(whose)
          ? [...s.result.winningCards, ...bestFive([...hole, ...s.board])]
          : s.result.winningCards;
      const result = { ...s.result, winners, winningCards, payouts: { ...s.result.payouts, [whose]: (s.result.payouts[whose] ?? 0) + won } };
      const hn = result.handNames[whose];
      patch.result = result;
      patch.log = this.log('win', `${this.nameOf(whose)} wins ${won}${hn ? ` with ${hn}` : ''}`, whose);
    }
    this.update(patch);
  }

  private onBet(round: number, amount: number, who: string, allin: boolean) {
    const s = this.snap;
    if (round !== s.round) return;
    const before = s.streetBets[who] ?? 0;
    const maxBefore = Math.max(0, ...Object.values(s.streetBets));
    const total = before + amount;
    const blind = this.blindsLeft > 0;
    if (blind) this.blindsLeft--;
    let text: string;
    if (blind) text = `${this.blindsLeft === 1 ? 'SB' : 'BB'} ${amount}`;
    else if (allin) text = `All-in ${total}`;
    else if (amount === 0) text = 'Check';
    else if (total <= maxBefore) text = `Call ${amount}`;
    else if (maxBefore === 0) text = `Bet ${total}`;
    else text = `Raise to ${total}`;
    const verb = blind ? `posts ${text}` : text.toLowerCase();
    this.update({
      streetBets: { ...s.streetBets, [who]: total },
      committed: { ...s.committed, [who]: (s.committed[who] ?? 0) + amount },
      allIn: allin && !s.allIn.includes(who) ? [...s.allIn, who] : s.allIn,
      lastAction: { ...s.lastAction, [who]: text },
      turn: s.turn?.player === who ? null : s.turn,
      log: this.log('action', `${this.nameOf(who)} ${verb}`, who),
    });
  }

  private onFold(round: number, who: string) {
    const s = this.snap;
    if (round !== s.round) return;
    this.update({
      folded: s.folded.includes(who) ? s.folded : [...s.folded, who],
      lastAction: { ...s.lastAction, [who]: 'Fold' },
      turn: s.turn?.player === who ? null : s.turn,
      log: this.log('action', `${this.nameOf(who)} folds`, who),
    });
  }

  private onAllSet(round: number) {
    const s = this.snap;
    if (round !== s.round || s.result) return;
    // Keep "Fold"/"All-in" labels, clear per-street ones.
    const lastAction: Record<string, string> = {};
    for (const [p, a] of Object.entries(s.lastAction)) if (a === 'Fold' || a.startsWith('All-in')) lastAction[p] = a;
    this.update({ streetBets: {}, lastAction, streetsCompleted: s.streetsCompleted + 1 });
  }

  private onBoard(round: number, board: Card[]) {
    const s = this.snap;
    if (round !== s.round || board.length <= s.board.length) return;
    const stage: Stage = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
    const name = stage.toUpperCase();
    this.update({ board, stage: s.result ? s.stage : stage, log: this.log('street', `*** ${name} *** [${board.join(' ')}]`) });
  }

  private onHole(round: number, whose: string, hole: Card[]) {
    const s = this.snap;
    if (round !== s.round) return;
    const patch: Partial<TableSnapshot> = { holes: { ...s.holes, [whose]: hole } };
    // Another player's hole cards are only ever revealed at showdown.
    if (whose !== s.myId) {
      if (!s.result) patch.stage = 'showdown';
      const hn = s.board.length >= 3 ? describeHand([...hole, ...s.board]) : '';
      patch.log = this.log('info', `${this.nameOf(whose)} shows [${hole.join(' ')}]${hn ? ` (${hn})` : ''}`, whose);
    }
    this.update(patch);
  }

  private onWinner(r: WinningResult) {
    const s = this.snap;
    if (r.round !== s.round) return;
    const handNames: Record<string, string> = {};
    let winners: string[];
    const winningCards: Card[] = [];
    if (r.how === 'LastOneWins') {
      winners = [r.winner];
    } else {
      // phe: lower strength = better hand, the TexasHoldemGameRoom sorts ascending.
      // Winners are filled in from the payouts that follow this event.
      for (const tier of r.showdown) for (const p of tier.players) handNames[p] = handValueName(tier.handValue);
      winners = [];
    }
    this.update({
      result: { round: r.round, how: r.how, winners, payouts: {}, handNames, winningCards },
      stage: 'complete',
      turn: null,
      handsPlayed: s.handsPlayed + 1,
    });
  }
}
