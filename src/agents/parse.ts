import type { ActionRequest, ActionType } from '../table/legal';

export interface ParsedDecision {
  action: ActionRequest;
  reasoning?: string;
}

const ACTIONS: ActionType[] = ['fold', 'check', 'call', 'bet', 'raise', 'allin'];

function normalizeType(s: unknown): ActionType | null {
  if (typeof s !== 'string') return null;
  const t = s.toLowerCase().replace(/[\s_-]/g, '');
  if (t === 'allin' || t === 'shove' || t === 'push' || t === 'jam') return 'allin';
  if (t === 'raiseto' || t === 'reraise' || t === '3bet' || t === '4bet') return 'raise';
  return (ACTIONS as string[]).includes(t) ? (t as ActionType) : null;
}

/** Interpret an object like {action, amount, reasoning}. */
export function fromObject(obj: unknown): ParsedDecision | null {
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const type = normalizeType(o.action ?? o.type ?? o.decision ?? o.move);
  if (!type) return null;
  const rawAmt = o.amount ?? o.raise_to ?? o.raiseTo ?? o.size ?? o.to;
  const amount = rawAmt === undefined || rawAmt === null || rawAmt === '' ? undefined : Number(String(rawAmt).replace(/[,_\s]/g, ''));
  const action: ActionRequest = { type };
  if ((type === 'bet' || type === 'raise') && amount !== undefined && Number.isFinite(amount)) action.amount = Math.floor(amount);
  const reasoning = typeof o.reasoning === 'string' ? o.reasoning : typeof o.reason === 'string' ? o.reason : undefined;
  return { action, reasoning };
}

/** Extract a decision from free-form model text (JSON preferred, then keywords). */
export function parseDecisionText(text: string): ParsedDecision | null {
  if (!text) return null;
  // 1) JSON objects (possibly in code fences). Try the last one first.
  const candidates = [...text.matchAll(/\{[\s\S]*?\}/g)].map((m) => m[0]);
  const greedy = text.match(/\{[\s\S]*\}/);
  if (greedy) candidates.push(greedy[0]);
  for (const c of candidates.reverse()) {
    try {
      const parsed = fromObject(JSON.parse(c));
      if (parsed) return parsed;
    } catch {
      /* ignore */
    }
  }
  // 2) Keyword fallback: use the LAST action word mentioned.
  const lower = text.toLowerCase();
  const re = /\b(all[\s-]?in|shove|fold|check|call|bet|raise)(?:\s+(?:to\s+)?\$?([\d,]+))?/g;
  let last: RegExpExecArray | null = null;
  for (let m = re.exec(lower); m; m = re.exec(lower)) last = m;
  if (!last) return null;
  const type = normalizeType(last[1]);
  if (!type) return null;
  const action: ActionRequest = { type };
  if ((type === 'bet' || type === 'raise') && last[2]) action.amount = Number(last[2].replace(/,/g, ''));
  return { action, reasoning: text.trim().slice(0, 300) };
}
