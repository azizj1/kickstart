import type { Card, Day, Person, Target } from '../types';
import { followUpSubject } from './cards';
import { addDays, newId, toDay } from './dates';

/** When a next step shows up: on the stage now, at the end of today's plan, or in the tray on a later day. */
export type When = 'now' | 'later' | Day;

export const isDay = (w: When): w is Day => w !== 'now' && w !== 'later';

/** One suggested next step, shown after Done. */
export interface NextOption {
  id: string;
  title: string;
  kind: 'task' | 'followup'; // followup: check in with the person the finished card went to
  when: When;
  target: Target;
  personId?: string;
  reworded?: boolean; // he changed the title, so a long one is tidied when added
}

/**
 * When a saved suggestion would land if added now. A day that has passed reads as today, and in the
 * tray, where no step holds the stage, so does "now".
 */
export const landsOn = (when: When, today: Day, onStage: boolean): When =>
  when === 'now' ? (onStage ? 'now' : 'later') : isDay(when) && when <= today ? 'later' : when;

/** A suggestion as Claude writes it, before anything in it is trusted. */
export interface RawOption {
  title?: string;
  kind?: string;
  when?: string; // "now", "today", or YYYY-MM-DD
  target?: string;
  person_name?: string;
}

export const MAX_OPTIONS = 3;
/** A check in lands this many working days after the message, unless Claude or he picks another day. */
export const CHECK_IN_WORKDAYS = 2;

/** `n` working days after `day`, skipping Saturdays and Sundays. */
export function addWorkdays(day: Day, n: number): Day {
  let d = day;
  for (let left = n; left > 0;) {
    d = addDays(d, 1);
    const [y, m, date] = d.split('-').map(Number);
    if (![0, 6].includes(new Date(y, m - 1, date).getDay())) left--;
  }
  return d;
}

const isRealDay = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return toDay(new Date(y, m - 1, d)) === s;
};

/**
 * The check in the app writes itself, for a message to a person when Claude did not offer one.
 * Null when the finished card did not go to someone on the roster: there is no one to name.
 */
export function checkInOption(done: Card, today: Day, roster: Person[]): NextOption | null {
  const who = done.target === 'person' ? roster.find((p) => p.id === done.personId)?.name : undefined;
  if (!who) return null;
  return {
    id: newId(),
    title: `Check in with ${who} about: ${followUpSubject(done)}`,
    kind: 'followup',
    when: addWorkdays(today, CHECK_IN_WORKDAYS),
    target: 'person',
    personId: done.personId,
  };
}

/**
 * Claude's suggestions, made safe to show: at most three, each with a title and a day that exists and
 * is not past. A follow up needs a person, the one named or the one the finished card went to; without
 * one it is his own task. A task for someone who is not on the roster is his own too.
 * A finished task that went to a person on the roster always keeps a check in among the options.
 */
export function readOptions(raw: RawOption[], done: Card, today: Day, roster: Person[]): NextOption[] {
  const options = raw.filter((r) => r.title?.trim()).slice(0, MAX_OPTIONS).map((r): NextOption => {
    const named = roster.find((p) => p.name.toLowerCase() === r.person_name?.trim().toLowerCase());
    const kind = r.kind === 'followup' && (named || done.target === 'person') ? 'followup' : 'task';
    const target: Target =
      kind === 'followup' || (r.target === 'person' && named) ? 'person'
      : r.target === 'workAi' || r.target === 'personalAi' ? r.target
      : 'none';
    const personId = target !== 'person' ? undefined : named?.id ?? done.personId;
    const when: When =
      r.when === 'now' ? 'now'
      : r.when === 'today' || r.when === today ? 'later'
      : r.when && isRealDay(r.when) && r.when > today ? r.when
      : kind === 'followup' ? addWorkdays(today, CHECK_IN_WORKDAYS)
      : 'later';
    return { id: newId(), title: r.title!.trim(), kind, when, target, personId };
  });
  const checkIn = done.kind === 'task' && !options.some((o) => o.kind === 'followup') ? checkInOption(done, today, roster) : null;
  return checkIn ? [...options.slice(0, MAX_OPTIONS - 1), checkIn] : options;
}
