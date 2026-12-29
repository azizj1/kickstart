import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentStep, trayCards, upcomingCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc } from '../types';

const TODAY = '2026-12-29'; // a Tuesday

const boardCard = (over: Partial<Card>): Card => ({
  id: 'a', title: 'Draft the proposal', kind: 'task', status: 'active', boardDay: TODAY, createdAt: 0,
  x: 0.8, y: 0.9, target: 'none', generation: 1, ...over,
});

const open = async (first: Partial<Card> = {}, apiKey = 'test-key') => {
  const saved = new Map([boardCard(first), boardCard({ id: 'b', title: 'Other', createdAt: 1 })].map((c) => [c.id, c]));
  const day: DayDoc = {
    ...emptyDay(TODAY),
    plan: {
      summary: '', challenges: [], generatedAt: 0,
      steps: ['a', 'b'].map((cardId) => ({ cardId, group: 'momentum', actionType: 'timer', actionText: 'Go', why: '' })),
    },
  };
  const settings = { ...emptySettings(), apiKey, roster: [{ id: 'p1', name: 'Priya', role: 'TPM', channel: 'chat' as const }] };
  const backend: Backend = {
    mode: 'local',
    load: async (d) => ({ settings, cards: [...saved.values()], day: d === TODAY ? day : emptyDay(d) }),
    saveSettings: async () => {},
    saveCards: async (changed) => changed.forEach((c) => saved.set(c.id, c)),
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  await app().init(backend, null);
  return backend;
};

const app = () => useApp.getState();
const card = (id: string) => app().cards.find((c) => c.id === id);
const titled = (title: string) => app().cards.find((c) => c.title === title);
const planIds = () => app().day.plan!.steps.map((s) => s.cardId);
const flush = () => vi.advanceTimersByTimeAsync(0);
const answers = (steps: object[]) =>
  vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((body: { tools: { name: string }[] }) => Promise.resolve({
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 't', name: body.tools[0].name, input: body.tools[0].name === 'next_steps' ? { steps } : { text: 'Open the doc' } }],
  })) as never);
const SEND = { title: 'Send the draft', kind: 'task', when: 'now', target: 'none' };
const NUMBERS = { title: 'Fill in the numbers', kind: 'task', when: '2026-12-30', target: 'none' };
const finishAndWait = async () => {
  app().finishStep('a', 'done');
  await flush();
};

describe('suggested next steps after Done', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks once on Done, holds the stage, and starts no count behind it', async () => {
    await open();
    const create = answers([SEND, NUMBERS]);
    app().startTimer('a');
    expect(create).not.toHaveBeenCalled();

    app().finishStep('a', 'done');
    expect(app().offer).toEqual({ cardId: 'a', options: null });
    await flush();
    app().stepShown('b');

    expect(create).toHaveBeenCalledTimes(1);
    expect(card('a')!.status).toBe('done');
    expect(app().offer!.options!.map((o) => o.title)).toEqual(['Send the draft', 'Fill in the numbers']);
    expect(app().timer).toBeNull();
  });

  it('adds a step for now right after the finished one, with its lineage and first step', async () => {
    await open();
    answers([SEND]);
    await finishAndWait();
    await app().addOption(app().offer!.options![0].id);

    const next = titled('Send the draft')!;
    expect(next).toMatchObject({ status: 'active', parentId: 'a', x: 0.8, y: 0.9, generation: 1 });
    expect(planIds()).toEqual(['a', next.id, 'b']);
    expect(app()).toMatchObject({ offer: null, peekId: next.id });
    expect(app().day.plan!.steps[1].actionText).toBe('Open the doc');
  });

  it('adds a step on the day he changed it to, without adding it when the day is picked', async () => {
    await open();
    answers([SEND, NUMBERS]);
    await finishAndWait();
    const [send, numbers] = app().offer!.options!;

    app().setOptionDay(numbers.id, '2027-01-01');
    expect(titled('Fill in the numbers')).toBeUndefined();
    expect(app().offer!.options!.map((o) => o.when)).toEqual([send.when, '2027-01-01']);
    await app().addOption(numbers.id);

    const next = titled('Fill in the numbers')!;
    expect(next).toMatchObject({ status: 'sleeping', wakeDay: '2027-01-01' });
    expect(next.moves).toBeUndefined();
    expect(currentStep(app())?.cardId).toBe('b');
  });

  it('puts a step moved to today at the end of the plan', async () => {
    await open();
    answers([NUMBERS]);
    await finishAndWait();
    const { id } = app().offer!.options![0];
    app().setOptionDay(id, TODAY);
    await app().addOption(id);
    expect(planIds()).toEqual(['a', 'b', titled('Fill in the numbers')!.id]);
  });

  it('skips the screen when Claude has nothing to suggest', async () => {
    await open();
    answers([]);
    await finishAndWait();
    expect(app().offer).toBeNull();
  });

  it('skips the screen after 12 seconds without an answer', async () => {
    await open();
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((_b: unknown, o?: { signal?: AbortSignal }) =>
      new Promise((_, reject) => o?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as never);
    app().finishStep('a', 'done');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(app()).toMatchObject({ offer: null, error: null });
  });

  it('ignores an answer that comes after he moved on', async () => {
    await open();
    answers([SEND]);
    app().finishStep('a', 'done');
    app().closeOffer();
    await flush();
    expect(app().offer).toBeNull();
  });

  it('never asks for a dropped card', async () => {
    await open();
    const create = answers([SEND]);
    app().finishStep('a', 'dropped');
    expect(create).not.toHaveBeenCalled();
    expect(app().offer).toBeNull();
  });

  it.each([['Claude fails', 'test-key'], ['there is no API key', '']])('offers a check in after a message when %s', async (_name, key) => {
    await open({ title: 'Own the launch checklist', target: 'person', personId: 'p1' }, key);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));
    await finishAndWait();
    expect(app().offer!.options).toMatchObject([{ title: 'Check in with Priya about: Own the launch checklist', when: '2026-12-31', kind: 'followup' }]);
  });

  it('brings a check in back in the tray as a follow up, and Follow up today works on it', async () => {
    const backend = await open({ title: 'Own the launch checklist', target: 'person', personId: 'p1' }, '');
    await finishAndWait();
    await app().addOption(app().offer!.options![0].id);
    expect(upcomingCards(app())).toMatchObject([{ kind: 'followup', target: 'person', personId: 'p1', note: 'Own the launch checklist', wakeDay: '2026-12-31' }]);

    vi.setSystemTime(new Date(2026, 11, 31, 9, 0));
    await app().init(backend, null);
    const woken = trayCards(app()).find((c) => c.kind === 'followup')!;
    app().trayFollowUpToday(woken.id);
    expect(titled('Check in with Priya about: Own the launch checklist')).toMatchObject({ status: 'active', kind: 'followup', boardDay: '2026-12-31' });
  });

  it('closes a check in early when they replied', async () => {
    await open({ target: 'person', personId: 'p1' }, '');
    await finishAndWait();
    await app().addOption(app().offer!.options![0].id);
    app().upcomingReplied(upcomingCards(app())[0].id);
    expect(upcomingCards(app())).toEqual([]);
    expect(app().ancestors.at(-1)).toMatchObject({ endedAs: 'They replied' });
  });

  it('undoes an added step and brings the suggestions back', async () => {
    await open();
    answers([SEND, NUMBERS]);
    await finishAndWait();
    await app().addOption(app().offer!.options![0].id);
    app().undoAdded();

    expect(titled('Send the draft')).toBeUndefined();
    expect(planIds()).toEqual(['a', 'b']);
    expect(card('a')).toMatchObject({ status: 'done' });
    expect(card('a')!.endedAs).toBeUndefined();
    expect(app().offer!.options).toHaveLength(2);
    expect(app().added).toBeNull();
  });
});
