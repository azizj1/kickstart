import { describe, expect, it } from 'vitest';
import { rollover } from './rollover';
import type { Card } from '../types';

const card = (over: Partial<Card>): Card => ({
  id: 'c1', title: 't', kind: 'task', status: 'active', boardDay: '2026-11-10',
  createdAt: 0, x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

/** Apply the changes the way the store does. */
const open = (cards: Card[], day: string): Card[] => {
  const changed = new Map(rollover(cards, day).map((c) => [c.id, c]));
  return cards.map((c) => changed.get(c.id) ?? c);
};

describe('rollover', () => {
  it('leaves cards from today alone', () => {
    expect(rollover([card({ boardDay: '2026-11-11' })], '2026-11-11')).toEqual([]);
  });

  it('moves an unfinished card to the tray on the next open, then archives on the open after', () => {
    let cards = open([card({})], '2026-11-11');
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-11', expiringFrom: 'active' });
    cards = open(cards, '2026-11-11'); // reopening the same day changes nothing
    expect(cards[0].status).toBe('expiring');
    cards = open(cards, '2026-11-12');
    expect(cards[0].status).toBe('archived');
  });

  it('does not archive when a day is skipped: X, closed on X+1, opened on X+2', () => {
    let cards = open([card({ boardDay: '2026-11-10' })], '2026-11-12');
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-12' });
    cards = open(cards, '2026-11-13');
    expect(cards[0].status).toBe('archived');
  });

  it('survives a long gap after entering the tray only until the next open', () => {
    let cards = open([card({})], '2026-11-11');
    cards = open(cards, '2026-11-20');
    expect(cards[0].status).toBe('archived');
  });

  it('sends fired cards to the tray and remembers they were fired', () => {
    const cards = open([card({ status: 'fired' })], '2026-11-11');
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringFrom: 'fired' });
  });

  it('archives finished cards from earlier boards', () => {
    const cards = open([card({ status: 'done' }), card({ id: 'c2', status: 'dropped' })], '2026-11-11');
    expect(cards.map((c) => c.status)).toEqual(['archived', 'archived']);
    expect(cards.map((c) => c.endedAs)).toEqual(['Done', 'Dropped']);
  });

  it('wakes a sleeping card on its wake day, or on the first open after it', () => {
    const sleeper = card({ status: 'sleeping', kind: 'responseCheck', wakeDay: '2026-11-14' });
    expect(rollover([sleeper], '2026-11-13')).toEqual([]);
    expect(open([sleeper], '2026-11-14')[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-14' });
    expect(open([sleeper], '2026-11-17')[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-17' });
  });

  it('a woken card gets one session in the tray before archiving', () => {
    let cards = open([card({ status: 'sleeping', wakeDay: '2026-11-14' })], '2026-11-14');
    cards = open(cards, '2026-11-15');
    expect(cards[0].status).toBe('archived');
  });
});
