import { type Card, rankValue, suitOf, RANK_NAME, RANKS } from './cards';

export enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export const CATEGORY_NAME: Record<HandCategory, string> = {
  [HandCategory.HighCard]: 'High Card',
  [HandCategory.OnePair]: 'One Pair',
  [HandCategory.TwoPair]: 'Two Pair',
  [HandCategory.Trips]: 'Three of a Kind',
  [HandCategory.Straight]: 'Straight',
  [HandCategory.Flush]: 'Flush',
  [HandCategory.FullHouse]: 'Full House',
  [HandCategory.Quads]: 'Four of a Kind',
  [HandCategory.StraightFlush]: 'Straight Flush',
};

export interface HandValue {
  category: HandCategory;
  /** Tie-break ranks, most significant first (values 2..14). */
  ranks: number[];
  /** Single comparable number: larger is better. */
  score: number;
  /** The 5 cards making the hand. */
  cards: Card[];
  name: string;
}

function encode(category: HandCategory, ranks: number[]): number {
  let s = category;
  for (let i = 0; i < 5; i++) s = s * 15 + (ranks[i] ?? 0);
  return s;
}

const plural = (r: number) => {
  const n = RANK_NAME[RANKS[r - 2]];
  return n === 'Six' ? 'Sixes' : n + 's';
};
const single = (r: number) => RANK_NAME[RANKS[r - 2]];

function describe(category: HandCategory, ranks: number[]): string {
  switch (category) {
    case HandCategory.StraightFlush:
      return ranks[0] === 14 ? 'Royal Flush' : `Straight Flush, ${single(ranks[0])} high`;
    case HandCategory.Quads:
      return `Four of a Kind, ${plural(ranks[0])}`;
    case HandCategory.FullHouse:
      return `Full House, ${plural(ranks[0])} full of ${plural(ranks[1])}`;
    case HandCategory.Flush:
      return `Flush, ${single(ranks[0])} high`;
    case HandCategory.Straight:
      return `Straight, ${single(ranks[0])} high`;
    case HandCategory.Trips:
      return `Three of a Kind, ${plural(ranks[0])}`;
    case HandCategory.TwoPair:
      return `Two Pair, ${plural(ranks[0])} and ${plural(ranks[1])}`;
    case HandCategory.OnePair:
      return `Pair of ${plural(ranks[0])}`;
    default:
      return `High Card, ${single(ranks[0])}`;
  }
}

/** Returns the high card of a straight within the distinct sorted-desc ranks, or 0. */
function straightHigh(distinctDesc: number[]): number {
  const set = new Set(distinctDesc);
  if (set.has(14)) set.add(1); // wheel
  for (let high = 14; high >= 5; high--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!set.has(high - k)) { ok = false; break; }
    if (ok) return high;
  }
  return 0;
}

function pickStraightCards(cards: Card[], high: number): Card[] {
  const out: Card[] = [];
  for (let k = 0; k < 5; k++) {
    const want = high - k === 1 ? 14 : high - k;
    const c = cards.find((x) => rankValue(x) === want && !out.includes(x));
    if (c) out.push(c);
  }
  return out;
}

/** Evaluate the best 5-card hand from 5..7 cards. */
export function evaluate(cards: Card[]): HandValue {
  if (cards.length < 5 || cards.length > 7) throw new Error(`evaluate needs 5-7 cards, got ${cards.length}`);
  const sorted = cards.slice().sort((a, b) => rankValue(b) - rankValue(a));

  // Flush / straight flush
  const bySuit = new Map<string, Card[]>();
  for (const c of sorted) {
    const s = suitOf(c);
    if (!bySuit.has(s)) bySuit.set(s, []);
    bySuit.get(s)!.push(c);
  }
  let flushCards: Card[] | null = null;
  for (const group of bySuit.values()) if (group.length >= 5) flushCards = group;

  if (flushCards) {
    const sfHigh = straightHigh([...new Set(flushCards.map(rankValue))]);
    if (sfHigh) return make(HandCategory.StraightFlush, [sfHigh], pickStraightCards(flushCards, sfHigh));
  }

  // Count ranks
  const counts = new Map<number, Card[]>();
  for (const c of sorted) {
    const r = rankValue(c);
    if (!counts.has(r)) counts.set(r, []);
    counts.get(r)!.push(c);
  }
  const groups = [...counts.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);

  const kickers = (exclude: number[], n: number): Card[] =>
    sorted.filter((c) => !exclude.includes(rankValue(c))).slice(0, n);

  if (groups[0][1].length === 4) {
    const q = groups[0][0];
    const k = kickers([q], 1);
    return make(HandCategory.Quads, [q, ...k.map(rankValue)], [...groups[0][1], ...k]);
  }
  if (groups[0][1].length === 3 && groups.length > 1 && groups[1][1].length >= 2) {
    const t = groups[0][0];
    const p = groups[1][0];
    return make(HandCategory.FullHouse, [t, p], [...groups[0][1], ...groups[1][1].slice(0, 2)]);
  }
  if (flushCards) {
    const five = flushCards.slice(0, 5);
    return make(HandCategory.Flush, five.map(rankValue), five);
  }
  const stHigh = straightHigh([...counts.keys()]);
  if (stHigh) return make(HandCategory.Straight, [stHigh], pickStraightCards(sorted, stHigh));
  if (groups[0][1].length === 3) {
    const t = groups[0][0];
    const k = kickers([t], 2);
    return make(HandCategory.Trips, [t, ...k.map(rankValue)], [...groups[0][1], ...k]);
  }
  if (groups[0][1].length === 2 && groups[1]?.[1].length === 2) {
    const p1 = groups[0][0];
    const p2 = groups[1][0];
    const k = kickers([p1, p2], 1);
    return make(HandCategory.TwoPair, [p1, p2, ...k.map(rankValue)], [...groups[0][1], ...groups[1][1], ...k]);
  }
  if (groups[0][1].length === 2) {
    const p = groups[0][0];
    const k = kickers([p], 3);
    return make(HandCategory.OnePair, [p, ...k.map(rankValue)], [...groups[0][1], ...k]);
  }
  const five = sorted.slice(0, 5);
  return make(HandCategory.HighCard, five.map(rankValue), five);
}

function make(category: HandCategory, ranks: number[], cards: Card[]): HandValue {
  return { category, ranks, score: encode(category, ranks), cards, name: describe(category, ranks) };
}

export function compareHands(a: HandValue, b: HandValue): number {
  return a.score - b.score;
}
