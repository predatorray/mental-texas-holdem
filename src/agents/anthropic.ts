import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaMessageParam,
  BetaToolResultBlockParam,
  BetaToolUnion,
  MessageCreateParamsNonStreaming,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { buildSystemPrompt, buildTurnMessage } from './prompts';
import { fromObject, parseDecisionText } from './parse';
import { INFO_TOOL_NAMES, recordTool, runInfoTool, TOOL_DEFS } from './tools';
import type { Agent, AgentConfig, AgentDecision, DecisionContext, ToolCallRecord } from './types';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = ['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'];

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Claude agent using the official SDK and a manual tool-use loop.
 * Browser calls are enabled with `dangerouslyAllowBrowser`, which makes the SDK
 * send the `anthropic-dangerous-direct-browser-access: true` header (required
 * for CORS). The key is supplied by the user and never leaves their browser
 * except to call the API.
 */
export class AnthropicAgent implements Agent {
  readonly config: AgentConfig;
  private client: Anthropic;

  constructor(config: AgentConfig) {
    this.config = config;
    this.client = new Anthropic({
      apiKey: config.apiKey || null,
      baseURL: config.baseUrl || undefined,
      dangerouslyAllowBrowser: true,
      maxRetries: 2,
    });
  }

  async decide(ctx: DecisionContext): Promise<AgentDecision> {
    const cfg = this.config;
    const model = cfg.model || DEFAULT_ANTHROPIC_MODEL;
    const tools: BetaToolUnion[] = TOOL_DEFS.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters as BetaToolUnion extends { input_schema: infer S } ? S : never,
    })) as BetaToolUnion[];
    const messages: BetaMessageParam[] = [{ role: 'user', content: buildTurnMessage(ctx.view) }];
    const toolCalls: ToolCallRecord[] = [];
    const usage = { inputTokens: 0, outputTokens: 0 };
    const useFallback = cfg.serverFallback !== false && !cfg.baseUrl && FALLBACK_MODELS.includes(model);
    const maxRounds = cfg.maxToolRounds ?? 6;
    let lastText = '';
    let servedModel = model;

    for (let round = 0; round < maxRounds; round++) {
      const params: MessageCreateParamsNonStreaming = {
        model,
        max_tokens: cfg.maxTokens ?? 16000,
        system: buildSystemPrompt(cfg, 'tools'),
        tools,
        // Forced tool_choice is rejected by current models; "auto" + instructions instead.
        tool_choice: { type: 'auto' },
        messages,
        ...(cfg.effort ? { output_config: { effort: cfg.effort as 'low' } } : {}),
        ...(useFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      };
      let res;
      try {
        res = await this.client.beta.messages.create(params, { signal: ctx.signal });
      } catch (e) {
        throw describeError(e);
      }
      servedModel = res.model;
      usage.inputTokens += res.usage.input_tokens;
      usage.outputTokens += res.usage.output_tokens;

      if (res.stop_reason === 'refusal') {
        throw new Error(`Model declined (${res.stop_details?.category ?? 'refusal'})`);
      }
      // Append the full content (including thinking blocks) unchanged.
      messages.push({ role: 'assistant', content: res.content });
      for (const b of res.content) if (b.type === 'text') lastText = b.text;

      const uses = res.content.filter((b) => b.type === 'tool_use');
      if (uses.length === 0) {
        const parsed = parseDecisionText(lastText);
        if (parsed) return { ...parsed, toolCalls, raw: lastText, usage, model: servedModel };
        messages.push({ role: 'user', content: 'You must decide now: call the take_action tool with your action.' });
        continue;
      }

      const action = uses.find((u) => u.name === 'take_action');
      if (action) {
        const parsed = fromObject(action.input);
        if (parsed) {
          toolCalls.push(recordTool('take_action', action.input, 'ok'));
          return { ...parsed, toolCalls, raw: lastText, usage, model: servedModel };
        }
      }
      // Answer every tool_use in a single user message.
      const results: BetaToolResultBlockParam[] = uses.map((u) => {
        if (u.name === 'take_action') {
          return { type: 'tool_result', tool_use_id: u.id, content: 'Invalid arguments: provide action and amount.', is_error: true };
        }
        const out = INFO_TOOL_NAMES.has(u.name) ? runInfoTool(ctx.tools, u.name, u.input) : `Unknown tool ${u.name}`;
        toolCalls.push(recordTool(u.name, u.input, out));
        return { type: 'tool_result', tool_use_id: u.id, content: out };
      });
      messages.push({ role: 'user', content: results });
    }
    const parsed = parseDecisionText(lastText);
    if (parsed) return { ...parsed, toolCalls, raw: lastText, usage, model: servedModel };
    throw new Error('Agent did not produce an action within the tool-round limit');
  }
}

function describeError(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error('Anthropic: invalid API key (401)');
  if (e instanceof Anthropic.PermissionDeniedError) return new Error('Anthropic: permission denied (403)');
  if (e instanceof Anthropic.NotFoundError) return new Error('Anthropic: model not found (404)');
  if (e instanceof Anthropic.RateLimitError) return new Error('Anthropic: rate limited (429)');
  if (e instanceof Anthropic.APIUserAbortError) return Object.assign(new Error('aborted'), { name: 'AbortError' });
  if (e instanceof Anthropic.APIConnectionError) return new Error(`Anthropic: connection error (${e.message})`);
  if (e instanceof Anthropic.APIError) return new Error(`Anthropic API error ${e.status ?? ''}: ${e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}
