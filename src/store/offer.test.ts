import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, currentStep, morningSets, offerHeld, trayCards, upcomingCards, useApp } from './app';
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
const options = (id = 'a') => card(id)?.next?.options;
const add = (i: number, id = 'a') => app().addOption(id, options(id)![i].id);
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
    expect(offerHeld(app())?.id).toBe('a');
    expect(options()).toBeUndefined();
    await flush();
    app().stepShown('b');

    expect(create).toHaveBeenCalledTimes(1);
    expect(card('a')!.status).toBe('done');
    expect(options()!.map((o) => o.title)).toEqual(['Send the draft', 'Fill in the numbers']);
    expect(app().timer).toBeNull();
  });

  it('adds a step for now right after the finished one, with its lineage and first step', async () => {
    await open();
    answers([SEND]);
    await finishAndWait();
    await add(0);

    const next = titled('Send the draft')!;
    expect(next).toMatchObject({ status: 'active', parentId: 'a', x: 0.8, y: 0.9, generation: 1 });
    expect(planIds()).toEqual(['a', next.id, 'b']);
    expect(app()).toMatchObject({ offering: null, peekId: next.id });
    expect(app().day.plan!.steps[1].actionText).toBe('Open the doc');
  });

  it('adds a step on the day he changed it to, without adding it when the day is picked', async () => {
    await open();
    answers([SEND, NUMBERS]);
    await finishAndWait();
    const [send, numbers] = options()!;

    app().setOptionDay('a', numbers.id, '2027-01-01');
    expect(titled('Fill in the numbers')).toBeUndefined();
    expect(options()!.map((o) => o.when)).toEqual([send.when, '2027-01-01']);
    await app().addOption('a', numbers.id);

    const next = titled('Fill in the numbers')!;
    expect(next).toMatchObject({ status: 'sleeping', wakeDay: '2027-01-01' });
    expect(next.moves).toBeUndefined();
    expect(currentStep(app())?.cardId).toBe('b');
  });

  it('puts a step moved to today at the end of the plan', async () => {
    await open();
    answers([NUMBERS]);
    await finishAndWait();
    const { id } = options()![0];
    app().setOptionDay('a', id, TODAY);
    await app().addOption('a', id);
    expect(planIds()).toEqual(['a', 'b', titled('Fill in the numbers')!.id]);
  });

  it('skips the screen when Claude has nothing to suggest', async () => {
    await open();
    answers([]);
    await finishAndWait();
    expect(offerHeld(app())).toBeUndefined();
  });

  it('skips the screen after 12 seconds without an answer', async () => {
    await open();
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((_b: unknown, o?: { signal?: AbortSignal }) =>
      new Promise((_, reject) => o?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as never);
    app().finishStep('a', 'done');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(app()).toMatchObject({ offering: null, asking: [], error: null });
  });

  it('ignores an answer that comes after Nothing more', async () => {
    await open();
    answers([SEND]);
    app().finishStep('a', 'done');
    app().dismissNext(['a']);
    await flush();
    expect(offerHeld(app())).toBeUndefined();
    expect(options()).toBeUndefined();
  });

  it('never asks for a dropped card', async () => {
    await open();
    const create = answers([SEND]);
    app().finishStep('a', 'dropped');
    expect(create).not.toHaveBeenCalled();
    expect(offerHeld(app())).toBeUndefined();
  });

  it.each([['Claude fails', 'test-key'], ['there is no API key', '']])('offers a check in after a message when %s', async (_name, key) => {
    await open({ title: 'Own the launch checklist', target: 'person', personId: 'p1' }, key);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));
    await finishAndWait();
    expect(options()).toMatchObject([{ title: 'Check in with Priya about: Own the launch checklist', when: '2026-12-31', kind: 'followup' }]);
  });

  it('brings a check in back in the tray as a follow up, and Follow up today works on it', async () => {
    const backend = await open({ title: 'Own the launch checklist', target: 'person', personId: 'p1' }, '');
    await finishAndWait();
    await add(0);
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
    await add(0);
    app().upcomingReplied(upcomingCards(app())[0].id);
    expect(upcomingCards(app())).toEqual([]);
    expect(app().ancestors.at(-1)).toMatchObject({ endedAs: 'They replied' });
  });

  it('undoes an added step and brings the suggestions back', async () => {
    await open();
    answers([SEND, NUMBERS]);
    await finishAndWait();
    await add(0);
    app().undoAdded();

    expect(titled('Send the draft')).toBeUndefined();
    expect(planIds()).toEqual(['a', 'b']);
    expect(card('a')).toMatchObject({ status: 'done' });
    expect(card('a')!.endedAs).toBeUndefined();
    expect(offerHeld(app())?.id).toBe('a');
    expect(options()).toHaveLength(2);
    expect(app().added).toBeNull();
  });

  it('dismisses the others once one is added', async () => {
    await open();
    answers([SEND, NUMBERS]);
    await finishAndWait();
    await add(0);
    expect(options()).toBeUndefined();
  });

  it('saves an answer that comes after he put the set off, and Next step shows it without asking again', async () => {
    await open();
    const create = answers([SEND]);
    app().finishStep('a', 'done');
    app().putOffNext();
    expect(offerHeld(app())).toBeUndefined();
    await flush();
    app().askNext('a');

    expect(offerHeld(app())?.next?.options).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('answers the set too when he types his own', async () => {
    await open();
    answers([SEND]);
    await finishAndWait();
    app().startContinue('a');
    expect(options()).toHaveLength(1);
    await app().continueCard('a', 'Call Dana');
    expect(options()).toBeUndefined();
    expect(titled('Call Dana')).toMatchObject({ parentId: 'a' });
  });

  it('drops the set and a pending answer when he reopens the card', async () => {
    await open();
    answers([SEND]);
    app().finishStep('a', 'done');
    app().reopenCard('a');
    await flush();
    expect(card('a')).toMatchObject({ status: 'active' });
    expect(options()).toBeUndefined();
  });

  it('tidies a long rewording on Add and leaves an unchanged title alone', async () => {
    await open();
    const create = answers([{ ...SEND, title: 'Send the finished draft of the proposal over to Dana today' }]);
    await finishAndWait();
    await add(0);
    const tools = () => create.mock.calls.map((c) => (c[0] as { tools: { name: string }[] }).tools[0].name);
    expect(tools()).not.toContain('tidy_card');

    app().undoAdded();
    app().rewordOption('a', options()![0].id, 'Send Dana the draft (she needs it before the board call on Thursday)');
    await add(0);
    expect(tools()).toContain('tidy_card');
  });
});

describe('suggested next steps in the tray step', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const openOn = async (backend: Backend, month: number, day: number, year = 2026) => {
    vi.setSystemTime(new Date(year, month - 1, day, 9, 0));
    await app().init(backend, null);
  };

  it('shows an unanswered set on the next open after skipped days, and never again', async () => {
    const backend = await open();
    answers([SEND, NUMBERS, { ...NUMBERS, title: 'Check back', when: '2027-01-08' }]);
    await finishAndWait();

    await openOn(backend, 1, 2, 2027);
    expect(app().day.ritualStep).toBe('tray');
    expect(morningSets(app()).map((c) => c.id)).toEqual(['a']);

    await openOn(backend, 1, 3, 2027);
    expect(morningSets(app())).toEqual([]);
    expect(card('a')).toBeUndefined();
  });

  it.each([
    [0, 'now', { status: 'active', boardDay: '2027-01-02' }],
    [1, 'a day that has passed', { status: 'active', boardDay: '2027-01-02' }],
    [2, 'a later day', { status: 'sleeping', wakeDay: '2027-01-08' }],
  ])('adds option %i, suggested for %s, on the right day', async (i, _name, expected) => {
    const backend = await open();
    answers([SEND, NUMBERS, { ...NUMBERS, title: 'Check back', when: '2027-01-08' }]);
    await finishAndWait();
    await openOn(backend, 1, 2, 2027);

    await add(i);
    expect(app().cards.find((c) => c.parentId === 'a')).toMatchObject({ ...expected, x: 0.8, y: 0.9, target: 'none' });
    expect(options()).toBeUndefined();
    expect(app().added).toBeNull();
  });

  it('writes no ready action before the plan is built', async () => {
    const backend = await open();
    const create = answers([SEND]);
    await finishAndWait();
    await openOn(backend, 12, 30);
    await add(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(boardCards(app()).map((c) => c.title)).toEqual(['Send the draft']);
  });

  it('suggests next steps for leftovers marked done, two at a time, without holding the stage', async () => {
    const backend = await open();
    const create = answers([SEND]);
    await openOn(backend, 12, 30);
    app().trayFinish('a', 'done');
    app().trayFinish('b', 'done');
    expect(app().asking).toEqual(['a', 'b']);
    await flush();

    expect(create).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(create.mock.calls[0][0])).toContain('[a] \\"Draft the proposal\\"');
    expect(options('a')).toHaveLength(1);
    expect(options('b')).toHaveLength(1);
    expect(offerHeld(app())).toBeUndefined();
    expect(morningSets(app())).toEqual([]);
    expect(app().day.ritualStartedAt).toBeDefined();
  });

  it('shows a set ignored in the tray once more on the next open', async () => {
    const backend = await open();
    answers([SEND]);
    await openOn(backend, 12, 30);
    app().trayFinish('a', 'done');
    await flush();
    await openOn(backend, 12, 31);
    expect(morningSets(app()).map((c) => c.id)).toEqual(['a']);
  });

  it('asks nothing for a dropped leftover', async () => {
    const backend = await open();
    const create = answers([SEND]);
    await openOn(backend, 12, 30);
    app().trayFinish('a', 'dropped');
    expect(create).not.toHaveBeenCalled();
  });

  it('dismisses every set at once', async () => {
    const backend = await open();
    answers([SEND]);
    await finishAndWait();
    app().putOffNext();
    app().finishStep('b', 'done');
    await flush();
    await openOn(backend, 12, 30);
    const ids = morningSets(app()).map((c) => c.id);
    expect(ids).toHaveLength(2);
    app().dismissNext(ids);
    expect(morningSets(app())).toEqual([]);
  });

  it('puts his own next step from the tray on the board and marks the leftover continued', async () => {
    const backend = await open({}, '');
    await openOn(backend, 12, 30);
    app().trayFinish('a', 'done');
    await app().continueCard('a', 'Call Dana', undefined, 'later');
    expect(boardCards(app())).toMatchObject([{ title: 'Call Dana', parentId: 'a', generation: 1, x: 0.8, y: 0.9 }]);
    expect(card('a')).toMatchObject({ status: 'done', endedAs: 'Done, continued with a next step' });
  });
});
