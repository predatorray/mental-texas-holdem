import { type Card, fullDeck } from './cards';
import { evaluate } from './evaluator';

/**
 * Monte Carlo equity of `hole` vs `opponents` random hands given a partial board.
 * Returns win probability with ties counted fractionally.
 */
export function estimateEquity(hole: Card[], board: Card[], opponents: number, iterations: number, rng: () => number): number {
  const known = new Set([...hole, ...board]);
  const stub = fullDeck().filter((c) => !known.has(c));
  let score = 0;
  const need = 5 - board.length;
  for (let it = 0; it < iterations; it++) {
    // Partial Fisher–Yates: only draw what we need.
    const draws = need + opponents * 2;
    const d = stub.slice();
    for (let i = 0; i < draws; i++) {
      const j = i + Math.floor(rng() * (d.length - i));
      [d[i], d[j]] = [d[j], d[i]];
    }
    const fullBoard = board.concat(d.slice(0, need));
    const mine = evaluate([...hole, ...fullBoard]).score;
    let best = 0;
    let ties = 0;
    let lost = false;
    for (let o = 0; o < opponents; o++) {
      const s = evaluate([d[need + o * 2], d[need + o * 2 + 1], ...fullBoard]).score;
      if (s > mine) { lost = true; break; }
      if (s === mine) ties++;
      best = Math.max(best, s);
    }
    if (!lost) score += ties > 0 ? 1 / (ties + 1) : 1;
  }
  return score / iterations;
}

/** Chen formula preflop score (roughly -1..20). */
export function chenScore(hole: Card[]): number {
  const v = (c: Card) => '23456789TJQKA'.indexOf(c[0]) + 2;
  const [a, b] = hole.map(v).sort((x, y) => y - x);
  const base: Record<number, number> = { 14: 10, 13: 8, 12: 7, 11: 6 };
  let s = base[a] ?? a / 2;
  if (a === b) s = Math.max(5, s * 2);
  if (hole[0][1] === hole[1][1]) s += 2;
  const gap = a - b - 1;
  if (a !== b) {
    if (gap === 1) s -= 1;
    else if (gap === 2) s -= 2;
    else if (gap === 3) s -= 4;
    else if (gap >= 4) s -= 5;
    if (gap <= 1 && a < 12) s += 1;
  }
  return Math.ceil(s);
}
