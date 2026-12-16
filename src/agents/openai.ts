import OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { buildSystemPrompt, buildTurnMessage } from './prompts';
import { fromObject, parseDecisionText } from './parse';
import { INFO_TOOL_NAMES, recordTool, runInfoTool, TOOL_DEFS } from './tools';
import type { Agent, AgentConfig, AgentDecision, DecisionContext, ToolCallRecord } from './types';

/**
 * OpenAI Chat Completions agent with function calling. Works with any
 * OpenAI-compatible endpoint (set baseUrl), e.g. OpenRouter, Ollama, LM Studio.
 */
export class OpenAIAgent implements Agent {
  readonly config: AgentConfig;
  private client: OpenAI;

  constructor(config: AgentConfig) {
    this.config = config;
    this.client = new OpenAI({
      apiKey: config.apiKey || 'not-needed',
      baseURL: config.baseUrl || undefined,
      // Keys are entered by the user and stay in their browser.
      dangerouslyAllowBrowser: true,
      maxRetries: 2,
    });
  }

  async decide(ctx: DecisionContext): Promise<AgentDecision> {
    const cfg = this.config;
    const model = cfg.model || 'gpt-5-mini';
    const tools: ChatCompletionTool[] = TOOL_DEFS.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: buildSystemPrompt(cfg, 'tools') },
      { role: 'user', content: buildTurnMessage(ctx.view) },
    ];
    const toolCalls: ToolCallRecord[] = [];
    const usage = { inputTokens: 0, outputTokens: 0 };
    const maxRounds = cfg.maxToolRounds ?? 6;
    let lastText = '';
    let nudged = false;

    for (let round = 0; round < maxRounds; round++) {
      const res = await this.client.chat.completions.create(
        {
          model,
          messages,
          tools,
          tool_choice: 'auto',
          ...(cfg.temperature !== undefined ? { temperature: cfg.temperature } : {}),
          ...(cfg.effort ? { reasoning_effort: cfg.effort as 'low' } : {}),
          ...(cfg.maxTokens ? { max_completion_tokens: cfg.maxTokens } : {}),
        },
        { signal: ctx.signal },
      );
      usage.inputTokens += res.usage?.prompt_tokens ?? 0;
      usage.outputTokens += res.usage?.completion_tokens ?? 0;
      const msg = res.choices[0]?.message;
      if (!msg) throw new Error('Empty response from model');
      messages.push(msg as ChatCompletionMessageParam);
      lastText = msg.content ?? lastText;

      const calls = (msg.tool_calls ?? []).filter((c) => c.type === 'function');
      if (calls.length === 0) {
        const parsed = parseDecisionText(lastText);
        if (parsed) return { ...parsed, toolCalls, raw: lastText, usage, model: res.model };
        if (nudged) break;
        nudged = true;
        messages.push({ role: 'user', content: 'You must decide now: call the take_action tool with your action.' });
        continue;
      }

      for (const call of calls) {
        let args: unknown = {};
        try {
          args = JSON.parse(call.function.arguments || '{}');
        } catch {
          args = {};
        }
        if (call.function.name === 'take_action') {
          const parsed = fromObject(args);
          if (parsed) {
            toolCalls.push(recordTool('take_action', args, 'ok'));
            return { ...parsed, toolCalls, raw: lastText, usage, model: res.model };
          }
          messages.push({ role: 'tool', tool_call_id: call.id, content: 'Invalid take_action arguments. Provide action and amount.' });
          continue;
        }
        const result = INFO_TOOL_NAMES.has(call.function.name) ? runInfoTool(ctx.tools, call.function.name, args) : `Unknown tool ${call.function.name}`;
        toolCalls.push(recordTool(call.function.name, args, result));
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      }
    }
    const parsed = parseDecisionText(lastText);
    if (parsed) return { ...parsed, toolCalls, raw: lastText, usage };
    throw new Error('Agent did not produce an action within the tool-round limit');
  }
}
