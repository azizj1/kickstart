import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canShorten } from '../ai/small';
import { boardCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card } from '../types';

const TODAY = '2026-11-12';
const LONG = 'so now i just need to measure and see if it all fits and then put it up';

const boardCard = (over: Partial<Card> = {}): Card => ({
  id: 'a', title: LONG, kind: 'task', status: 'active', boardDay: TODAY, createdAt: 0,
  x: 0.8, y: 0.9, target: 'none', generation: 0, ...over,
});

const backend = (cards: Card[], apiKey = 'test-key'): Backend => ({
  mode: 'local',
  load: async () => ({ settings: { ...emptySettings(), apiKey }, cards, day: emptyDay(TODAY) }),
  saveSettings: async () => {},
  saveCards: async () => {},
  saveDay: async () => {},
  loadArchived: async () => [],
  loadCards: async () => [],
});

const answer = (title: string) => ({
  content: [{ type: 'tool_use', id: 't1', name: 'tidy_card', input: { title, context: '' } }],
  stop_reason: 'tool_use',
}) as never;

const app = () => useApp.getState();
const theCard = () => boardCards(app())[0];

describe('Shorten title', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives the card a clear title, keeps his words in history, and is no longer offered', async () => {
    // given a long card that was once about the window
    await app().init(backend([boardCard({ revisions: [{ title: 'Seal the family room window', at: 1, reason: 'edit' }] })]), null);
    const create = vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(answer('Measure the family room window and put up the window seal kit'));
    expect(canShorten(theCard())).toBe(true);

    // when he clicks Shorten title
    await app().shortenTitle('a');

    // then the title is Claude's, written with the earlier title in view
    expect(theCard().title).toBe('Measure the family room window and put up the window seal kit');
    expect(theCard().revisions?.at(-1)).toMatchObject({ title: LONG, reason: 'tidy' });
    expect(JSON.stringify(create.mock.calls[0][0])).toContain('Seal the family room window');

    // then it is not offered again, though the new title is long too
    expect(canShorten(theCard())).toBe(false);
  });

  it('says why it failed, and clears that when the next try works', async () => {
    // given a call that fails once
    await app().init(backend([boardCard()]), null);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValueOnce(new Error('Model overloaded')).mockResolvedValue(answer('Measure the window'));

    // when he clicks Shorten title
    await app().shortenTitle('a');

    // then his words stay and the reason is kept
    expect(theCard().title).toBe(LONG);
    expect(app().tidyErrors).toEqual({ a: 'Model overloaded' });

    // when he clicks again
    await app().shortenTitle('a');

    // then the title is short and the reason is gone
    expect(theCard().title).toBe('Measure the window');
    expect(app().tidyErrors).toEqual({});
  });

  it("shows the sentence inside Claude's error, not the raw JSON", async () => {
    // given the account is out of credit
    await app().init(backend([boardCard()]), null);
    const body = { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' } };
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(Anthropic.APIError.generate(400, body, undefined, new Headers()));

    // when he clicks Shorten title
    await app().shortenTitle('a');

    // then the reason reads as plain words
    expect(app().tidyErrors.a).toBe('Your credit balance is too low.');
  });

  it('says so when there is no API key', async () => {
    // given no key
    await app().init(backend([boardCard()], ''), null);

    // when he clicks Shorten title
    await app().shortenTitle('a');

    // then the reason points to Settings
    expect(app().tidyErrors.a).toContain('Settings');
  });

  it('says it took too long after 12 seconds', async () => {
    // given Claude never answers until the request is aborted
    await app().init(backend([boardCard()]), null);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((_b: unknown, opts?: { signal?: AbortSignal }) =>
      new Promise((_, reject) => opts?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as never);

    // when he clicks Shorten title and 12 seconds pass
    const going = app().shortenTitle('a');
    await vi.advanceTimersByTimeAsync(12_000);
    await going;

    // then the reason names the wait
    expect(app().tidyErrors.a).toBe('Claude took longer than 12 seconds.');
  });

  it('stops the ready count while Claude works, then starts it over', async () => {
    // given the card is on the stage and counting down
    await app().init(backend([boardCard()]), null);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(answer('Measure the window'));
    app().stepShown('a');
    expect(app().timer?.mode).toBe('ready');

    // when he clicks Shorten title
    const going = app().shortenTitle('a');

    // then nothing counts until Claude is done
    expect(app().timer).toBeNull();
    await going;
    app().stepShown('a');
    expect(app().timer?.mode).toBe('ready');
  });

  it('leaves the count off when he had already held it off', async () => {
    // given a card whose count he stopped
    await app().init(backend([boardCard()]), null);
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue(answer('Measure the window'));
    app().stepShown('a');
    app().timerStop();

    // when he shortens the title and the stage settles
    await app().shortenTitle('a');
    app().stepShown('a');

    // then no count starts
    expect(app().timer).toBeNull();
  });
});
