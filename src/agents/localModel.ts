import { ACTION_SCHEMA, buildSystemPrompt, buildTurnMessage } from './prompts';
import { parseDecisionText } from './parse';
import type { Agent, AgentConfig, AgentDecision, DecisionContext } from './types';

import { LANG_OPTS, localModelAvailability, type LMSession, type LMStatic } from './localAvailability';

/** Agent backed by the browser's on-device LanguageModel (Gemini Nano in Chrome). */
export class LocalModelAgent implements Agent {
  readonly config: AgentConfig;
  private base: LMSession | null = null;

  constructor(config: AgentConfig) {
    this.config = config;
  }

  async prepare(onProgress?: (msg: string) => void): Promise<string> {
    const LM = window.LanguageModel;
    if (!LM) throw new Error('This browser has no built-in LanguageModel (Prompt API). Use Chrome 138+ with built-in AI enabled, or pick another provider.');
    const avail = await localModelAvailability();
    if (avail === 'unavailable' || avail === 'unsupported') throw new Error('The on-device language model is unavailable on this device.');
    const opts: Parameters<LMStatic['create']>[0] = {
      ...LANG_OPTS,
      initialPrompts: [{ role: 'system', content: buildSystemPrompt(this.config, 'json') }],
      monitor: (m) =>
        m.addEventListener('downloadprogress', (e) => {
          const loaded = (e as unknown as { loaded: number }).loaded;
          onProgress?.(`Downloading on-device model… ${Math.round(loaded * 100)}%`);
        }),
    };
    if (this.config.temperature !== undefined) {
      try {
        const p = await LM.params?.();
        opts.temperature = this.config.temperature;
        opts.topK = p?.defaultTopK ?? 3;
      } catch {
        /* sampling params not exposed in this context */
      }
    }
    try {
      this.base = await LM.create(opts);
    } catch (e) {
      // Retry without sampling params / language hints (older implementations).
      delete opts.temperature;
      delete opts.topK;
      try {
        this.base = await LM.create({ initialPrompts: opts.initialPrompts, monitor: opts.monitor });
      } catch {
        throw e;
      }
    }
    return avail === 'available' ? 'On-device model ready' : 'On-device model downloaded';
  }

  async decide(ctx: DecisionContext): Promise<AgentDecision> {
    if (!this.base) await this.prepare();
    // Fresh clone per decision keeps the context window small and decisions independent.
    const session = await this.base!.clone({ signal: ctx.signal });
    try {
      const history = ctx.tools.getHandHistory(2);
      const extra = history.length ? `Recent hands:\n${history.join('\n')}` : undefined;
      const msg = buildTurnMessage(ctx.view, extra) + '\n\nRespond with the JSON object only.';
      let raw: string;
      try {
        raw = await session.prompt(msg, { responseConstraint: ACTION_SCHEMA, signal: ctx.signal });
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        raw = await session.prompt(msg, { signal: ctx.signal });
      }
      const parsed = parseDecisionText(raw);
      if (!parsed) throw new Error(`Could not parse model output: ${raw.slice(0, 200)}`);
      return { action: parsed.action, reasoning: parsed.reasoning, toolCalls: [], raw, model: 'built-in LanguageModel' };
    } finally {
      session.destroy();
    }
  }

  dispose() {
    this.base?.destroy();
    this.base = null;
  }
}
