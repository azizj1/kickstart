import { describe, expect, it } from 'vitest';
import { canKeepAsIs, isScheduledStep, keepAsIs, rollover, trayExits } from './rollover';
import type { Card } from '../types';

const card = (over: Partial<Card>): Card => ({
  id: 'c1', title: 't', kind: 'task', status: 'active', boardDay: '2026-11-10',
  createdAt: 0, x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});

/** Apply the changes the way the store does. */
const open = (cards: Card[], day: string): Card[] => {
  const changed = new Map(rollover(cards, day).map((c) => [c.id, c]));
  return cards.map((c) => changed.get(c.id) ?? c);
};

describe('rollover', () => {
  it('leaves cards from today alone', () => {
    expect(rollover([card({ boardDay: '2026-11-11' })], '2026-11-11')).toEqual([]);
  });

  it('moves an unfinished card to the tray on the next open, then archives on the open after', () => {
    let cards = open([card({})], '2026-11-11');
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-11' });
    cards = open(cards, '2026-11-11'); // reopening the same day changes nothing
    expect(cards[0].status).toBe('expiring');
    cards = open(cards, '2026-11-12');
    expect(cards[0].status).toBe('archived');
  });

  it('does not archive when a day is skipped: X, closed on X+1, opened on X+2', () => {
    let cards = open([card({ boardDay: '2026-11-10' })], '2026-11-12');
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-12' });
    cards = open(cards, '2026-11-13');
    expect(cards[0].status).toBe('archived');
  });

  it('survives a long gap after entering the tray only until the next open', () => {
    let cards = open([card({})], '2026-11-11');
    cards = open(cards, '2026-11-20');
    expect(cards[0].status).toBe('archived');
  });

  it('sends an unfinished delegated card to the tray with its target', () => {
    // given a card handed to Work AI yesterday and never marked done
    const delegated = card({ target: 'workAi' });

    // when the app opens the next day
    const cards = open([delegated], '2026-11-11');

    // then it is in the tray, still handed to Work AI
    expect(cards[0]).toMatchObject({ status: 'expiring', target: 'workAi' });
  });

  it('archives finished cards from earlier boards', () => {
    const cards = open([card({ status: 'done' }), card({ id: 'c2', status: 'dropped' })], '2026-11-11');
    expect(cards.map((c) => c.status)).toEqual(['archived', 'archived']);
    expect(cards.map((c) => c.endedAs)).toEqual(['Done', 'Dropped']);
  });

  it('keeps what a finished card already records about how it ended', () => {
    const cards = open([card({ status: 'done', endedAs: 'Done, turned into a new task' })], '2026-11-11');
    expect(cards[0]).toMatchObject({ status: 'archived', endedAs: 'Done, turned into a new task' });
  });

  it('wakes a sleeping card on its wake day, or on the first open after it', () => {
    const sleeper = card({ status: 'sleeping', kind: 'responseCheck', wakeDay: '2026-11-14' });
    expect(rollover([sleeper], '2026-11-13')).toEqual([]);
    expect(open([sleeper], '2026-11-14')[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-14' });
    expect(open([sleeper], '2026-11-17')[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-17' });
  });

  it('a woken card gets one session in the tray before archiving', () => {
    let cards = open([card({ status: 'sleeping', wakeDay: '2026-11-14' })], '2026-11-14');
    cards = open(cards, '2026-11-15');
    expect(cards[0].status).toBe('archived');
  });
});

describe('canKeepAsIs', () => {
  it('allows a delegated task at any age', () => {
    // given a task handed to a person, written at time zero
    const delegated = card({ createdAt: 0, target: 'person', personId: 'p1' });

    // when checking it two days later
    const allowed = canKeepAsIs(delegated, 2 * 24 * 60 * 60 * 1000);

    // then it can be kept as is
    expect(allowed).toBe(true);
  });

  it('refuses an old task he kept for himself', () => {
    // given a task with no delegation target, written at time zero
    const mine = card({ createdAt: 0, target: 'none' });

    // when checking it two days later
    const allowed = canKeepAsIs(mine, 2 * 24 * 60 * 60 * 1000);

    // then it needs a smaller rewrite
    expect(allowed).toBe(false);
  });

  it('allows a card written one millisecond under 15 hours ago', () => {
    // given a card written at time zero
    const written = card({ createdAt: 0 });

    // when checking it 14 hours, 59 minutes, 59.999 seconds later
    const allowed = canKeepAsIs(written, 53_999_999);

    // then it can be kept as is
    expect(allowed).toBe(true);
  });

  it('refuses a card written exactly 15 hours ago', () => {
    // given a card written at time zero
    const written = card({ createdAt: 0 });

    // when checking it exactly 15 hours later
    const allowed = canKeepAsIs(written, 54_000_000);

    // then it needs a smaller rewrite
    expect(allowed).toBe(false);
  });

  it('refuses a card written the previous morning', () => {
    // given a card written at time zero
    const written = card({ createdAt: 0 });

    // when checking it 24 hours later
    const allowed = canKeepAsIs(written, 86_400_000);

    // then it needs a smaller rewrite
    expect(allowed).toBe(false);
  });
});

describe('keepAsIs', () => {
  it('puts a recent tray card back on the board for today, unchanged', () => {
    // given a placed, delegated, once rewritten card that is in the tray 10 hours after it was written
    const inTray = card({
      id: 'c7', title: 'Draft the reorg reply', note: 'for Sam', boardDay: '2026-11-10', createdAt: 1_000,
      status: 'expiring', expiringSince: '2026-11-11',
      x: 0.9, y: 0.8, target: 'person', personId: 'p1', how: 'send the outline', confidence: 'high',
      parentId: 'c3', generation: 1,
    });

    // when keeping it as is on the 11th
    const kept = keepAsIs(inTray, '2026-11-11', 36_001_000);

    // then the same card is active on the 11th with the tray fields cleared and everything else intact
    expect(kept).toEqual({
      id: 'c7', title: 'Draft the reorg reply', note: 'for Sam', kind: 'task', boardDay: '2026-11-11', createdAt: 1_000,
      status: 'active', expiringSince: undefined,
      x: 0.9, y: 0.8, target: 'person', personId: 'p1', how: 'send the outline', confidence: 'high',
      parentId: 'c3', generation: 1,
    });
  });

  it('refuses a tray card written 15 hours ago or more', () => {
    // given a tray card written at time zero
    const inTray = card({ createdAt: 0, status: 'expiring', expiringSince: '2026-11-11' });

    // when keeping it as is exactly 15 hours later
    const kept = keepAsIs(inTray, '2026-11-11', 54_000_000);

    // then nothing is returned
    expect(kept).toBeNull();
  });

  it('refuses a card that is outside the tray', () => {
    // given a recent card that is already archived
    const archived = card({ createdAt: 0, status: 'archived' });

    // when keeping it as is one hour after it was written
    const kept = keepAsIs(archived, '2026-11-11', 3_600_000);

    // then nothing is returned
    expect(kept).toBeNull();
  });

  it('a kept card enters the tray again on the next day', () => {
    // given a card kept as is on the 11th
    const kept = keepAsIs(
      card({ createdAt: 0, status: 'expiring', expiringSince: '2026-11-11' }),
      '2026-11-11',
      3_600_000,
    );

    // when the app opens on the 12th
    const cards = open([kept!], '2026-11-12');

    // then it is back in the tray, stamped with the 12th
    expect(cards[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-12' });
  });
});

describe('a next step saved for a later day', () => {
  it('enters the tray on its wake day as a scheduled step', () => {
    // given a task sleeping until the 14th
    const saved = card({ status: 'sleeping', wakeDay: '2026-11-14', boardDay: '2026-11-12' });

    // when the app opens on the 13th and then on the 14th
    const on13 = open([saved], '2026-11-13');
    const on14 = open(on13, '2026-11-14');

    // then it sleeps through the 13th and is in the tray on the 14th
    expect(on13[0].status).toBe('sleeping');
    expect(on14[0]).toMatchObject({ status: 'expiring', expiringSince: '2026-11-14', wakeDay: '2026-11-14' });
    expect(isScheduledStep(on14[0])).toBe(true);
  });

  it('is told apart from a task left on an earlier board', () => {
    // given an unfinished task from the 12th's board
    const left = card({ boardDay: '2026-11-12' });

    // when the app opens on the 13th
    const [inTray] = open([left], '2026-11-13');

    // then it is in the tray but is not a scheduled step
    expect(inTray.status).toBe('expiring');
    expect(isScheduledStep(inTray)).toBe(false);
  });

  it('can be kept as is however long ago it was written', () => {
    // given a woken next step written two days before
    const woken = card({ createdAt: 0, status: 'expiring', expiringSince: '2026-11-14', wakeDay: '2026-11-14' });

    // when keeping it as is 48 hours later
    const kept = keepAsIs(woken, '2026-11-14', 48 * 3_600_000);

    // then it is active on the 14th with the sleep fields cleared
    expect(kept).toMatchObject({ status: 'active', boardDay: '2026-11-14' });
    expect(kept?.wakeDay).toBeUndefined();
  });

  it('leaves a woken follow up under the 15 hour rule', () => {
    // given a follow up that woke from sleep, written two days before
    const followUp = card({ kind: 'followup', createdAt: 0, status: 'expiring', expiringSince: '2026-11-14', wakeDay: '2026-11-14' });

    // when asking whether it can be kept as is 48 hours later
    const can = canKeepAsIs(followUp, 48 * 3_600_000);

    // then it cannot
    expect(can).toBe(false);
  });
});

describe('the ways out of the tray', () => {
  const HOUR = 3_600_000;
  const labels = (c: Card, now: number) => trayExits(c, now).map((e) => e.label);

  it('offers his own task written two days ago a smaller rewrite but not keep as is', () => {
    // given his own task written 48 hours ago
    const mine = card({ status: 'expiring', createdAt: 0 });

    // when listing its exits
    const exits = labels(mine, 48 * HOUR);

    // then keep as is is missing
    expect(exits).toEqual(['Done', 'Drop', 'Keep, but smaller', 'Hand it off']);
  });

  it('offers his own task written last night keep as is too', () => {
    // given his own task written 10 hours ago
    const mine = card({ status: 'expiring', createdAt: 0 });

    // when listing its exits
    const exits = labels(mine, 10 * HOUR);

    // then keep as is sits after the smaller rewrite
    expect(exits).toEqual(['Done', 'Drop', 'Keep, but smaller', 'Keep as is', 'Hand it off']);
  });

  it('offers a delegated task keep and follow up instead of a rewrite or handoff', () => {
    // given a task handed to Work AI 48 hours ago
    const delegated = card({ status: 'expiring', createdAt: 0, target: 'workAi' });

    // when listing its exits
    const exits = labels(delegated, 48 * HOUR);

    // then it can be kept unchanged and followed up
    expect(exits).toEqual(['Done', 'Drop', 'Keep', 'Follow up']);
  });

  it('offers a woken next step of his own Add to today at any age', () => {
    // given his own next step that woke into the tray, written 48 hours ago
    const woken = card({ status: 'expiring', createdAt: 0, wakeDay: '2026-11-14' });

    // when listing its exits
    const exits = labels(woken, 48 * HOUR);

    // then it can be added to today as is
    expect(exits).toEqual(['Done', 'Drop', 'Keep, but smaller', 'Add to today', 'Hand it off']);
  });

  it('offers a woken next step handed to a person Add to today and follow up', () => {
    // given a next step handed to a person that woke into the tray
    const woken = card({ status: 'expiring', createdAt: 0, wakeDay: '2026-11-14', target: 'person', personId: 'p1' });

    // when listing its exits
    const exits = labels(woken, 48 * HOUR);

    // then it can be added to today as is or followed up
    expect(exits).toEqual(['Done', 'Drop', 'Add to today', 'Follow up']);
  });

  it('offers a due follow up done or follow up again', () => {
    // given a follow up that came due, written an hour ago
    const followUp = card({ kind: 'followup', status: 'expiring', createdAt: 0, wakeDay: '2026-11-14', target: 'person' });

    // when listing its exits
    const exits = labels(followUp, 1 * HOUR);

    // then there is no drop and no keep
    expect(exits).toEqual(['It came back, done', 'Follow up']);
  });

  it('asks whether they responded on a response check', () => {
    // given a check for a reply that came due
    const check = card({ kind: 'responseCheck', status: 'expiring', createdAt: 0, wakeDay: '2026-11-14', target: 'person' });

    // when listing its exits
    const exits = labels(check, 48 * HOUR);

    // then done reads as a reply and following up reads as a nudge
    expect(exits).toEqual(['They responded, done', 'Nudge again']);
  });
});

describe('finished cards with suggested next steps', () => {
  const options = [{ id: 'o', title: 'Send it', kind: 'task' as const, when: 'later' as const, target: 'none' as const }];
  const done = (over: Partial<Card>) => card({ status: 'done', boardDay: '2026-11-12', ...over });

  it('stay for the next open, however many days later, stamped with that day', () => {
    expect(rollover([done({ next: { options } })], '2026-11-16')).toMatchObject([{ status: 'done', next: { options, shownDay: '2026-11-16' } }]);
  });

  it('are left alone when the app opens again on the same day', () => {
    expect(rollover([done({ next: { options, shownDay: '2026-11-16' } })], '2026-11-16')).toEqual([]);
  });

  it('are archived without the set on a later day', () => {
    const [c] = rollover([done({ next: { options, shownDay: '2026-11-16' }, endedAs: undefined })], '2026-11-17');
    expect(c).toMatchObject({ status: 'archived', endedAs: 'Done' });
    expect(c.next).toBeUndefined();
  });

  it('get their extra open on the next day when they were finished in the tray', () => {
    const c = done({ next: { options }, expiringSince: '2026-11-16' });
    expect(rollover([c], '2026-11-16')).toEqual([]);
    expect(rollover([c], '2026-11-18')).toMatchObject([{ next: { shownDay: '2026-11-18' } }]);
  });
});
