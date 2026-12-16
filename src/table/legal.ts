import type { TableSnapshot } from './TableTracker';

/** Big blind of the (unchanged) TexasHoldemGameRoom: SB posts 1, BB posts 2. */
export const BIG_BLIND = 2;

/** Legal actions for the player to act. Bet/raise sizes are street totals ("raise TO"). */
export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Chips needed to call, capped at the stack. */
  callAmount: number;
  /** No bet yet on this street, so an aggressive action is a "bet". */
  isBet: boolean;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  currentBet: number;
  playerBet: number;
  stack: number;
  pot: number;
}

export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

export interface ActionRequest {
  type: ActionType;
  /** For bet/raise: total street bet ("raise to"). */
  amount?: number;
}

/** What to send through TexasHoldemGameRoom: fold, or bet N chips (0 = check). */
export type ProtocolAction = { kind: 'fold' } | { kind: 'bet'; amount: number };

export function legalActionsFor(s: TableSnapshot, playerId: string): LegalActions | null {
  if (!s.turn || s.turn.player !== playerId || s.result) return null;
  const stack = s.stacks[playerId] ?? 0;
  const playerBet = s.streetBets[playerId] ?? 0;
  const currentBet = Math.max(0, ...Object.values(s.streetBets));
  const callAmount = Math.min(s.turn.callAmount, stack);
  const othersCanAct = s.players.some((p) => p !== playerId && !s.folded.includes(p) && !s.allIn.includes(p));
  const maxRaiseTo = playerBet + stack;
  const canRaise = stack > s.turn.callAmount && othersCanAct;
  const minRaiseTo = Math.min(maxRaiseTo, Math.max(currentBet + BIG_BLIND, BIG_BLIND));
  return {
    canFold: true,
    canCheck: s.turn.callAmount === 0,
    canCall: s.turn.callAmount > 0,
    callAmount,
    isBet: currentBet === 0,
    canRaise,
    minRaiseTo,
    maxRaiseTo,
    currentBet,
    playerBet,
    stack,
    pot: s.pot,
  };
}

/** Clamp any requested action to a legal one and convert it to the protocol's bet amount. */
export function toProtocolAction(req: ActionRequest, legal: LegalActions): ProtocolAction {
  const call = (): ProtocolAction => ({ kind: 'bet', amount: legal.canCheck ? 0 : legal.callAmount });
  switch (req.type) {
    case 'fold':
      return { kind: 'fold' };
    case 'check':
    case 'call':
      return call();
    case 'allin':
      return { kind: 'bet', amount: legal.stack };
    case 'bet':
    case 'raise': {
      if (!legal.canRaise) return call();
      const to = Math.round(Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, req.amount ?? legal.minRaiseTo)));
      return { kind: 'bet', amount: to - legal.playerBet };
    }
  }
}

export function legalActionNames(legal: LegalActions): string[] {
  const out = ['fold'];
  if (legal.canCheck) out.push('check');
  if (legal.canCall) out.push('call');
  if (legal.canRaise) out.push(legal.isBet ? 'bet' : 'raise');
  out.push('allin');
  return out;
}
