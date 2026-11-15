import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc } from '../types';

const memoryBackend = (cards: Card[], day: DayDoc): Backend => ({
  mode: 'local',
  load: async () => ({ settings: emptySettings(), cards, day }),
  saveSettings: async () => {},
  saveCards: async () => {},
  saveDay: async () => {},
  loadArchived: async () => [],
  loadCards: async () => [],
});

const boardCard = (over: Partial<Card>): Card => ({
  id: 'a', title: 't', kind: 'task', status: 'active', boardDay: '2026-11-12', createdAt: 0,
  x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

const plannedDay = (cardIds: string[]): DayDoc => ({
  ...emptyDay('2026-11-12'),
  plan: {
    summary: '', challenges: [], generatedAt: 0,
    steps: cardIds.map((cardId) => ({ cardId, group: 'momentum', actionType: 'timer', actionText: 'Open the doc', why: '' })),
  },
});

describe('the ready count before the 5 minute timer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts a 10 second count when an open step is shown, without marking the card started', async () => {
    // given a plan with one open step
    await useApp.getState().init(memoryBackend([boardCard({ id: 'a' })], plannedDay(['a'])), null);

    // when the step is shown
    useApp.getState().stepShown('a');

    // then a 10 second ready count runs for that card and the card is not started yet
    expect(useApp.getState().timer).toMatchObject({ cardId: 'a', mode: 'ready', seconds: 10 });
    expect(useApp.getState().cards.find((c) => c.id === 'a')?.startedAt).toBeUndefined();
  });

  it('moves the count to the newly shown step when he goes to another step during it', async () => {
    // given a ready count running for step a
    await useApp.getState().init(memoryBackend([boardCard({ id: 'a' }), boardCard({ id: 'b' })], plannedDay(['a', 'b'])), null);
    useApp.getState().stepShown('a');

    // when step b is shown
    useApp.getState().stepShown('b');

    // then the count runs for b instead
    expect(useApp.getState().timer).toMatchObject({ cardId: 'b', mode: 'ready' });
  });

  it('keeps a running 5 minutes when he goes to another step', async () => {
    // given the 5 minutes running for step a
    await useApp.getState().init(memoryBackend([boardCard({ id: 'a' }), boardCard({ id: 'b' })], plannedDay(['a', 'b'])), null);
    useApp.getState().startTimer('a');

    // when step b is shown
    useApp.getState().stepShown('b');

    // then the 5 minutes keep running for a
    expect(useApp.getState().timer).toMatchObject({ cardId: 'a', mode: 'down', seconds: 300 });
  });

  it('cancels a pending count when a finished step is shown', async () => {
    // given a ready count running for open step a, and a finished step b
    await useApp.getState().init(memoryBackend([boardCard({ id: 'a' }), boardCard({ id: 'b', status: 'done' })], plannedDay(['a', 'b'])), null);
    useApp.getState().stepShown('a');

    // when the finished step b is shown
    useApp.getState().stepShown('b');

    // then no timer runs
    expect(useApp.getState().timer).toBeNull();
  });

  it('clears the count when the step is put off until later', async () => {
    // given a ready count running for step a
    await useApp.getState().init(memoryBackend([boardCard({ id: 'a' })], plannedDay(['a'])), null);
    useApp.getState().stepShown('a');

    // when he moves it to tomorrow
    useApp.getState().moveToDay('a', '2026-11-13');

    // then no timer runs
    expect(useApp.getState().timer).toBeNull();
  });
});
