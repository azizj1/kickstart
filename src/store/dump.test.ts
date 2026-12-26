import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, buildCtx, useApp } from './app';
import type { Backend } from './storage';
import { describeContext } from '../ai/context';
import { cardHistory } from '../lib/history';
import { emptyDay, emptySettings } from '../types';

/** The Claude SDK is the system boundary: each test decides what `messages.create` answers. */
const create = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const { default: Actual } = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  class Fake extends Actual {
    constructor(opts: ConstructorParameters<typeof Actual>[0]) {
      super(opts);
      (this as unknown as { messages: unknown }).messages = { create };
    }
  }
  return { default: Fake };
});

const tidyAnswer = (title: string, context: string) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: 't1', name: 'tidy_card', input: { title, context } }],
});

/** A backend that starts with an empty board on the dump step. */
const emptyBackend = (apiKey = 'sk-test'): Backend => ({
  mode: 'local',
  load: async () => ({ settings: { ...emptySettings(), apiKey }, cards: [], day: emptyDay('2026-11-12') }),
  saveSettings: async () => {},
  saveCards: async () => {},
  saveDay: async () => {},
  loadArchived: async () => [],
  loadCards: async () => [],
});

const LONG =
  'Think about the awkward conversation I need to have with Jordan Lee (swim coach) about paying $90/mo for 2 of my kids [when it should be $120/mo/kid]';

const app = () => useApp.getState();
const onlyCard = () => boardCards(app())[0];
const settled = () => vi.waitFor(() => expect(app().tidying).toEqual([]));

describe('dumping tasks', () => {
  beforeEach(() => {
    create.mockReset();
  });

  it('turns a long line into a short title with self contained context for Claude', async () => {
    // given an empty board and Claude ready to summarize
    await app().init(emptyBackend(), null);
    create.mockResolvedValue(tidyAnswer('Decide what to tell Jordan about my swim rate', 'Jordan Lee is the coach at the swim club. The standard rate is $120 per kid per month.'));

    // when the user dumps a long line with bracketed background
    app().addCards([LONG]);

    // then the card shows as being summarized, using the small model
    expect(app().tidying).toEqual([onlyCard().id]);
    expect(create.mock.calls[0][0].model).toBe('claude-haiku-5-5');

    // then once Claude answers, the title is short, the context is complete, and Claude sees both
    await settled();
    expect(onlyCard()).toMatchObject({
      title: 'Decide what to tell Jordan about my swim rate',
      context: 'Jordan Lee is the coach at the swim club. The standard rate is $120 per kid per month.',
    });
    expect(describeContext(buildCtx(app()))).toContain(
      '"Decide what to tell Jordan about my swim rate" | aversion unplaced | importance unplaced | delegation not answered | context from the user: Jordan Lee is the coach at the swim club.',
    );
  });

  it('keeps the line as typed in the card history', async () => {
    // given an empty board and Claude ready to summarize
    await app().init(emptyBackend(), null);
    create.mockResolvedValue(tidyAnswer('Decide what to tell Jordan', 'Jordan Lee is the coach at the swim club.'));

    // when a long line is dumped and summarized
    app().addCards([LONG]);
    await settled();

    // then the original text is recoverable from history
    expect(cardHistory(onlyCard(), [], [])).toMatchObject([{ title: LONG, what: 'Summarized by Claude' }]);
  });

  it('leaves a short plain line exactly as typed without calling Claude', async () => {
    // given an empty board with an API key
    await app().init(emptyBackend(), null);

    // when the user dumps a short task
    app().addCards(['Reply to the reorg thread']);

    // then the card keeps its title, has no context, and Claude was not asked
    expect(onlyCard()).toMatchObject({ title: 'Reply to the reorg thread' });
    expect(onlyCard().context).toBeUndefined();
    expect(app().tidying).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('summarizes a short line that carries background in parentheses', async () => {
    // given an empty board and Claude ready to summarize
    await app().init(emptyBackend(), null);
    create.mockResolvedValue(tidyAnswer('Check if everyone filed their GRAD', 'GRAD is our calibration process.'));

    // when the user dumps a short line with a parenthetical
    app().addCards(['Check if everyone filed their GRAD (GRAD is our calibration process)']);
    await settled();

    // then the parenthetical became context
    expect(onlyCard()).toMatchObject({ title: 'Check if everyone filed their GRAD', context: 'GRAD is our calibration process.' });
  });

  it('keeps the text as typed when Claude fails', async () => {
    // given an empty board and a Claude call that errors
    await app().init(emptyBackend(), null);
    create.mockRejectedValue(new Error('network down'));

    // when a long line is dumped
    app().addCards([LONG]);
    await settled();

    // then the card holds the full line and no context, and the reason is there to show
    expect(onlyCard().title).toBe(LONG);
    expect(onlyCard().context).toBeUndefined();
    expect(app().tidyErrors).toEqual({ [onlyCard().id]: 'network down' });
  });

  it('keeps the text as typed when there is no API key', async () => {
    // given an empty board and no API key
    await app().init(emptyBackend(''), null);

    // when a long line is dumped
    app().addCards([LONG]);

    // then nothing is summarized and the card holds the full line
    expect(app().tidying).toEqual([]);
    expect(onlyCard().title).toBe(LONG);
    expect(create).not.toHaveBeenCalled();
  });

  it('summarizes a plain line from 10 words, and leaves 9 words alone', async () => {
    // given an empty board and Claude ready to summarize
    await app().init(emptyBackend(), null);
    create.mockResolvedValue(tidyAnswer('Ask Dana for the venue contract', 'It is due Friday.'));

    // when a 9 word line is dumped
    app().addCards(['Ask Dana to send the venue contract by Friday']);

    // then Claude was not asked
    expect(create).not.toHaveBeenCalled();

    // when a 10 word line is dumped
    app().addCards(['Ask Dana to send the venue contract by Friday morning']);
    await settled();

    // then it was summarized
    expect(create).toHaveBeenCalledTimes(1);
    expect(boardCards(app()).map((c) => c.title)).toContain('Ask Dana for the venue contract');
  });

  it('summarizes a long title typed over a card, and keeps both earlier versions', async () => {
    // given a short card on the board
    await app().init(emptyBackend(), null);
    app().addCards(['Talk to Jordan']);
    create.mockResolvedValue(tidyAnswer('Decide what to tell Jordan', 'Jordan Lee is the coach at the swim club.'));

    // when the user types a long title over it
    app().patchCard(onlyCard().id, { title: LONG });
    await settled();

    // then the title is short again and nothing he typed is lost
    expect(onlyCard()).toMatchObject({ title: 'Decide what to tell Jordan', context: 'Jordan Lee is the coach at the swim club.' });
    expect(cardHistory(onlyCard(), [], []).map((v) => v.title).sort()).toEqual([LONG, 'Talk to Jordan'].sort());
  });

  it('does not summarize when an edit leaves the title alone', async () => {
    // given a long card Claude could not summarize
    await app().init(emptyBackend(), null);
    create.mockRejectedValue(new Error('network down'));
    app().addCards([LONG]);
    await settled();

    // when the user moves it on the matrix
    app().patchCard(onlyCard().id, { x: 0.2, y: 0.8 });

    // then Claude is not asked again
    expect(create).toHaveBeenCalledTimes(1);
    expect(app().tidying).toEqual([]);
  });

  it('never overwrites a title the user changed while Claude was working', async () => {
    // given a long line being summarized
    await app().init(emptyBackend(), null);
    let answer!: (v: unknown) => void;
    create.mockReturnValue(new Promise((r) => (answer = r)));
    app().addCards([LONG]);

    // when the user retitles the card before Claude answers
    app().patchCard(onlyCard().id, { title: 'Talk to Jordan' });
    answer(tidyAnswer('Decide what to tell Jordan', 'Jordan Lee is the coach at the swim club.'));
    await settled();

    // then the user's title stands
    expect(onlyCard().title).toBe('Talk to Jordan');
    expect(onlyCard().context).toBeUndefined();
  });
});
