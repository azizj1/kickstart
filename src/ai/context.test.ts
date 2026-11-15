import { describe, expect, it } from 'vitest';
import { describeCard } from './context';
import { emptySettings, type Card } from '../types';

const card = (over: Partial<Card>): Card => ({
  id: 'a', title: 'Call the bank', kind: 'task', status: 'active', boardDay: '2026-11-13', createdAt: 0,
  x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

describe('describeCard', () => {
  it('tells Claude how many times a card was moved to a later day', () => {
    // given a card moved twice
    const moved = card({ moves: 2 });

    // when it is described for Claude
    const line = describeCard(moved, emptySettings());

    // then the line carries the move count
    expect(line).toContain('moved to a later day 2 times');
  });

  it('leaves the move count out for a card never moved', () => {
    // given a card that was never moved
    const fresh = card({});

    // when it is described for Claude
    const line = describeCard(fresh, emptySettings());

    // then the line says nothing about moves
    expect(line).not.toContain('moved');
  });
});
