import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card } from '../types';

const memoryBackend = (cards: Card[]) => {
  const backend: Backend = {
    mode: 'local',
    load: async () => ({ settings: { ...emptySettings(), apiKey: 'test-key' }, cards, day: { ...emptyDay('2026-11-12'), ritualStep: 'tray' } }),
    saveSettings: async () => {},
    saveCards: async () => {},
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  return backend;
};

const trayCard = (over: Partial<Card>): Card => ({
  id: 'old', title: 't', kind: 'task', status: 'expiring', boardDay: '2026-11-11', createdAt: 0,
  x: 0.8, y: 0.9, target: 'none', generation: 0, expiringSince: '2026-11-12', ...over,
});

const answer = (title: string, context: string) => ({
  content: [{ type: 'tool_use', id: 't1', name: 'tidy_card', input: { title, context } }],
  stop_reason: 'tool_use',
}) as never;

const app = () => useApp.getState();

describe('turning a tray card into a long new task', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shortens the new task and adds its background to the context it inherits', async () => {
    // given a card in the tray and Claude ready to summarize
    await app().init(memoryBackend([trayCard({ title: 'Write the Q4 review', context: 'Dana presents it Thursday.', status: 'expiring', expiringSince: new Date().toLocaleDateString('en-CA') })]), null);
    const create = vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(answer('Send Dana the slides', 'She wants them as a PDF.'));

    // when he turns it into a long new task
    app().trayConvert('old', 'Send Dana the slides for the review as a PDF today');
    await vi.waitFor(() => expect(app().tidying).toEqual([]));

    // then today's card reads the short title
    expect(boardCards(app())[0]).toMatchObject({ title: 'Send Dana the slides', context: 'Dana presents it Thursday.\nShe wants them as a PDF.' });

    // then Claude was shown the old title, as history and not as a task to shrink
    const sent = JSON.stringify(create.mock.calls[0][0]);
    expect(sent).toContain('Write the Q4 review');
    expect(sent).not.toContain('smaller rewrite');
  });
});

describe('keeping a tray card, but smaller', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
    const old = trayCard({ title: 'Write the Q4 review for Dana', context: 'Dana presents it Thursday.' });
    await app().init(memoryBackend([old]), null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives the smaller rewrite a title that reads on its own, written from the old title', async () => {
    // given Claude names the subject the smaller line leaves out
    const create = vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(answer('Draft the intro of the Q4 review', 'Start with the revenue numbers.'));

    // when he keeps it smaller with a line that leans on the old title
    app().trayKeep('old', 'just the intro, start with revenue');
    await vi.runAllTimersAsync();

    // then the new card reads the self contained title, keeps the old context, and gains the new
    const [next] = boardCards(app());
    expect(next).toMatchObject({ title: 'Draft the intro of the Q4 review', parentId: 'old', generation: 1 });
    expect(next.context).toBe('Dana presents it Thursday.\nStart with the revenue numbers.');
    expect(next.revisions?.[0]).toMatchObject({ title: 'just the intro, start with revenue', reason: 'tidy' });
    expect(JSON.stringify(create.mock.calls[0][0])).toContain('Write the Q4 review for Dana');
    expect(app().tidying).toEqual([]);
  });

  it('shows the rewrite as busy while Claude writes its title', () => {
    // given Claude has not answered yet
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockReturnValue(new Promise(() => {}) as never);

    // when he keeps it smaller
    app().trayKeep('old', 'just the intro');

    // then the new card is marked as tidying
    const [next] = boardCards(app());
    expect(app().tidying).toEqual([next.id]);
  });

  it('keeps his line as typed when Claude fails', async () => {
    // given Claude cannot be reached
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));

    // when he keeps it smaller
    app().trayKeep('old', 'just the intro');
    await vi.runAllTimersAsync();

    // then the card keeps his words and is no longer busy
    expect(boardCards(app())[0].title).toBe('just the intro');
    expect(app().tidying).toEqual([]);
    expect(app().error).toBeNull();
  });
});
