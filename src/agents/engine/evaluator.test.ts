import { describe, expect, it } from 'vitest';
import { evaluate, HandCategory } from './evaluator';
import { createRng, fullDeck, shuffle } from './cards';

const ev = (s: string) => evaluate(s.split(' '));

describe('evaluator', () => {
  it('detects categories', () => {
    expect(ev('As Ks Qs Js Ts 2c 3d').category).toBe(HandCategory.StraightFlush);
    expect(ev('As Ks Qs Js Ts 2c 3d').name).toBe('Royal Flush');
    expect(ev('9h 9d 9s 9c 2h 3d 4c').category).toBe(HandCategory.Quads);
    expect(ev('9h 9d 9s 2c 2h 3d 4c').category).toBe(HandCategory.FullHouse);
    expect(ev('2h 7h 9h Jh Kh 3d 4c').category).toBe(HandCategory.Flush);
    expect(ev('5h 6d 7s 8c 9h Kd 2c').category).toBe(HandCategory.Straight);
    expect(ev('5h 5d 5s 8c 9h Kd 2c').category).toBe(HandCategory.Trips);
    expect(ev('5h 5d 8s 8c 9h Kd 2c').category).toBe(HandCategory.TwoPair);
    expect(ev('5h 5d 7s 8c 9h Kd 2c').category).toBe(HandCategory.OnePair);
    expect(ev('5h 3d 7s 8c 9h Kd 2c').category).toBe(HandCategory.HighCard);
  });

  it('handles the wheel and steel wheel', () => {
    const wheel = ev('Ah 2d 3s 4c 5h Kd Kc');
    expect(wheel.category).toBe(HandCategory.Straight);
    expect(wheel.ranks[0]).toBe(5);
    const six = ev('2d 3s 4c 5h 6h Kd Kc');
    expect(six.score).toBeGreaterThan(wheel.score);
    const steel = ev('Ah 2h 3h 4h 5h Kd Kc');
    expect(steel.category).toBe(HandCategory.StraightFlush);
    expect(steel.ranks[0]).toBe(5);
  });

  it('uses kickers', () => {
    expect(ev('Ah Ad Ks 7c 4h 3d 2c').score).toBeGreaterThan(ev('Ah Ad Qs 7c 4h 3d 2c').score);
    expect(ev('Ah Ad Ks Kc 4h 3d 2c').score).toBeLessThan(ev('Ah Ad Ks Kc 5h 3d 2c').score);
    // Board plays: same score
    expect(ev('2c 3d Ah Kh Qh Jh 9s').score).toBe(ev('4c 5d Ah Kh Qh Jh 9s').score);
  });

  it('picks best full house among two trips', () => {
    const h = ev('9h 9d 9s 8c 8h 8d 2c');
    expect(h.category).toBe(HandCategory.FullHouse);
    expect(h.ranks).toEqual([9, 8]);
  });

  it('flush beats straight when both present', () => {
    expect(ev('5h 6h 7s 8h 9d Kh 2h').category).toBe(HandCategory.Flush);
  });

  it('always returns 5 cards', () => {
    const rng = createRng(42);
    for (let i = 0; i < 2000; i++) {
      const cards = shuffle(fullDeck(), rng).slice(0, 7);
      const h = evaluate(cards);
      expect(h.cards).toHaveLength(5);
      expect(new Set(h.cards).size).toBe(5);
      for (const c of h.cards) expect(cards).toContain(c);
    }
  });
});
