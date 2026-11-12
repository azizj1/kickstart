import { describe, expect, it } from 'vitest';
import { cardHistory, keepRevision } from './history';
import type { Card } from '../types';

const card = (over: Partial<Card>): Card => ({
  id: 'c1', title: 't', kind: 'task', status: 'active', boardDay: '2026-11-10',
  createdAt: 0, x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

describe('cardHistory', () => {
  it('is empty for a card that was never rewritten', () => {
    // given a fresh card with no parent and no revisions
    const fresh = card({ id: 'a', title: 'Call the vendor' });

    // when asking for its history
    const history = cardHistory(fresh, [fresh]);

    // then there are no earlier versions
    expect(history).toEqual([]);
  });

  it('returns the archived parent of a smaller rewrite, with when it was current and what happened', () => {
    // given a card with a phone number that was rewritten smaller the next day
    const old = card({ id: 'a', title: 'Call the vendor on 555 0142 about the invoice', createdAt: 1000, status: 'archived', endedAs: 'Rewritten smaller' });
    const smaller = card({ id: 'b', title: 'Call the vendor', createdAt: 5000, parentId: 'a', generation: 1 });

    // when asking for the history of the smaller card
    const history = cardHistory(smaller, [smaller, old]);

    // then the first version is there in full
    expect(history).toEqual([
      { cardId: 'a', title: 'Call the vendor on 555 0142 about the invoice', from: 1000, until: 5000, what: 'Rewritten smaller' },
    ]);
  });

  it('walks the whole parent chain, newest first', () => {
    // given a card rewritten twice
    const first = card({ id: 'a', title: 'Write the whole report', createdAt: 1000, status: 'archived', endedAs: 'Rewritten smaller' });
    const second = card({ id: 'b', title: 'Write the report intro', createdAt: 2000, parentId: 'a', status: 'archived', endedAs: 'Rewritten smaller' });
    const third = card({ id: 'c', title: 'Write three headings', createdAt: 3000, parentId: 'b' });

    // when asking for the history of the latest card
    const history = cardHistory(third, [first, second, third]);

    // then both ancestors are listed, the most recent one first
    expect(history.map((v) => v.title)).toEqual(['Write the report intro', 'Write the whole report']);
    expect(history.map((v) => [v.from, v.until])).toEqual([[2000, 3000], [1000, 2000]]);
  });

  it('includes text replaced by edits in place, with the reason', () => {
    // given a card he retitled and Claude then shrank
    const edited = card({
      id: 'a', title: 'Draft one paragraph', createdAt: 1000,
      revisions: [
        { title: 'Draft the proposal for Dana, 555 0199', at: 2000, reason: 'edit' },
        { title: 'Draft the proposal', at: 3000, reason: 'chat' },
      ],
    });

    // when asking for its history
    const history = cardHistory(edited, [edited]);

    // then each replaced text is listed newest first with its span and what replaced it
    expect(history).toEqual([
      { cardId: 'a', title: 'Draft the proposal', from: 2000, until: 3000, what: 'Rewritten by Claude' },
      { cardId: 'a', title: 'Draft the proposal for Dana, 555 0199', from: 1000, until: 2000, what: 'Edited' },
    ]);
  });

  it('combines revisions on an ancestor with the parent chain', () => {
    // given a parent that was edited in place before being rewritten smaller
    const parent = card({
      id: 'a', title: 'Book the venue', createdAt: 1000, status: 'archived', endedAs: 'Rewritten smaller',
      revisions: [{ title: 'Book the venue, ask for Priya on 555 0170', at: 1500, reason: 'edit' }],
    });
    const child = card({ id: 'b', title: 'Email the venue', createdAt: 4000, parentId: 'a' });

    // when asking for the history of the child
    const history = cardHistory(child, [parent, child]);

    // then the parent's last text comes first, then the text it replaced
    expect(history).toEqual([
      { cardId: 'a', title: 'Book the venue', from: 1500, until: 4000, what: 'Rewritten smaller' },
      { cardId: 'a', title: 'Book the venue, ask for Priya on 555 0170', from: 1000, until: 1500, what: 'Edited' },
    ]);
  });

  it('says who an ancestor was handed to', () => {
    // given a card that was handed to Work AI and later turned into a new task
    const handed = card({ id: 'a', title: 'Summarise the incident thread', createdAt: 1000, status: 'archived', target: 'workAi', firedAt: 1200, endedAs: 'Turned into a new task' });
    const next = card({ id: 'b', title: 'Send the summary to the team', createdAt: 9000, parentId: 'a' });

    // when asking for the history of the new task
    const history = cardHistory(next, [handed, next]);

    // then the ancestor carries its handoff context
    expect(history).toEqual([
      { cardId: 'a', title: 'Summarise the incident thread', from: 1000, until: 9000, what: 'Turned into a new task', context: 'handed to Work AI' },
    ]);
  });

  it('names the person an ancestor was handed to', () => {
    // given a card handed to Sam that came back through the tray
    const handed = card({ id: 'a', title: 'Fix the flaky deploy', createdAt: 1000, status: 'archived', target: 'person', personId: 'p1', expiringFrom: 'fired' });
    const next = card({ id: 'b', title: 'Pair with Sam on the deploy', createdAt: 9000, parentId: 'a' });

    // when asking for the history with the roster
    const history = cardHistory(next, [handed, next], [{ id: 'p1', name: 'Sam', role: '', channel: 'chat' }]);

    // then the context names him
    expect(history[0].context).toBe('handed to Sam');
  });

  it('leaves out an ancestor whose words the next card kept', () => {
    // given a rewrite that was then moved to today as a handoff with the same title
    const first = card({ id: 'a', title: 'Plan the offsite, caterer is 555 0111', createdAt: 1000, status: 'archived', endedAs: 'Rewritten smaller' });
    const second = card({ id: 'b', title: 'Pick an offsite date', createdAt: 2000, parentId: 'a', status: 'archived', endedAs: 'Moved to today as a handoff' });
    const third = card({ id: 'c', title: 'Pick an offsite date', createdAt: 3000, parentId: 'b', target: 'person' });

    // when asking for the history of the handoff
    const history = cardHistory(third, [first, second, third]);

    // then only the version with different words is listed
    expect(history.map((v) => v.title)).toEqual(['Plan the offsite, caterer is 555 0111']);
  });

  it('leaves out a parent whose title a follow up carries as its note', () => {
    // given a follow up card that keeps the original task as its note
    const task = card({ id: 'a', title: 'Review the budget', createdAt: 1000, status: 'archived', firedAt: 1100, endedAs: 'Followed up' });
    const follow = card({ id: 'b', kind: 'followup', title: 'Check in with Sam about: Review the budget', note: 'Review the budget', createdAt: 2000, parentId: 'a' });

    // when asking for the history of the follow up
    const history = cardHistory(follow, [task, follow]);

    // then there is nothing earlier to show
    expect(history).toEqual([]);
  });

  it('stops at an ancestor that is not available', () => {
    // given a card whose parent has not been loaded
    const orphan = card({ id: 'b', title: 'Call the vendor', parentId: 'a' });

    // when asking for its history
    const history = cardHistory(orphan, [orphan]);

    // then it is empty
    expect(history).toEqual([]);
  });

  it('ends when parent links form a loop', () => {
    // given two cards that point at each other
    const one = card({ id: 'a', title: 'One', createdAt: 1000, parentId: 'b' });
    const two = card({ id: 'b', title: 'Two', createdAt: 2000, parentId: 'a' });

    // when asking for the history of one of them
    const history = cardHistory(two, [one, two]);

    // then each card is visited once
    expect(history.map((v) => v.title)).toEqual(['One']);
  });
});

describe('keepRevision', () => {
  it('records the old title when the title changes', () => {
    // given a card and an edit that retitles it
    const before = card({ title: 'Call Dana on 555 0199' });
    const after = { ...before, title: 'Call Dana' };

    // when keeping the revision
    const kept = keepRevision(before, after, 'edit', 7000);

    // then the old title is on the card
    expect(kept.title).toBe('Call Dana');
    expect(kept.revisions).toEqual([{ title: 'Call Dana on 555 0199', at: 7000, reason: 'edit' }]);
  });

  it('appends to revisions already on the card', () => {
    // given a card with one revision and a second retitle by Claude
    const before = card({ title: 'Second', revisions: [{ title: 'First', at: 1000, reason: 'edit' }] });
    const after = { ...before, title: 'Third' };

    // when keeping the revision
    const kept = keepRevision(before, after, 'chat', 2000);

    // then both are there, oldest first
    expect(kept.revisions).toEqual([
      { title: 'First', at: 1000, reason: 'edit' },
      { title: 'Second', at: 2000, reason: 'chat' },
    ]);
  });

  it('records a note that is replaced', () => {
    // given a follow up whose note is overwritten
    const before = card({ kind: 'followup', title: 'Check in', note: 'Ask about the March invoice' });
    const after = { ...before, note: 'Ask about the invoice' };

    // when keeping the revision
    const kept = keepRevision(before, after, 'followUp', 3000);

    // then the old note is recorded with the title it sat under
    expect(kept.revisions).toEqual([{ title: 'Check in', note: 'Ask about the March invoice', at: 3000, reason: 'followUp' }]);
  });

  it('records nothing when the text is unchanged', () => {
    // given a card that is only moved on the matrix
    const before = card({ title: 'Call Dana', x: 0.2 });
    const after = { ...before, x: 0.9 };

    // when keeping the revision
    const kept = keepRevision(before, after, 'edit', 7000);

    // then the card has no revisions
    expect(kept.revisions).toBeUndefined();
  });

  it('records nothing when a note is added to a card that had none', () => {
    // given a task that becomes a follow up and gains a note
    const before = card({ title: 'Review the budget' });
    const after = { ...before, note: 'Review the budget' };

    // when keeping the revision
    const kept = keepRevision(before, after, 'followUp', 7000);

    // then the card has no revisions
    expect(kept.revisions).toBeUndefined();
  });
});
