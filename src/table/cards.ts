import type { StandardCard } from 'mental-poker-toolkit';
import { evaluateCards, handRank, rankDescription } from 'phe';

/** Compact card notation used by the UI and the agents: rank + suit, e.g. "As", "Td", "7c". */
export type Card = string;

const SUIT_LETTER: Record<StandardCard['suit'], string> = { Spade: 's', Heart: 'h', Diamond: 'd', Club: 'c' };

export function toCard(c: StandardCard): Card {
  return c.rank + SUIT_LETTER[c.suit];
}

export const SUIT_SYMBOL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

const HAND_NAMES: Record<string, string> = {
  STRAIGHT_FLUSH: 'Straight Flush',
  FOUR_OF_A_KIND: 'Four of a Kind',
  FULL_HOUSE: 'Full House',
  FLUSH: 'Flush',
  STRAIGHT: 'Straight',
  THREE_OF_A_KIND: 'Three of a Kind',
  TWO_PAIR: 'Two Pair',
  ONE_PAIR: 'One Pair',
  HIGH_CARD: 'High Card',
};

/** Human-readable name for a phe hand value (0 = straight flush … 8 = high card). */
export function handValueName(handValue: number): string {
  const d = rankDescription[handValue] as string | undefined;
  return (d && (HAND_NAMES[d] ?? d)) || 'Unknown';
}

/** Best hand name for 2 hole cards + 3..5 board cards. */
export function describeHand(cards: Card[]): string {
  if (cards.length < 5) return '';
  return handValueName(handRank(evaluateCards(cards)));
}

/** The 5 cards (out of up to 7) that make the best hand. */
export function bestFive(cards: Card[]): Card[] {
  if (cards.length <= 5) return cards.slice();
  const target = evaluateCards(cards);
  const pick = (start: number, chosen: Card[]): Card[] | null => {
    if (chosen.length === 5) return evaluateCards(chosen) === target ? chosen : null;
    for (let i = start; i < cards.length; i++) {
      const r = pick(i + 1, [...chosen, cards[i]]);
      if (r) return r;
    }
    return null;
  };
  return pick(0, []) ?? cards.slice(0, 5);
}
