import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings } from '../types';

const TODAY = '2026-11-12';
const LONG = 'Ask Dana to send the venue contract so I can sign it Friday';

const plannedBackend: Backend = {
  mode: 'local',
  load: async () => ({
    settings: { ...emptySettings(), apiKey: 'test-key' }, cards: [],
    day: { ...emptyDay(TODAY), plan: { summary: '', steps: [], challenges: [], generatedAt: 0 } },
  }),
  saveSettings: async () => {},
  saveCards: async () => {},
  saveDay: async () => {},
  loadArchived: async () => [],
  loadCards: async () => [],
};

const app = () => useApp.getState();

/** The chat model's reply, with nothing changed. */
const chatReply = () => vi.spyOn(Anthropic.Messages.prototype, 'stream').mockReturnValue({
  on: () => {},
  finalMessage: async () => ({ content: [{ type: 'text', text: 'Added.' }], stop_reason: 'end_turn' }),
} as never);

describe('adding a card from the plan list', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
    await app().init(plannedBackend, null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shortens a long line first, then asks Claude to place it by the short title', async () => {
    // given Claude ready to summarize and to place the card
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockResolvedValue({
      content: [{ type: 'tool_use', id: 't1', name: 'tidy_card', input: { title: 'Ask Dana for the venue contract', context: 'It needs signing Friday.' } }],
      stop_reason: 'tool_use',
    } as never);
    const stream = chatReply();

    // when he adds a long line
    await app().addCardToPlan(LONG);

    // then the card is short, and the chat was given the short title
    expect(boardCards(app())[0]).toMatchObject({ title: 'Ask Dana for the venue contract', context: 'It needs signing Friday.' });
    expect(stream).toHaveBeenCalledTimes(1);
    expect(app().day.chat[0].text).toBe('Added a card: Ask Dana for the venue contract');
  });

  it('still places the card, as typed, when shortening fails', async () => {
    // given shortening errors
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockRejectedValue(new Error('Network down'));
    const stream = chatReply();

    // when he adds a long line
    await app().addCardToPlan(LONG);

    // then the card keeps his words and still goes to the chat
    expect(boardCards(app())[0].title).toBe(LONG);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('does not ask Claude to place a card he finished while it was being shortened', async () => {
    // given shortening that has not answered yet
    let fail!: (e: Error) => void;
    vi.spyOn(Anthropic.Messages.prototype, 'create').mockReturnValue(new Promise((_, r) => (fail = r)) as never);
    const stream = chatReply();
    const going = app().addCardToPlan(LONG);

    // when he finishes the card, then shortening ends
    app().finishStep(boardCards(app())[0].id, 'done');
    fail(new Error('Network down'));
    await going;

    // then the chat is left alone
    expect(stream).not.toHaveBeenCalled();
  });
});
