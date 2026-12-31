import type { Card, Day } from '../types';
import { archive, toBoard } from './cards';

/**
 * The Expiring tray rules (plan.md section 4). Runs every time the app opens on local day D.
 *
 *  1. A card that entered the tray on a day before D is archived.
 *  2. An active card from a board before D enters the tray, stamped with D.
 *  3. A sleeping card whose wake day is D or earlier enters the tray, stamped with D.
 *  Finished cards (done, dropped) from earlier boards are archived so the board starts clean,
 *  keeping any `endedAs` already recorded on them. One with suggested next steps he has not answered
 *  stays for one open, stamped with D, so the tray step can show them.
 *
 * Each card is judged on the state it had BEFORE this open, so a card can never enter the tray
 * and be archived in the same open. That is what makes skipped days safe: a card always gets
 * one full session of visibility in the tray.
 *
 * Returns only the cards that changed.
 */
export function rollover(cards: Card[], d: Day): Card[] {
  const changed: Card[] = [];
  for (const c of cards) {
    if (c.status === 'archived') continue;

    if (c.status === 'expiring') {
      if ((c.expiringSince ?? c.boardDay) < d) changed.push({ ...c, status: 'archived', endedAs: 'Expired in the tray' });
      continue;
    }
    if (c.status === 'sleeping') {
      if (c.wakeDay !== undefined && c.wakeDay <= d) {
        changed.push({ ...c, status: 'expiring', expiringSince: d });
      }
      continue;
    }
    if (c.boardDay >= d) continue;

    if (c.status === 'active') {
      changed.push({ ...c, status: 'expiring', expiringSince: d });
    } else if (c.status === 'done' && c.next && (!c.next.shownDay || c.next.shownDay >= d)) {
      // One finished in today's tray shows there already; its extra open is the next day's.
      if (!c.next.shownDay && c.expiringSince !== d) changed.push({ ...c, next: { ...c.next, shownDay: d } });
    } else if (c.status === 'done' || c.status === 'dropped') {
      changed.push(archive(c, c.endedAs ?? (c.status === 'done' ? 'Done' : 'Dropped')));
    }
  }
  return changed;
}

/** A card written within this many hours can leave the tray unchanged. */
export const KEEP_AS_IS_HOURS = 15;

/**
 * True when the card can leave the tray without a smaller rewrite:
 *  * it is delegated: the work sits with someone else, so its size is not what held it up;
 *  * it is a scheduled next step;
 *  * its text was written less than 15 hours before `now`, late the day before with today in mind.
 * `createdAt` is the time the text was written: a smaller rewrite is a new card with a new
 * `createdAt`, and a handoff copy carries the `createdAt` of the card it copies.
 */
export function canKeepAsIs(card: Card, now: number): boolean {
  return isDelegated(card) || isScheduledStep(card) || now - card.createdAt < KEEP_AS_IS_HOURS * 60 * 60 * 1000;
}

/** A task he gave a delegation target: a person, Work AI, or Personal AI. */
export function isDelegated(card: Card): boolean {
  return card.kind === 'task' && !!card.target && card.target !== 'none';
}

/**
 * A task he saved for a later day (a next step with a date, or Do different day), now woken
 * into the tray. It still carries its `wakeDay`; a task left on an earlier board never has one.
 * It was written for the day it wakes, so it can be kept as is at any age.
 */
export function isScheduledStep(card: Card): boolean {
  return card.kind === 'task' && card.wakeDay !== undefined;
}

/**
 * The "Keep as is" tray exit: the same card goes back on today's board as an active card, with
 * its text, matrix position, delegation answers, and lineage unchanged.
 * Returns null when the card is outside the tray or `canKeepAsIs` is false.
 */
export function keepAsIs(card: Card, today: Day, now: number): Card | null {
  if (card.status !== 'expiring' || !canKeepAsIs(card, now)) return null;
  return toBoard(card, today);
}

export type TrayExit = 'done' | 'drop' | 'keepSmaller' | 'keepAsIs' | 'handOff' | 'followUp';

/**
 * The ways out of the tray for a card, in the order they show (plan.md section 4.1).
 *
 *   his task         done, drop, keep smaller, keep as is (under 15 hours), hand off
 *   delegated task   done, drop, keep, follow up
 *   scheduled step   as above for its owner, with keep as is labelled "Add to today" at any age
 *   follow up        it came back (done), follow up again
 */
export function trayExits(card: Card, now: number): { exit: TrayExit; label: string }[] {
  const followUp = card.kind !== 'task';
  const check = card.kind === 'responseCheck';
  const delegated = isDelegated(card);
  const exits: [TrayExit, string, boolean][] = [
    ['done', check ? 'They responded, done' : followUp ? 'It came back, done' : 'Done', true],
    ['drop', 'Drop', !followUp],
    ['keepSmaller', 'Keep, but smaller', !followUp && !delegated],
    ['keepAsIs', isScheduledStep(card) ? 'Add to today' : delegated ? 'Keep' : 'Keep as is', !followUp && canKeepAsIs(card, now)],
    ['handOff', 'Hand it off', !followUp && !delegated],
    ['followUp', check ? 'Nudge again' : 'Follow up', followUp || delegated],
  ];
  return exits.filter(([, , shown]) => shown).map(([exit, label]) => ({ exit, label }));
}
