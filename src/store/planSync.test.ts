import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, lineageCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc, type Plan } from '../types';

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

const card = (over: Partial<Card>): Card => ({
  id: 'c', title: 't', kind: 'task', status: 'active', boardDay: TODAY, createdAt: 0,
  x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

const planFor = (cardIds: string[]): Plan => ({
  summary: '', challenges: [], generatedAt: 0,
  steps: cardIds.map((cardId) => ({ cardId, group: 'momentum', actionType: 'timer', actionText: 'x', why: 'y' })),
});

const start = async (cards: Card[], plan: Plan | null) => {
  const { backend, saved } = memoryBackend(cards, { ...emptyDay(TODAY), ritualStep: 'tray', plan });
  await useApp.getState().init(backend, null);
  return saved;
};

const stepIds = () => useApp.getState().day.plan!.steps.map((s) => s.cardId);

describe('keeping the plan in step with the board', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 13, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives a tray card rewritten smaller after the plan exists a step at the end', async () => {
    // given today's plan for card a, and yesterday's card b left in the tray
    await start([
      card({ id: 'a', title: 'Reply to the vendor' }),
      card({ id: 'b', title: 'Write the whole report', status: 'expiring', boardDay: '2026-11-12', expiringSince: TODAY }),
    ], planFor(['a']));

    // when he keeps b by rewriting it smaller
    useApp.getState().trayKeep('b', 'Write the report intro');

    // then the smaller card is on the plan after a
    const smaller = boardCards(useApp.getState()).find((c) => c.title === 'Write the report intro')!;
    expect(stepIds()).toEqual(['a', smaller.id]);
  });

  it('gives a card typed into the dump after the plan exists a step at the end', async () => {
    // given today's plan for card a
    await start([card({ id: 'a', title: 'Reply to the vendor' })], planFor(['a']));

    // when he writes down another task
    useApp.getState().addCards(['Book the dentist']);

    // then it is on the plan after a
    const added = boardCards(useApp.getState()).find((c) => c.title === 'Book the dentist')!;
    expect(stepIds()).toEqual(['a', added.id]);
  });

  it('adds no step before the plan exists', async () => {
    // given a morning with no plan yet
    await start([], null);

    // when he writes down a task
    useApp.getState().addCards(['Book the dentist']);

    // then there is still no plan
    expect(useApp.getState().day.plan).toBeNull();
  });

  it('takes a removed card off the plan and out of the live cards, keeping it for history', async () => {
    // given today's plan for cards a and b
    const saved = await start([card({ id: 'a' }), card({ id: 'b', title: 'Call the bank' })], planFor(['a', 'b']));

    // when he removes b
    useApp.getState().removeCard('b');

    // then b is archived, gone from the live cards and the plan, and still in the lineage
    expect(saved.get('b')).toMatchObject({ status: 'archived', endedAs: 'Removed' });
    expect(useApp.getState().cards.map((c) => c.id)).toEqual(['a']);
    expect(stepIds()).toEqual(['a']);
    expect(lineageCards(useApp.getState()).filter((c) => c.id === 'b')).toHaveLength(1);
  });

  it('moves a handoff copied from the stage to the end of the plan', async () => {
    // given today's plan for cards a, b, and c
    await start([card({ id: 'a' }), card({ id: 'b' }), card({ id: 'c' })], planFor(['a', 'b', 'c']));

    // when he copies the draft for a
    useApp.getState().copiedStep('a');

    // then a is last and still open
    expect(stepIds()).toEqual(['b', 'c', 'a']);
    expect(useApp.getState().cards.find((x) => x.id === 'a')?.status).toBe('active');
  });
});
