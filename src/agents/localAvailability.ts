/* Minimal typings for the browser Prompt API (Chrome built-in AI). */
export interface LMSession {
  prompt(input: string, opts?: { responseConstraint?: unknown; signal?: AbortSignal }): Promise<string>;
  clone(opts?: { signal?: AbortSignal }): Promise<LMSession>;
  destroy(): void;
}
export interface LMStatic {
  availability(opts?: unknown): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(opts?: {
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    temperature?: number;
    topK?: number;
    expectedInputs?: Array<{ type: string; languages?: string[] }>;
    expectedOutputs?: Array<{ type: string; languages?: string[] }>;
    monitor?: (m: EventTarget) => void;
    signal?: AbortSignal;
  }): Promise<LMSession>;
  params?(): Promise<{ defaultTemperature: number; defaultTopK: number; maxTopK: number }>;
}

declare global {
  interface Window {
    LanguageModel?: LMStatic;
  }
}

export const LANG_OPTS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export type LocalAvailability = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available';

export async function localModelAvailability(): Promise<LocalAvailability> {
  const LM = typeof window !== 'undefined' ? window.LanguageModel : undefined;
  if (!LM) return 'unsupported';
  try {
    return await LM.availability(LANG_OPTS);
  } catch {
    try {
      return await LM.availability();
    } catch {
      return 'unavailable';
    }
  }
}

