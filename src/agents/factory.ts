import { BotAgent } from './bot';
import { getPersona } from './personas';
import type { Agent, AgentConfig } from './types';

/** Providers are loaded lazily so the SDKs are only downloaded when used. */
export async function createAgent(cfg: AgentConfig, seed = Date.now() & 0xffff): Promise<Agent> {
  switch (cfg.provider) {
    case 'local':
      return new (await import('./localModel')).LocalModelAgent(cfg);
    case 'openai':
      return new (await import('./openai')).OpenAIAgent(cfg);
    case 'anthropic':
      return new (await import('./anthropic')).AnthropicAgent(cfg);
    case 'bot':
    default:
      return new BotAgent(cfg, seed);
  }
}

export function providerLabel(cfg: AgentConfig): string {
  const persona = cfg.persona ? getPersona(cfg.persona) : undefined;
  const base = baseLabel(cfg);
  return persona ? `${persona.tagline.split(' — ')[0]} · ${base}` : base;
}

function baseLabel(cfg: AgentConfig): string {
  switch (cfg.provider) {
    case 'local':
      return 'Browser LM';
    case 'openai':
      return cfg.model || 'OpenAI';
    case 'anthropic':
      return cfg.model || 'Claude';
    case 'bot':
      return `Rule bot (${cfg.botStyle ?? 'balanced'})`;
  }
}
