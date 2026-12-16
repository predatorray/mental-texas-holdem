import { ACTION_SCHEMA } from './prompts';
import type { InfoTools, ToolCallRecord } from './types';

/** Provider-neutral tool definitions (JSON Schema). */
export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

const empty = { type: 'object', properties: {}, additionalProperties: false };

export const TOOL_DEFS: ToolDef[] = [
  {
    name: 'get_game_state',
    description: 'Get the current state of the hand from your perspective: your cards, board, pot, stacks, positions, actions so far, and legal actions.',
    parameters: empty,
  },
  {
    name: 'get_hand_history',
    description: 'Get summaries of the most recent completed hands (actions, shown cards, winners).',
    parameters: {
      type: 'object',
      properties: { last_n: { type: 'integer', description: 'How many recent hands (1-20). Default 5.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_table_info',
    description: 'Get table info: blinds, every player\'s stack, re-buys (debt) and net result, hands played.',
    parameters: empty,
  },
  {
    name: 'take_action',
    description: 'Submit your final decision for this turn. Must be called exactly once, last.',
    parameters: ACTION_SCHEMA as unknown as Record<string, unknown>,
  },
];

export const INFO_TOOL_NAMES = new Set(['get_game_state', 'get_hand_history', 'get_table_info']);

export function runInfoTool(tools: InfoTools, name: string, args: unknown): string {
  try {
    switch (name) {
      case 'get_game_state':
        return JSON.stringify(tools.getGameState());
      case 'get_hand_history': {
        const n = Math.max(1, Math.min(20, Number((args as { last_n?: number })?.last_n ?? 5) || 5));
        const h = tools.getHandHistory(n);
        return h.length ? h.join('\n\n') : 'No completed hands yet.';
      }
      case 'get_table_info':
        return JSON.stringify(tools.getTableInfo());
      default:
        return `Unknown tool "${name}".`;
    }
  } catch (e) {
    return `Tool error: ${(e as Error).message}`;
  }
}

export function recordTool(name: string, args: unknown, result: string): ToolCallRecord {
  return { name, args, result: result.length > 400 ? result.slice(0, 400) + '…' : result };
}
