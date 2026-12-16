import { getPersona } from './personas';
import type { AgentConfig } from './types';
import { renderViewText, type PlayerView } from './view';

export const BASE_SYSTEM_PROMPT = `You are an AI poker player in a No-Limit Texas Hold'em cash game against humans and other AI agents. The deck is shuffled and dealt with a cryptographic "mental poker" protocol, so nobody (not even the host) can see your cards. Your goal is to win as many chips as possible.

RULES:
- Each player gets 2 private hole cards. Up to 5 community cards are dealt: flop (3), turn (1), river (1). Best 5-card hand from your 2 hole cards + the board wins.
- Hand ranks (high→low): straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, one pair, high card.
- Blinds are fixed: small blind 1, big blind 2. A player who runs out of chips is automatically re-bought (counted as debt), so chip results matter, not survival.
- Betting rounds: preflop, flop, turn, river. On your turn you may fold, check (only if nothing to call), call, bet (if nobody has bet this street), raise, or go all-in.
- Bet and raise amounts are the TOTAL you will have in front of you on this street ("raise TO"), not the increment. The maximum is your whole stack (all-in).

CARD NOTATION: rank + suit, e.g. "As" = Ace of spades, "Td" = Ten of diamonds, "7c", "Kh". Ranks: 2-9, T, J, Q, K, A. Suits: c d h s.

GENERAL ADVICE: Consider position, stack size in big blinds, pot odds and opponents' tendencies. Avoid folding when you can check for free.`;

export const TOOL_INSTRUCTIONS = `TOOLS: get_game_state (current situation), get_hand_history (recent completed hands, including shown cards), get_table_info (stacks, re-buys, hands played). The current situation is already given in the user message, so only call info tools if you need more. You MUST finish every turn by calling take_action exactly once with your decision. Keep "reasoning" to at most 25 words — it is displayed to the other players.`;

export const JSON_INSTRUCTIONS = `RESPONSE FORMAT: Reply with ONLY a JSON object, no other text:
{"reasoning": "<at most 25 words>", "action": "fold" | "check" | "call" | "bet" | "raise" | "allin", "amount": <integer total bet for bet/raise, otherwise 0>}`;

export function buildSystemPrompt(cfg: AgentConfig, mode: 'tools' | 'json'): string {
  const parts = [BASE_SYSTEM_PROMPT, mode === 'tools' ? TOOL_INSTRUCTIONS : JSON_INSTRUCTIONS];
  parts.push(`Your player name is "${cfg.name}".`);
  const persona = cfg.persona ? getPersona(cfg.persona) : undefined;
  if (persona) parts.push(`YOUR CHARACTER (stay in character):\n${persona.prompt}`);
  if (cfg.strategyPrompt?.trim()) parts.push(`YOUR STRATEGY (from your owner — follow it):\n${cfg.strategyPrompt.trim()}`);
  return parts.join('\n\n');
}

export function buildTurnMessage(view: PlayerView, extra?: string): string {
  return `It is your turn to act.\n\n${renderViewText(view)}${extra ? `\n\n${extra}` : ''}`;
}

/** JSON schema for the final decision (structured output and take_action). */
export const ACTION_SCHEMA = {
  type: 'object',
  properties: {
    reasoning: { type: 'string', maxLength: 200, description: 'At most 25 words explaining the decision (shown to other players).' },
    action: { type: 'string', enum: ['fold', 'check', 'call', 'bet', 'raise', 'allin'] },
    amount: {
      type: 'integer',
      description: 'For bet/raise: the TOTAL amount you will have bet this street (raise TO). Use 0 for other actions.',
    },
  },
  required: ['reasoning', 'action', 'amount'],
  additionalProperties: false,
} as const;
