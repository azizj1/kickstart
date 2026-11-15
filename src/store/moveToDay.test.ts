import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, currentStep, upcomingCards, useApp } from './app';
import type { Backend } from './storage';
import { canKeepAsIs, rollover } from '../lib/rollover';
import { emptyDay, emptySettings, type Card, type DayDoc } from '../types';

const TODAY = '2026-11-13';

/** A backend that serves the given cards and day, and records what the store saves. */
const memoryBackend = (cards: Card[], day: DayDoc) => {
  const saved = new Map<string, Card>();
  const backend: Backend = {
    mode: 'local',
    load: async () => ({ settings: emptySettings(), cards, day }),
    saveSettings: async () => {},
    saveCards: async (changed) => changed.forEach((c) => saved.set(c.id, c)),
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  return { backend, saved };
};

const active = (over: Partial<Card>): Card => ({
  id: 'a', title: 'Call the bank', kind: 'task', status: 'active', boardDay: TODAY, createdAt: 0,
  x: 0.7, y: 0.8, target: 'none', generation: 0, ...over,
});

const start = async (cards: Card[], stepIds: string[]) => {
  const day: DayDoc = {
    ...emptyDay(TODAY),
    plan: {
      summary: '', challenges: [], generatedAt: 0,
      steps: stepIds.map((cardId) => ({ cardId, group: 'momentum', actionType: 'timer', actionText: 'Open the doc', why: '' })),
    },
  };
  const { backend, saved } = memoryBackend(cards, day);
  await useApp.getState().init(backend, null);
  return saved;
};

describe('moving a step to a different day', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 13, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts the card to sleep until that day and takes it off today', async () => {
    // given a plan with steps a then b
    await start([active({ id: 'a' }), active({ id: 'b' })], ['a', 'b']);

    // when he moves a to Monday the 16th
    useApp.getState().moveToDay('a', '2026-11-16');

    // then a sleeps until the 16th on the upcoming page, and b is the current step
    expect(upcomingCards(useApp.getState())).toMatchObject([{ id: 'a', status: 'sleeping', wakeDay: '2026-11-16', moves: 1 }]);
    expect(boardCards(useApp.getState()).map((c) => c.id)).toEqual(['b']);
    expect(useApp.getState().day.plan!.steps.map((s) => s.cardId)).toEqual(['b']);
    expect(currentStep(useApp.getState())?.cardId).toBe('b');
  });

  it('counts each move, including moves on the upcoming page', async () => {
    // given a card already moved once before
    const saved = await start([active({ id: 'a', moves: 1 })], ['a']);

    // when he moves it to tomorrow, then moves it again on the upcoming page
    useApp.getState().moveToDay('a', '2026-11-14');
    useApp.getState().upcomingMove('a', '2026-11-18');

    // then it has been moved 3 times and sleeps until the 18th
    expect(saved.get('a')).toMatchObject({ status: 'sleeping', wakeDay: '2026-11-18', moves: 3 });
  });

  it('ignores a move to today', async () => {
    // given a plan with one step
    const saved = await start([active({ id: 'a' })], ['a']);

    // when the picked day is today
    useApp.getState().moveToDay('a', TODAY);

    // then the card and the plan are unchanged
    expect(saved.has('a')).toBe(false);
    expect(useApp.getState().day.plan!.steps.map((s) => s.cardId)).toEqual(['a']);
  });

  it('wakes into the tray on that day, where it can be kept as is', async () => {
    // given a card written two days ago and moved to tomorrow
    const saved = await start([active({ id: 'a', createdAt: new Date(2026, 10, 11, 9, 0).getTime() })], ['a']);
    useApp.getState().moveToDay('a', '2026-11-14');

    // when the app opens on the 14th
    const [woken] = rollover([saved.get('a')!], '2026-11-14');

    // then it is in the tray and can go back on the board unchanged
    expect(woken).toMatchObject({ id: 'a', status: 'expiring', expiringSince: '2026-11-14' });
    expect(canKeepAsIs(woken, new Date(2026, 10, 14, 9, 0).getTime())).toBe(true);
  });
});
