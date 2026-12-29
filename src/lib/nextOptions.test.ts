import { describe, expect, it } from 'vitest';
import { addWorkdays, readOptions } from './nextOptions';
import type { Card, Person } from '../types';

const TODAY = '2026-12-29'; // a Tuesday
const roster: Person[] = [{ id: 'p1', name: 'Priya', role: 'TPM', channel: 'chat' }];
const done = (over: Partial<Card> = {}): Card => ({
  id: 'a', title: 'Own the launch checklist', kind: 'task', status: 'done', boardDay: TODAY, createdAt: 0,
  x: 0.5, y: 0.5, target: 'none', generation: 0, ...over,
});
const read = (raw: Parameters<typeof readOptions>[0], card = done()) => readOptions(raw, card, TODAY, roster);

describe('addWorkdays', () => {
  it.each([
    ['2026-12-29', 2, '2026-12-31'], // Tuesday to Thursday
    ['2026-12-31', 2, '2027-01-04'], // Thursday to Monday, over a weekend and a year
    ['2027-01-02', 1, '2027-01-04'], // Saturday to Monday
  ])('%s plus %i is %s', (day, n, expected) => {
    expect(addWorkdays(day, n)).toBe(expected);
  });
});

describe('readOptions', () => {
  it.each([
    ['now', 'now'],
    ['today', 'later'],
    [TODAY, 'later'],
    ['2027-01-04', '2027-01-04'],
    ['2026-12-01', 'later'], // past
    ['2027-02-30', 'later'], // no such day
    ['soon', 'later'],
  ])('reads a task for %s as %s', (when, expected) => {
    expect(read([{ title: 'Send it', kind: 'task', when, target: 'none' }])[0].when).toBe(expected);
  });

  it('puts a follow up without a usable date two working days out', () => {
    const [o] = read([{ title: 'Check in', kind: 'followup', when: 'soon', person_name: 'priya' }]);
    expect(o).toMatchObject({ kind: 'followup', when: '2026-12-31', target: 'person', personId: 'p1' });
  });

  it('keeps at most three and leaves out blank titles', () => {
    const raw = ['A', ' ', 'B', 'C', 'D'].map((title) => ({ title, kind: 'task', when: 'now', target: 'none' }));
    expect(read(raw).map((o) => o.title)).toEqual(['A', 'B', 'C']);
  });

  it('makes a follow up or a handoff with no known person his own task', () => {
    const raw = [
      { title: 'Check in with Sam', kind: 'followup', when: 'now', person_name: 'Sam' },
      { title: 'Ask Sam', kind: 'task', when: 'now', target: 'person', person_name: 'Sam' },
    ];
    expect(read(raw)).toMatchObject([{ kind: 'task', target: 'none' }, { kind: 'task', target: 'none' }]);
  });

  it('always keeps a check in after a message to a person', () => {
    const raw = ['A', 'B', 'C'].map((title) => ({ title, kind: 'task', when: 'now', target: 'none' }));
    const options = read(raw, done({ target: 'person', personId: 'p1' }));
    expect(options.map((o) => o.title)).toEqual(['A', 'B', 'Check in with Priya about: Own the launch checklist']);
    expect(options[2]).toMatchObject({ kind: 'followup', when: '2026-12-31', personId: 'p1' });
  });

  it('adds no check in when the card went to a person who is not named', () => {
    expect(read([], done({ target: 'person' }))).toEqual([]);
  });

  it('suggests nothing when Claude has nothing', () => {
    expect(read([])).toEqual([]);
  });
});
