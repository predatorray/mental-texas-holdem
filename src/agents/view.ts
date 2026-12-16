import { RANK_NAME, rankValue } from './engine/cards';
import { evaluate } from './engine/evaluator';
import type { Card } from '../table/cards';
import type { TableSnapshot } from '../table/TableTracker';
import { BIG_BLIND, legalActionNames, type LegalActions } from '../table/legal';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';

/** Everything a player is allowed to know at decision time (no hidden cards). */
export interface PlayerView {
  handNumber: number;
  street: Street;
  board: Card[];
  you: {
    name: string;
    position: string;
    holeCards: Card[];
    hand: string;
    stack: number;
    betThisStreet: number;
    stackInBigBlinds: number;
  };
  table: Array<{
    name: string;
    position: string;
    stack: number;
    betThisStreet: number;
    status: 'active' | 'folded' | 'all-in';
    isYou: boolean;
  }>;
  pot: number;
  currentBet: number;
  toCall: number;
  legalActions: string[];
  minRaiseTo: number | null;
  maxRaiseTo: number;
  blinds: { smallBlind: number; bigBlind: number };
  actionsThisHand: string[];
}

/**
 * Position labels for the protocol's player order [SB, BB, …, button]. Heads-up the first
 * player is both SB and button.
 */
export function positionLabels(n: number): string[] {
  if (n === 2) return ['BTN/SB', 'BB'];
  const middle: Record<number, string[]> = {
    0: [],
    1: ['UTG'],
    2: ['UTG', 'CO'],
    3: ['UTG', 'HJ', 'CO'],
    4: ['UTG', 'MP', 'HJ', 'CO'],
    5: ['UTG', 'UTG+1', 'MP', 'HJ', 'CO'],
    6: ['UTG', 'UTG+1', 'UTG+2', 'MP', 'HJ', 'CO'],
    7: ['UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'HJ', 'CO'],
  };
  return ['SB', 'BB', ...(middle[n - 3] ?? Array.from({ length: n - 3 }, (_, i) => `P${i + 3}`)), 'BTN'];
}

export function streetOf(s: TableSnapshot): Street {
  return s.board.length >= 5 ? 'river' : s.board.length === 4 ? 'turn' : s.board.length === 3 ? 'flop' : 'preflop';
}

export function buildPlayerView(s: TableSnapshot, me: string, legal: LegalActions, nameOf: (id: string) => string): PlayerView {
  const pos = positionLabels(s.players.length);
  const idx = s.players.indexOf(me);
  const stack = s.stacks[me] ?? 0;
  const hole = s.holes[me] ?? [];
  return {
    handNumber: s.round ?? 0,
    street: streetOf(s),
    board: s.board.slice(),
    you: {
      name: nameOf(me),
      position: pos[idx] ?? '?',
      holeCards: hole.slice(),
      hand: describeHoldings(hole, s.board),
      stack,
      betThisStreet: s.streetBets[me] ?? 0,
      stackInBigBlinds: Math.round((stack / BIG_BLIND) * 10) / 10,
    },
    table: s.players.map((p, i) => ({
      name: nameOf(p),
      position: pos[i],
      stack: s.stacks[p] ?? 0,
      betThisStreet: s.streetBets[p] ?? 0,
      status: s.folded.includes(p) ? 'folded' : s.allIn.includes(p) ? 'all-in' : 'active',
      isYou: p === me,
    })),
    pot: s.pot,
    currentBet: legal.currentBet,
    toCall: legal.callAmount,
    legalActions: legalActionNames(legal),
    minRaiseTo: legal.canRaise ? legal.minRaiseTo : null,
    maxRaiseTo: legal.maxRaiseTo,
    blinds: { smallBlind: 1, bigBlind: BIG_BLIND },
    actionsThisHand: handLog(s),
  };
}

/** Log lines of the current hand (from its "*** HAND #n ***" marker on). */
export function handLog(s: TableSnapshot): string[] {
  let start = 0;
  for (let i = s.log.length - 1; i >= 0; i--) {
    if (s.log[i].text.startsWith('*** HAND #')) {
      start = i + 1;
      break;
    }
  }
  return s.log.slice(start).map((e) => e.text);
}

/** "Pocket Aces", "Ace-King suited" preflop; best made hand postflop. */
export function describeHoldings(hole: Card[], board: Card[]): string {
  if (hole.length !== 2) return '';
  if (board.length >= 3) return evaluate([...hole, ...board]).name;
  const [a, b] = hole.slice().sort((x, y) => rankValue(y) - rankValue(x));
  const name = (c: Card) => RANK_NAME[c[0]];
  if (a[0] === b[0]) return `Pocket ${name(a) === 'Six' ? 'Sixes' : name(a) + 's'}`;
  return `${name(a)}-${name(b)} ${a[1] === b[1] ? 'suited' : 'offsuit'}`;
}

export function renderViewText(v: PlayerView): string {
  const lines: string[] = [];
  lines.push(`Hand #${v.handNumber} — ${v.street.toUpperCase()} — blinds ${v.blinds.smallBlind}/${v.blinds.bigBlind}.`);
  lines.push(`Your cards: ${v.you.holeCards.join(' ')} (${v.you.hand}) | Position: ${v.you.position} | Stack: ${v.you.stack} (${v.you.stackInBigBlinds} BB)`);
  lines.push(`Board: ${v.board.length ? v.board.join(' ') : '(none)'}`);
  lines.push(`Pot: ${v.pot} | Current bet: ${v.currentBet} | Your bet this street: ${v.you.betThisStreet} | To call: ${v.toCall}`);
  lines.push('Table (action order, button last):');
  for (const s of v.table) lines.push(`  ${s.isYou ? '*' : ' '} ${s.name} [${s.position}] stack ${s.stack}, bet ${s.betThisStreet}, ${s.status}`);
  lines.push('Action so far this hand:');
  for (const a of v.actionsThisHand) lines.push(`  - ${a}`);
  lines.push(`Legal actions: ${v.legalActions.join(', ')}${v.minRaiseTo !== null ? ` (bet/raise TO between ${v.minRaiseTo} and ${v.maxRaiseTo})` : ''}`);
  return lines.join('\n');
}
