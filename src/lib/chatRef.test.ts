import { describe, expect, it } from 'vitest';
import { locate, locateSelection, makeChatRef, placePopover, truncateQuote, withReference, type NodeLike } from './chatRef';
import { chatMessages } from '../ai/chat';

/** A stand in for a DOM node: its attributes and its parent. */
const node = (attrs: Record<string, string>, parentNode: NodeLike | null = null): NodeLike => ({
  parentNode,
  getAttribute: (name) => attrs[name] ?? null,
});
const textNode = (parentNode: NodeLike): NodeLike => ({ parentNode });

describe('locate', () => {
  it('finds the card and field around a text node', () => {
    // given a text node in a title element inside a card container
    const card = node({ 'data-card-id': 'c1' });
    const title = node({ 'data-card-field': 'title' }, card);
    const text = textNode(title);

    // when locating the text node
    const spot = locate(text);

    // then it names the card and the field
    expect(spot).toEqual({ cardId: 'c1', field: 'title' });
  });

  it('finds a field element that is the node itself', () => {
    // given a textarea carrying the field attribute inside a card container
    const card = node({ 'data-card-id': 'c1' });
    const textarea = node({ 'data-card-field': 'action' }, node({}, card));

    // when locating the textarea
    const spot = locate(textarea);

    // then it names the card and the action field
    expect(spot).toEqual({ cardId: 'c1', field: 'action' });
  });

  it('returns null for card text outside any field', () => {
    // given a text node in a card container with no field element around it
    const card = node({ 'data-card-id': 'c1' });
    const text = textNode(node({}, card));

    // when locating the text node
    const spot = locate(text);

    // then there is nothing to reference
    expect(spot).toBeNull();
  });

  it('returns null outside a card', () => {
    // given a text node in the chat panel, which has no card container
    const text = textNode(node({ class: 'msg user' }, node({ class: 'chat' })));

    // when locating the text node
    const spot = locate(text);

    // then there is nothing to reference
    expect(spot).toBeNull();
  });
});

describe('locateSelection', () => {
  it('keeps the field when both ends sit in it', () => {
    // given a selection that starts and ends in the same title
    const title = node({ 'data-card-field': 'title' }, node({ 'data-card-id': 'c1' }));
    const text = textNode(title);

    // when locating the selection
    const spot = locateSelection({ start: text, end: text, endOffset: 5 });

    // then it names the card and the field
    expect(spot).toEqual({ cardId: 'c1', field: 'title' });
  });

  it('drops the field when the selection crosses two fields of one card', () => {
    // given a selection from the title into the reason of the same card
    const card = node({ 'data-card-id': 'c1' });
    const start = textNode(node({ 'data-card-field': 'title' }, card));
    const end = textNode(node({ 'data-card-field': 'why' }, card));

    // when locating the selection
    const spot = locateSelection({ start, end, endOffset: 4 });

    // then it names the card alone
    expect(spot).toEqual({ cardId: 'c1' });
  });

  it('rejects a selection that spans two cards', () => {
    // given a selection from one plan row title into the next row's title
    const start = textNode(node({ 'data-card-field': 'title' }, node({ 'data-card-id': 'c1' })));
    const end = textNode(node({ 'data-card-field': 'title' }, node({ 'data-card-id': 'c2' })));

    // when locating the selection
    const spot = locateSelection({ start, end, endOffset: 3 });

    // then there is nothing to reference
    expect(spot).toBeNull();
  });

  it('rejects a selection that runs out of the card', () => {
    // given a selection from a card title into text outside any card
    const start = textNode(node({ 'data-card-field': 'title' }, node({ 'data-card-id': 'c1' })));
    const end = textNode(node({ class: 'hint' }));

    // when locating the selection
    const spot = locateSelection({ start, end, endOffset: 3 });

    // then there is nothing to reference
    expect(spot).toBeNull();
  });

  it('treats an end at offset 0 as part of the start field', () => {
    // given a triple click on the title, which ends at the start of the next block
    const card = node({ 'data-card-id': 'c1' });
    const start = textNode(node({ 'data-card-field': 'title' }, card));
    const end = node({ 'data-card-field': 'why' }, card);

    // when locating the selection
    const spot = locateSelection({ start, end, endOffset: 0 });

    // then the field is the title
    expect(spot).toEqual({ cardId: 'c1', field: 'title' });
  });
});

describe('makeChatRef', () => {
  it('leaves the field key off when the field is unknown', () => {
    // given a highlight that crossed two fields, so no field is passed
    const quote = 'some text';

    // when building the reference
    const ref = makeChatRef('c1', 'Write the review', quote);

    // then the stored object has only defined keys
    expect(Object.keys(ref)).toEqual(['cardId', 'title', 'quote']);
  });

  it('survives a JSON round trip unchanged', () => {
    // given a user message with a multi line reference
    const message = { role: 'user', text: 'Shorter', ref: makeChatRef('c1', 'Write the review', 'line one\nline two', 'action') };

    // when it is written to local storage and read back
    const back = JSON.parse(JSON.stringify(message));

    // then the message is the same
    expect(back).toEqual({ role: 'user', text: 'Shorter', ref: { cardId: 'c1', title: 'Write the review', field: 'action', quote: 'line one\nline two' } });
  });
});

describe('truncateQuote', () => {
  it('flattens whitespace and keeps a short quote whole', () => {
    // given a short quote with a line break and padding
    const quote = '  Hi Sam,\n\ncan you   review this? ';

    // when truncating it for display
    const shown = truncateQuote(quote);

    // then it is one tidy line
    expect(shown).toBe('Hi Sam, can you review this?');
  });

  it('cuts a long quote to the limit with an ellipsis', () => {
    // given a quote longer than a 12 character limit
    const quote = 'Hello there my friend';

    // when truncating it to 12 characters
    const shown = truncateQuote(quote, 12);

    // then it ends in an ellipsis and fits the limit
    expect(shown).toBe('Hello there…');
  });
});

describe('withReference', () => {
  it('returns the text alone when there is no reference', () => {
    // given a plain message
    const text = 'Move the hard one later';

    // when building the user turn
    const turn = withReference(text);

    // then it is the message itself
    expect(turn).toBe('Move the hard one later');
  });

  it('puts the card, field, and exact highlight ahead of the message', () => {
    // given a highlight inside the action text of a card
    const ref = makeChatRef('c1', 'Write the review', 'by Friday\nat noon', 'action');

    // when building the user turn
    const turn = withReference('Make this Monday', ref);

    // then the block names the card, the field, and the highlight word for word
    expect(turn).toBe(
      '<card_reference>\ncard id: c1\ncard title: Write the review\nfield: step action text (changed with update_step action_text)\n<highlighted>\nby Friday\nat noon\n</highlighted>\n</card_reference>\n\nMake this Monday',
    );
  });

  it('leaves the field line out when the highlight crossed fields', () => {
    // given a reference with no field
    const ref = makeChatRef('c1', 'Write the review', 'review');

    // when building the user turn
    const turn = withReference('What is this?', ref);

    // then the block has no field line
    expect(turn).toBe('<card_reference>\ncard id: c1\ncard title: Write the review\n<highlighted>\nreview\n</highlighted>\n</card_reference>\n\nWhat is this?');
  });
});

describe('chatMessages', () => {
  it('replays an earlier turn with its reference and attaches the new one', () => {
    // given a history whose user turn carried a reference, and a new turn with another
    const history = [
      { role: 'user' as const, text: 'Shorter', ref: makeChatRef('c1', 'Email Sam', 'Hi Sam', 'action') },
      { role: 'assistant' as const, text: 'Done.', edits: ['Rewrote the action for "Email Sam"'] },
    ];
    const ref = makeChatRef('c2', 'Book flights', 'flights', 'title');

    // when building the messages for Claude
    const messages = chatMessages(history, 'Rename this', ref);

    // then both user turns carry their blocks and the assistant turn is plain
    expect(messages).toEqual([
      { role: 'user', content: '<card_reference>\ncard id: c1\ncard title: Email Sam\nfield: step action text (changed with update_step action_text)\n<highlighted>\nHi Sam\n</highlighted>\n</card_reference>\n\nShorter' },
      { role: 'assistant', content: 'Done.' },
      { role: 'user', content: '<card_reference>\ncard id: c2\ncard title: Book flights\nfield: card title (changed with update_card title)\n<highlighted>\nflights\n</highlighted>\n</card_reference>\n\nRename this' },
    ]);
  });

  it('sends a placeholder for a turn with no text', () => {
    // given a history with an empty assistant reply
    const history = [{ role: 'assistant' as const, text: '' }];

    // when building the messages for Claude
    const messages = chatMessages(history, 'Hello');

    // then the empty turn has placeholder content
    expect(messages).toEqual([
      { role: 'assistant', content: '(no text)' },
      { role: 'user', content: 'Hello' },
    ]);
  });
});

describe('placePopover', () => {
  it('sits below the selection, aligned to its left edge', () => {
    // given a selection in the middle of a 1000 by 800 viewport
    const anchor = { left: 200, top: 300, bottom: 320 };

    // when placing a 320 by 120 popover
    const at = placePopover(anchor, { width: 320, height: 120 }, { width: 1000, height: 800 });

    // then it is 8 pixels under the selection
    expect(at).toEqual({ left: 200, top: 328 });
  });

  it('flips above when there is no room below', () => {
    // given a selection near the bottom of the viewport
    const anchor = { left: 200, top: 740, bottom: 760 };

    // when placing a 320 by 120 popover
    const at = placePopover(anchor, { width: 320, height: 120 }, { width: 1000, height: 800 });

    // then it is 8 pixels over the selection
    expect(at).toEqual({ left: 200, top: 612 });
  });

  it('stays inside the right edge', () => {
    // given a selection close to the right edge
    const anchor = { left: 900, top: 300, bottom: 320 };

    // when placing a 320 by 120 popover
    const at = placePopover(anchor, { width: 320, height: 120 }, { width: 1000, height: 800 });

    // then its right edge is 8 pixels inside the viewport
    expect(at).toEqual({ left: 672, top: 328 });
  });

  it('sits above the anchor when asked to', () => {
    // given a textarea box and a request to go above it
    const anchor = { left: 100, top: 400, bottom: 600 };

    // when placing a 320 by 120 popover above
    const at = placePopover(anchor, { width: 320, height: 120 }, { width: 1000, height: 800 }, 'above');

    // then it is 8 pixels over the box
    expect(at).toEqual({ left: 100, top: 272 });
  });
});
