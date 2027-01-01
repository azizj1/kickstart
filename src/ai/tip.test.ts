import { describe, expect, it } from 'vitest';
import { pickTipKind, readTip, TIP_KINDS, tipPrompt } from './tip';
import type { PlanStep } from '../types';

const step = (cardId: string, group: PlanStep['group']): PlanStep => ({ cardId, group, actionType: 'timer', actionText: '', why: '' });

describe('picking the kind of tip', () => {
  it('never repeats the last one', () => {
    for (const last of TIP_KINDS) {
      for (const r of [0, 0.3, 0.6, 0.999, 1]) expect(pickTipKind(last, () => r)).not.toBe(last);
    }
  });

  it('can pick every kind when there is no last one', () => {
    const picked = TIP_KINDS.map((_, i) => pickTipKind(undefined, () => i / TIP_KINDS.length));
    expect(picked).toEqual(TIP_KINDS);
  });
});

describe('the tip prompt', () => {
  it('describes only the chosen kind', () => {
    const p = tipPrompt('regret');
    expect(p).toContain('Worst case if you do this');
    expect(p).not.toContain('competent CEO');
  });

  it('uses his name when it is known and leaves no placeholder when it is not', () => {
    expect(tipPrompt('yearAhead', 'Sam')).toContain('What would Sam a year from now want you to do?');
    for (const kind of TIP_KINDS) {
      expect(tipPrompt(kind)).not.toContain('NAME');
      expect(tipPrompt(kind, 'Sam')).not.toContain('NAME');
    }
  });
});

describe('reading the tip Claude wrote', () => {
  const steps = [step('a', 'handoff'), step('b', 'hard_start')];

  it('keeps a tip about the hard start', () => {
    expect(readTip({ tip_card_id: 'b', tip_text: ' Hi ' }, 'getTo', steps)).toEqual({ kind: 'getTo', cardId: 'b', text: 'Hi' });
  });

  it('accepts the first step only on a day with no hard start', () => {
    expect(readTip({ tip_card_id: 'a', tip_text: 'Hi' }, 'getTo', steps)).toBeUndefined();
    expect(readTip({ tip_card_id: 'a', tip_text: 'Hi' }, 'getTo', [step('a', 'handoff')])?.cardId).toBe('a');
  });

  it('drops a missing or empty tip', () => {
    expect(readTip({}, 'getTo', steps)).toBeUndefined();
    expect(readTip({ tip_card_id: 'b', tip_text: '  ' }, 'getTo', steps)).toBeUndefined();
  });
});
