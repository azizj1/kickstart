import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, currentStep, trayCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc, type Settings } from '../types';

/** A backend that serves the given cards and day, and keeps what the store saves so a later open can load it. */
const memoryBackend = (cards: Card[], day: DayDoc, settings: Settings = emptySettings()) => {
  const saved = new Map(cards.map((c) => [c.id, c]));
  const backend: Backend = {
    mode: 'local',
    load: async (today) => ({ settings, cards: [...saved.values()], day: today === day.day ? day : emptyDay(today) }),
    saveSettings: async () => {},
    saveCards: async (changed) => changed.forEach((c) => saved.set(c.id, c)),
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  return { backend, saved };
};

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

const app = () => useApp.getState();
const planIds = () => app().day.plan!.steps.map((s) => s.cardId);
const cardTitled = (title: string) => app().cards.find((c) => c.title === title)!;

describe('typing his own next step', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('with a plan of three open steps and the first one on the stage', () => {
    beforeEach(async () => {
      const a = boardCard({ id: 'a', title: 'Outline the Q4 review', x: 0.8, y: 0.9, context: 'for Dana', generation: 2 });
      const { backend } = memoryBackend([a, boardCard({ id: 'b', createdAt: 1 }), boardCard({ id: 'c', createdAt: 2 })], plannedDay(['a', 'b', 'c']));
      await app().init(backend, null);
    });

    it('marks the card done and holds the stage for the next step', () => {
      // given the first step is open

      // when he presses done and then types his own
      app().finishStep('a', 'done');
      app().startContinue('a');

      // then the card is done and the form is up for it
      expect(app().cards.find((c) => c.id === 'a')).toMatchObject({ status: 'done', completedAt: new Date(2026, 10, 12, 9, 0).getTime() });
      expect(app().continuing).toBe('a');
      expect(app().day.firstStartAt).toBe(new Date(2026, 10, 12, 9, 0).getTime());
    });

    it('puts a linked card right after the finished one and shows it on the stage', async () => {
      // given he opened the next step form on the first card
      app().startContinue('a');

      // when he types the next step and goes
      await app().continueCard('a', '  Fill in the wins section  ');

      // then the new card follows the finished one in the plan, is shown, and descends from it
      const next = cardTitled('Fill in the wins section');
      expect(planIds()).toEqual(['a', next.id, 'b', 'c']);
      expect(app().peekId).toBe(next.id);
      expect(app().continuing).toBeNull();
      expect(next).toMatchObject({ status: 'active', boardDay: '2026-11-12', parentId: 'a' });
      expect(app().cards.find((c) => c.id === 'a')).toMatchObject({ status: 'done', endedAs: 'Done, continued with a next step' });
    });

    it('makes the new card his own timer step with the old matrix position, context, and rewrite count', async () => {
      // given he opened the next step form on a placed card with context that was rewritten twice, with no API key set
      app().startContinue('a');

      // when he adds the next step
      await app().continueCard('a', 'Fill in the wins section');

      // then the new card carries those over and its step is a 5 minute timer on the title
      const next = cardTitled('Fill in the wins section');
      expect(next).toMatchObject({ x: 0.8, y: 0.9, context: 'for Dana', generation: 2, target: 'none' });
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)).toMatchObject({
        group: 'momentum', actionType: 'timer', actionText: 'Fill in the wins section', why: 'Next step after "Outline the Q4 review".',
      });
    });

    it('leaves the card done and adds nothing when there is no next step', () => {
      // given he pressed done and opened the form
      app().finishStep('a', 'done');
      app().startContinue('a');

      // when he says there is nothing more
      app().cancelContinue();

      // then the form is gone, the plan is unchanged, and the next open step is current
      expect(app().continuing).toBeNull();
      expect(planIds()).toEqual(['a', 'b', 'c']);
      expect(currentStep(app())?.cardId).toBe('b');
    });

    it('does nothing when the next step is blank', async () => {
      // given he opened the next step form
      app().startContinue('a');

      // when he goes with only spaces typed
      await app().continueCard('a', '   ');

      // then no card is added and the form stays up
      expect(planIds()).toEqual(['a', 'b', 'c']);
      expect(app().continuing).toBe('a');
    });

    it('stops a running timer and holds off the next count while the form is up', () => {
      // given the 5 minutes are running on the first card
      app().startTimer('a');

      // when he opens the next step form and the stage reports the step behind the form
      app().startContinue('a');
      app().stepShown('b');

      // then no timer runs
      expect(app().timer).toBeNull();
    });

    it('puts a next step for later today at the end of the plan and moves on', async () => {
      // given he opened the next step form
      app().startContinue('a');

      // when he adds the next step for later today
      await app().continueCard('a', 'Fill in the wins section', undefined, 'later');

      // then it is the last step and the step that was queued is current
      expect(planIds()).toEqual(['a', 'b', 'c', cardTitled('Fill in the wins section').id]);
      expect(app().peekId).toBeNull();
      expect(currentStep(app())?.cardId).toBe('b');
    });

    it('keeps a next step for a later day off today and sleeping until then', async () => {
      // given he opened the next step form
      app().startContinue('a');

      // when he saves the next step for the 14th
      await app().continueCard('a', 'Fill in the wins section', undefined, '2026-11-14');

      // then the card sleeps until the 14th, outside today's board and plan
      expect(cardTitled('Fill in the wins section')).toMatchObject({ status: 'sleeping', wakeDay: '2026-11-14', parentId: 'a' });
      expect(boardCards(app()).map((c) => c.title)).not.toContain('Fill in the wins section');
      expect(planIds()).toEqual(['a', 'b', 'c']);
      expect(currentStep(app())?.cardId).toBe('b');
    });
  });

  it('brings a saved next step back in the tray on its day, ready to add unchanged', async () => {
    // given a next step saved on the 12th for the 14th
    const { backend } = memoryBackend([boardCard({ id: 'a', x: 0.8, y: 0.9 })], plannedDay(['a']));
    await app().init(backend, null);
    app().startContinue('a');
    await app().continueCard('a', 'Fill in the wins section', undefined, '2026-11-14');
    const id = cardTitled('Fill in the wins section').id;

    // when the app opens on the 14th and he adds it to today
    vi.setSystemTime(new Date(2026, 10, 14, 9, 0));
    await app().init(backend, null);
    const inTray = trayCards(app()).map((c) => c.id);
    app().trayKeepAsIs(id);

    // then it was in the tray and is now on the 14th's board with its position and lineage
    expect(inTray).toEqual([id]);
    expect(boardCards(app())).toEqual([
      expect.objectContaining({ id, status: 'active', boardDay: '2026-11-14', x: 0.8, y: 0.9, parentId: 'a', title: 'Fill in the wins section' }),
    ]);
  });

  it('continues a delegated card opened from the plan list', async () => {
    // given a card handed to the Work AI earlier today
    const delegated = boardCard({ id: 'a', title: 'Ask the Work AI for the numbers', target: 'workAi' });
    const { backend } = memoryBackend([delegated, boardCard({ id: 'b', createdAt: 1 })], plannedDay(['a', 'b']));
    await app().init(backend, null);

    // when he opens the next step form on it and adds the next step
    app().startContinue('a');
    await app().continueCard('a', 'Check the numbers against the sheet');

    // then the handoff is done with its details intact and the next step is his own, right after it
    const next = cardTitled('Check the numbers against the sheet');
    expect(app().cards.find((c) => c.id === 'a')).toMatchObject({ status: 'done', target: 'workAi' });
    expect(next).toMatchObject({ target: 'none', parentId: 'a' });
    expect(planIds()).toEqual(['a', next.id, 'b']);
  });

  describe('tidying a long next step', () => {
    const LONG = 'Email Dana the Q4 numbers (she needs them before the board call on Thursday) [use the revised forecast]';
    const tidied = {
      content: [{ type: 'tool_use', id: 't1', name: 'tidy_card', input: { title: 'Email Dana the Q4 numbers', context: 'Dana needs them before the board call on Thursday. Use the revised forecast.' } }],
      stop_reason: 'tool_use',
    } as never;

    beforeEach(async () => {
      const { backend } = memoryBackend([boardCard({ id: 'a', title: 'Outline the Q4 review' })], plannedDay(['a']), { ...emptySettings(), apiKey: 'test-key' });
      await app().init(backend, null);
      app().startContinue('a');
    });

    it('shows the new step as busy and holds off its count while Claude shortens it', async () => {
      // given Claude has not answered yet
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockReturnValue(new Promise(() => {}) as never);

      // when he types a long next step and the stage shows it
      void app().continueCard('a', LONG);
      const next = cardTitled(LONG);
      app().stepShown(next.id);

      // then the card is marked as tidying and no ready count starts
      expect(app().tidying).toEqual([next.id]);
      expect(app().timer).toBeNull();
    });

    it('gives the new card a short title, its context, and a matching step', async () => {
      // given Claude answers with a short title and context
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(tidied);

      // when he types a long next step
      await app().continueCard('a', LONG);

      // then the card and its step read the short title, and the background is in the context
      const next = cardTitled('Email Dana the Q4 numbers');
      expect(next.context).toBe('Dana needs them before the board call on Thursday. Use the revised forecast.');
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)!.actionText).toBe('Email Dana the Q4 numbers');
      expect(app().tidying).toEqual([]);
    });

    it('shows Claude the finished step, so words like "it" can be named', async () => {
      // given Claude answers
      const create = vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(tidied);

      // when he types a long next step
      await app().continueCard('a', LONG);

      // then the request carries the title of the step before it
      expect(JSON.stringify(create.mock.calls[0][0])).toContain('Outline the Q4 review');
    });

    it('keeps the line as typed when Claude fails', async () => {
      // given Claude cannot be reached
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));

      // when he types a long next step
      await app().continueCard('a', LONG);

      // then the card keeps his words and is no longer busy
      expect(cardTitled(LONG).context).toBeUndefined();
      expect(app().tidying).toEqual([]);
      expect(app().error).toBeNull();
    });

    it('gives up after 12 seconds and keeps the line as typed', async () => {
      // given Claude never answers until the request is aborted
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((_body: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise((_, reject) => opts?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as never);
      const going = app().continueCard('a', LONG);

      // when 12 seconds pass for the tidying and 12 more for the first step
      await vi.advanceTimersByTimeAsync(24_000);
      await going;

      // then the card keeps his words and its step is no longer busy
      expect(cardTitled(LONG).title).toBe(LONG);
      expect(app().tidying).toEqual([]);
      expect(app().drafting).toBeNull();
    });
  });

  describe('writing the first step of his own next step', () => {
    const firstStep = {
      content: [{ type: 'tool_use', id: 't1', name: 'ready_action', input: { text: 'Open the review doc and list three wins' } }],
      stop_reason: 'tool_use',
    } as never;

    beforeEach(async () => {
      const { backend } = memoryBackend([boardCard({ id: 'a', title: 'Outline the Q4 review' })], plannedDay(['a']), { ...emptySettings(), apiKey: 'test-key' });
      await app().init(backend, null);
      app().startContinue('a');
    });

    it('shows the new step as busy and holds off its count while Claude writes', async () => {
      // given Claude has not answered yet
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockReturnValue(new Promise(() => {}) as never);

      // when he adds the next step and the stage shows it
      void app().continueCard('a', 'Fill in the wins section');
      await vi.advanceTimersByTimeAsync(0);
      const next = cardTitled('Fill in the wins section');
      app().stepShown(next.id);

      // then the card is being drafted and no ready count starts
      expect(app().drafting).toBe(next.id);
      expect(app().timer).toBeNull();
    });

    it('gives the timer step the first 5 minutes Claude wrote', async () => {
      // given Claude answers with a first step
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(firstStep);

      // when he adds the next step as his own
      await app().continueCard('a', 'Fill in the wins section');

      // then the step stays his timer step and carries the first step
      const next = cardTitled('Fill in the wins section');
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)).toMatchObject({
        group: 'momentum', actionType: 'timer', actionText: 'Open the review doc and list three wins',
      });
      expect(app().drafting).toBeNull();
    });

    it('gives up after 12 seconds and keeps the title as the step', async () => {
      // given Claude never answers until the request is aborted
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((_body: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise((_, reject) => opts?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as never);
      const going = app().continueCard('a', 'Fill in the wins section');

      // when 12 seconds pass
      await vi.advanceTimersByTimeAsync(12_000);
      await going;

      // then the step is the title and no longer busy
      const next = cardTitled('Fill in the wins section');
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)!.actionText).toBe('Fill in the wins section');
      expect(app().drafting).toBeNull();
      expect(app().error).toBeNull();
    });

    it('keeps the title as the step without an error when Claude fails', async () => {
      // given Claude cannot be reached
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));

      // when he adds the next step as his own
      await app().continueCard('a', 'Fill in the wins section');

      // then the step is the title and no error is shown
      const next = cardTitled('Fill in the wins section');
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)!.actionText).toBe('Fill in the wins section');
      expect(app().error).toBeNull();
      expect(app().drafting).toBeNull();
    });
  });

  describe('handing the next step off', () => {
    const settings: Settings = {
      ...emptySettings(), apiKey: 'test-key',
      roster: [{ id: 'p1', name: 'Priya', role: 'Analyst', channel: 'chat' }],
    };

    beforeEach(async () => {
      const { backend } = memoryBackend([boardCard({ id: 'a' })], plannedDay(['a']), settings);
      await app().init(backend, null);
      app().startContinue('a');
    });

    it('turns the step into a handoff with the draft Claude wrote', async () => {
      // given Claude answers with a drafted message
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue({
        content: [{ type: 'tool_use', id: 't1', name: 'ready_action', input: { text: 'Hi Priya, can you pull the Q4 numbers?' } }],
        stop_reason: 'tool_use',
      } as never);

      // when he hands the next step to Priya
      await app().continueCard('a', 'Get the Q4 numbers', { target: 'person', personId: 'p1' });

      // then the card goes to Priya and its step is her message
      const next = cardTitled('Get the Q4 numbers');
      expect(next).toMatchObject({ target: 'person', personId: 'p1', confidence: 'medium' });
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)).toMatchObject({
        group: 'handoff', actionType: 'message', actionText: 'Hi Priya, can you pull the Q4 numbers?', recipient: 'Priya',
      });
      expect(app().drafting).toBeNull();
    });

    it('leaves a timer step and reports the error when the draft fails', async () => {
      // given Claude cannot be reached
      vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));

      // when he hands the next step to the Work AI
      await app().continueCard('a', 'Summarize the survey', { target: 'workAi' });

      // then the card is on the plan as a timer step and the error is shown
      const next = cardTitled('Summarize the survey');
      expect(app().day.plan!.steps.find((s) => s.cardId === next.id)).toMatchObject({ actionType: 'timer', actionText: 'Summarize the survey' });
      expect(app().error).toBe('Network down');
      expect(app().drafting).toBeNull();
    });
  });
});

describe('copying a handoff draft', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
    const handoff = boardCard({ id: 'a', title: 'Ask the Work AI for the numbers', target: 'workAi' });
    const { backend } = memoryBackend([handoff, boardCard({ id: 'b', createdAt: 1 }), boardCard({ id: 'c', createdAt: 2 })], plannedDay(['a', 'b', 'c']));
    await app().init(backend, null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the card open and brings up the next step', () => {
    // given the handoff is the step on the stage
    const before = currentStep(app())?.cardId;

    // when he copies its draft
    app().copiedStep('a');

    // then the card is still open, its step is last, and the next step is on the stage
    expect(before).toBe('a');
    expect(app().cards.find((c) => c.id === 'a')).toMatchObject({ status: 'active' });
    expect(planIds()).toEqual(['b', 'c', 'a']);
    expect(currentStep(app())?.cardId).toBe('b');
  });
});
