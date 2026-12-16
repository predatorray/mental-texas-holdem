import { createRng, seedFromString } from './engine/cards';
import { chenScore, estimateEquity } from './engine/equity';
import type { ActionRequest } from '../table/legal';
import type { Agent, AgentConfig, AgentDecision, BotStyle, DecisionContext } from './types';

interface StyleParams {
  /** Chen score needed to open-raise. */
  openChen: number;
  /** Chen score needed to call a raise. */
  callChen: number;
  /** Equity edge over pot odds required to continue. */
  callMargin: number;
  /** Equity required to bet/raise for value. */
  valueEquity: number;
  bluffFreq: number;
  sizing: number; // fraction of pot
}

const STYLES: Record<Exclude<BotStyle, 'random'>, StyleParams> = {
  balanced: { openChen: 8, callChen: 10, callMargin: 0.03, valueEquity: 0.62, bluffFreq: 0.08, sizing: 0.6 },
  tight: { openChen: 10, callChen: 12, callMargin: 0.08, valueEquity: 0.7, bluffFreq: 0.03, sizing: 0.6 },
  loose: { openChen: 6, callChen: 7, callMargin: -0.02, valueEquity: 0.58, bluffFreq: 0.1, sizing: 0.5 },
  aggressive: { openChen: 7, callChen: 9, callMargin: 0.02, valueEquity: 0.55, bluffFreq: 0.2, sizing: 0.85 },
};

/**
 * Rule-based bot: Chen formula preflop, Monte Carlo equity vs pot odds postflop,
 * push/fold when short. Deterministic given the seed + game state.
 */
export class BotAgent implements Agent {
  readonly config: AgentConfig;
  private readonly seed: number;

  constructor(config: AgentConfig, seed = 1) {
    this.config = config;
    this.seed = seed ^ seedFromString(config.id);
  }

  async decide(ctx: DecisionContext): Promise<AgentDecision> {
    const { view } = ctx;
    const rng = createRng(this.seed ^ (view.handNumber * 7919) ^ (view.actionsThisHand.length * 104729));
    const style = this.config.botStyle ?? 'balanced';
    const decision = style === 'random' ? this.randomDecision(ctx, rng) : this.ruleDecision(ctx, STYLES[style], rng);
    // Tiny artificial "think" time so the UI can breathe.
    await new Promise((r) => setTimeout(r, 0));
    return { ...decision, toolCalls: [] };
  }

  private randomDecision({ legal }: DecisionContext, rng: () => number): Omit<AgentDecision, 'toolCalls'> {
    const r = rng();
    if (r < 0.2 && !legal.canCheck) return { action: { type: 'fold' }, reasoning: 'Random fold.' };
    if (r < 0.75) return { action: legal.canCheck ? { type: 'check' } : { type: 'call' }, reasoning: 'Random passive.' };
    if (legal.canRaise) {
      const amt = legal.minRaiseTo + Math.floor(rng() * (legal.maxRaiseTo - legal.minRaiseTo) * 0.3);
      return { action: { type: legal.isBet ? 'bet' : 'raise', amount: amt }, reasoning: 'Random aggression.' };
    }
    return { action: legal.canCheck ? { type: 'check' } : { type: 'call' }, reasoning: 'Random call.' };
  }

  private ruleDecision({ view, legal }: DecisionContext, s: StyleParams, rng: () => number): Omit<AgentDecision, 'toolCalls'> {
    const bb = view.blinds.bigBlind;
    const stackBB = (view.you.stack + view.you.betThisStreet) / bb;
    const opponents = view.table.filter((p) => !p.isYou && p.status !== 'folded').length;
    const passive = (why: string): Omit<AgentDecision, 'toolCalls'> =>
      legal.canCheck ? { action: { type: 'check' }, reasoning: why } : { action: { type: 'fold' }, reasoning: why };
    const raiseTo = (to: number, why: string): Omit<AgentDecision, 'toolCalls'> => {
      if (!legal.canRaise) return legal.canCall ? { action: { type: 'call' }, reasoning: why } : { action: { type: 'check' }, reasoning: why };
      const amount = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(to)));
      if (amount >= legal.maxRaiseTo * 0.9) return { action: { type: 'allin' }, reasoning: why };
      return { action: { type: legal.isBet ? 'bet' : 'raise', amount } as ActionRequest, reasoning: why };
    };

    if (view.street === 'preflop') {
      const chen = chenScore(view.you.holeCards);
      const facingRaise = legal.currentBet > bb;
      // Short stack: push/fold.
      if (stackBB <= 12) {
        const pushThreshold = stackBB <= 6 ? 5 : 7;
        if (chen >= pushThreshold + (facingRaise ? 2 : 0)) return { action: { type: 'allin' }, reasoning: `Short stack (${stackBB.toFixed(1)} BB) — shoving with a playable hand.` };
        return passive('Short stack, hand too weak to shove.');
      }
      if (!facingRaise) {
        if (chen >= s.openChen || (rng() < s.bluffFreq && chen >= s.openChen - 3)) return raiseTo(bb * (2.5 + (rng() < 0.5 ? 0 : 0.5)), `Opening with a decent hand (Chen ${chen}).`);
        if (legal.canCheck) return { action: { type: 'check' }, reasoning: 'Free look from the big blind.' };
        if (chen >= s.openChen - 2 && legal.callAmount <= bb) return { action: { type: 'call' }, reasoning: 'Cheap limp with a speculative hand.' };
        return { action: { type: 'fold' }, reasoning: `Weak hand (Chen ${chen}).` };
      }
      if (chen >= s.callChen + 4) return raiseTo(legal.currentBet * 3, 'Premium hand — re-raising.');
      const priceBB = legal.callAmount / bb;
      if (chen >= s.callChen || (chen >= s.callChen - 2 && priceBB <= 3)) return { action: { type: 'call' }, reasoning: 'Strong enough to call the raise.' };
      return passive('Folding to the raise.');
    }

    // Postflop: equity vs pot odds.
    const equity = estimateEquity(view.you.holeCards, view.board, Math.max(1, opponents), 250, rng);
    const potOdds = legal.callAmount > 0 ? legal.callAmount / (view.pot + legal.callAmount) : 0;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    if (equity >= s.valueEquity + 0.15 && legal.canRaise) {
      return raiseTo(Math.max(legal.currentBet * 2.5, view.pot * s.sizing + legal.currentBet), `Strong hand (equity ~${pct(equity)}) — building the pot.`);
    }
    if (equity >= s.valueEquity && legal.canRaise && legal.callAmount === 0) {
      return raiseTo(view.pot * s.sizing, `Value bet with ~${pct(equity)} equity.`);
    }
    if (legal.callAmount === 0) {
      if (rng() < s.bluffFreq && legal.canRaise && opponents <= 2) return raiseTo(view.pot * 0.5, 'Taking a stab at the pot.');
      return { action: { type: 'check' }, reasoning: `Checking with ~${pct(equity)} equity.` };
    }
    if (equity >= potOdds + s.callMargin) return { action: { type: 'call' }, reasoning: `Equity ~${pct(equity)} beats pot odds ${pct(potOdds)}.` };
    return { action: { type: 'fold' }, reasoning: `Equity ~${pct(equity)} below pot odds ${pct(potOdds)}.` };
  }
}
