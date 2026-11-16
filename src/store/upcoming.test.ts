import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, upcomingCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc, type Plan } from '../types';

const TODAY = '2026-11-13';

/** A backend that serves the given cards and day, and records what the store saves. */
const memoryBackend = (cards: Card[], day: DayDoc) => {
  const saved = new Map<string, Card>();
  const backend: Backend = {
    mode: 'local',
    load: async () => ({ settings: { ...emptySettings(), roster: [{ id: 'p1', name: 'Sam', role: 'designer', channel: 'chat' }] }, cards, day }),
    saveSettings: async () => {},
    saveCards: async (changed) => changed.forEach((c) => saved.set(c.id, c)),
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  return { backend, saved };
};

const sleeping = (over: Partial<Card>): Card => ({
  id: 's1', title: 'Draft the Q3 outline', kind: 'task', status: 'sleeping', boardDay: '2026-11-12', createdAt: 0,
  x: 0.7, y: 0.8, target: 'none', generation: 1, wakeDay: '2026-11-20', parentId: 'p0', ...over,
});

const plan = (): Plan => ({
  summary: '', challenges: [], generatedAt: 0,
  steps: [{ cardId: 'a1', group: 'momentum', actionType: 'timer', actionText: 'x', why: 'y' }],
});

const start = async (cards: Card[], withPlan = false) => {
  const { backend, saved } = memoryBackend(cards, { ...emptyDay(TODAY), ritualStep: 'delegate', plan: withPlan ? plan() : null });
  await useApp.getState().init(backend, null);
  return saved;
};

describe('the upcoming page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 13, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists sleeping cards soonest first and leaves them off the board', async () => {
    // given two cards saved for later days, the later one written first
    await start([
      sleeping({ id: 'late', wakeDay: '2026-11-25' }),
      sleeping({ id: 'soon', wakeDay: '2026-11-17', kind: 'followup', target: 'person', personId: 'p1' }),
    ]);

    // when the page reads its cards
    const list = upcomingCards(useApp.getState());

    // then the sooner one is first and today's board is empty
    expect(list.map((c) => c.id)).toEqual(['soon', 'late']);
    expect(boardCards(useApp.getState())).toEqual([]);
  });

  it('moves a card to another later day', async () => {
    // given a next step saved for the 20th
    const saved = await start([sleeping({})]);

    // when he moves it to the 24th
    useApp.getState().upcomingMove('s1', '2026-11-24');

    // then it still sleeps, now until the 24th
    expect(saved.get('s1')).toMatchObject({ status: 'sleeping', wakeDay: '2026-11-24' });
  });

  it('ignores a move to today or earlier', async () => {
    // given a next step saved for the 20th
    const saved = await start([sleeping({})]);

    // when the date is set to today
    useApp.getState().upcomingMove('s1', TODAY);

    // then nothing changes
    expect(saved.has('s1')).toBe(false);
    expect(upcomingCards(useApp.getState())[0].wakeDay).toBe('2026-11-20');
  });

  it('brings a next step to today as is, with a plan step', async () => {
    // given a next step saved for the 20th and a plan already built today for card a1
    const a1: Card = { ...sleeping({}), id: 'a1', title: 'Reply to the vendor', status: 'active', boardDay: TODAY, wakeDay: undefined };
    await start([a1, sleeping({})], true);

    // when he brings it to today
    useApp.getState().upcomingBringToday('s1');

    // then it is active on today's board with its position and lineage, and last in the plan
    const c = boardCards(useApp.getState()).find((x) => x.id === 's1')!;
    expect(c).toMatchObject({ id: 's1', status: 'active', boardDay: TODAY, x: 0.7, y: 0.8, generation: 1, parentId: 'p0' });
    expect(c.wakeDay).toBeUndefined();
    expect(useApp.getState().day.plan!.steps.map((s) => s.cardId)).toEqual(['a1', 's1']);
    expect(upcomingCards(useApp.getState())).toEqual([]);
  });

  it('brings a follow up to today as a check in card', async () => {
    // given a follow up with Sam saved for the 20th, before today's plan
    await start([sleeping({ kind: 'followup', title: 'Send Sam the brief', note: 'Send Sam the brief', target: 'person', personId: 'p1' })]);

    // when he brings it to today
    useApp.getState().upcomingBringToday('s1');

    // then today's board holds a follow up that descends from it
    const [c] = boardCards(useApp.getState());
    expect(c).toMatchObject({ kind: 'followup', title: 'Check in with Sam about: Send Sam the brief', parentId: 's1', target: 'person', personId: 'p1' });
    expect(upcomingCards(useApp.getState())).toEqual([]);
  });

  it('drops a card into the archive', async () => {
    // given a next step saved for the 20th
    const saved = await start([sleeping({})]);

    // when he drops it
    useApp.getState().upcomingDrop('s1');

    // then it is archived and gone from the page
    expect(saved.get('s1')).toMatchObject({ status: 'archived', endedAs: 'Dropped before its day' });
    expect(upcomingCards(useApp.getState())).toEqual([]);
  });
});
