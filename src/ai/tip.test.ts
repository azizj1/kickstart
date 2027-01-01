import { describe, expect, it } from 'vitest';
import { pickTipKind, readTips, TIP_KINDS, tipPrompt, tipStep } from './tip';
import type { PlanStep } from '../types';

const step = (cardId: string, group: PlanStep['group']): PlanStep => ({ cardId, group, actionType: 'timer', actionText: '', why: '' });

describe('picking the tip that comes first', () => {
  it('never repeats the last one', () => {
    for (const last of TIP_KINDS) {
      for (const r of [0, 0.3, 0.6, 0.999, 1]) expect(pickTipKind(last, () => r)).not.toBe(last);
    }
  });

  it('can pick every kind when there is no last one', () => {
    expect(TIP_KINDS.map((_, i) => pickTipKind(undefined, () => i / TIP_KINDS.length))).toEqual(TIP_KINDS);
  });
});

describe('the tip prompt', () => {
  it('uses his name when it is known and leaves no placeholder when it is not', () => {
    expect(tipPrompt('Sam')).toContain('What would Sam a year from now want you to do?');
    expect(tipPrompt('Sam')).not.toContain('NAME');
    expect(tipPrompt()).not.toContain('NAME');
  });
});

describe('the step the tips are about', () => {
  it('is the hard start, or the first step on a day without one', () => {
    expect(tipStep([step('a', 'handoff'), step('b', 'hard_start')])?.cardId).toBe('b');
    expect(tipStep([step('a', 'handoff'), step('b', 'momentum')])?.cardId).toBe('a');
    expect(tipStep([])).toBeUndefined();
  });
});

describe('reading the tips Claude wrote', () => {
  const raw = { getTo: ' G ', regret: 'R', ceo: 'C', yearAhead: 'Y' };

  it('starts with the picked kind and keeps the rest in order', () => {
    expect(readTips(raw, 'a', 'ceo')?.items.map((t) => t.text)).toEqual(['C', 'Y', 'G', 'R']);
  });

  it('leaves out a tip that is missing, and returns nothing when all are', () => {
    expect(readTips({ ...raw, regret: '', ceo: undefined }, 'a', 'regret')?.items.map((t) => t.kind)).toEqual(['yearAhead', 'getTo']);
    expect(readTips({ getTo: ' ' }, 'a', 'getTo')).toBeUndefined();
  });
});
