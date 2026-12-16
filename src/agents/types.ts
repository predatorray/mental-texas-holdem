import type { ActionRequest, LegalActions } from '../table/legal';
import type { PlayerView } from './view';

export type ProviderKind = 'local' | 'openai' | 'anthropic' | 'bot';

export type BotStyle = 'balanced' | 'tight' | 'loose' | 'aggressive' | 'random';

export interface AgentConfig {
  id: string;
  name: string;
  provider: ProviderKind;
  /** Model name for openai/anthropic. */
  model?: string;
  apiKey?: string;
  /** Custom endpoint (OpenAI-compatible or Anthropic-compatible proxy). */
  baseUrl?: string;
  /** Player-specific strategy, appended to the built-in system prompt. */
  strategyPrompt?: string;
  /** Character preset id from personas.ts. */
  persona?: string;
  temperature?: number;
  /** OpenAI reasoning models: minimal|low|medium|high. Anthropic: low|medium|high|xhigh|max. */
  effort?: string;
  maxTokens?: number;
  /** Per-decision timeout (ms). */
  timeoutMs?: number;
  /** Max tool-call round trips per decision. */
  maxToolRounds?: number;
  botStyle?: BotStyle;
  /** Anthropic: request server-side refusal fallbacks where supported. Default true. */
  serverFallback?: boolean;
  color?: string;
}

export interface ToolCallRecord {
  name: string;
  args: unknown;
  result: string;
}

export interface AgentDecision {
  action: ActionRequest;
  reasoning?: string;
  toolCalls: ToolCallRecord[];
  raw?: string;
  usage?: { inputTokens: number; outputTokens: number };
  model?: string;
}

export interface DecisionContext {
  view: PlayerView;
  legal: LegalActions;
  signal: AbortSignal;
  tools: InfoTools;
}

/** Read-only information an agent may ask for. Built from its own peer's view only. */
export interface InfoTools {
  getGameState(): PlayerView;
  getHandHistory(lastN: number): string[];
  getTableInfo(): unknown;
}

export interface Agent {
  readonly config: AgentConfig;
  /** Optional warm-up (e.g. model download/availability check). */
  prepare?(onProgress?: (msg: string) => void): Promise<string | void>;
  decide(ctx: DecisionContext): Promise<AgentDecision>;
  dispose?(): void;
}

export const DEFAULT_MODELS: Record<ProviderKind, string[]> = {
  local: ['gemini-nano (browser)'],
  openai: ['gpt-5.2', 'gpt-5-mini', 'gpt-5-nano', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o-mini', 'o4-mini'],
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
  bot: [],
};
