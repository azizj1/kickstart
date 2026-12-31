import type { Card, Day, Person, PlanStep, Target } from '../types';
import { newId } from './dates';

/**
 * Card transitions. Each returns the changed card (or cards) for the store to save; none touch state.
 *
 *   makeCard / successor ──► active ──► finish ──► done | dropped
 *                              ▲  │                    │
 *              toBoard, reopen │  └ sleepUntil ──► sleeping
 *                              │                       │ rollover
 *                              └────────────────── expiring ──► archive
 */

/** A new task on `today`'s board, unplaced and with delegation unanswered. */
export const makeCard = (today: Day, title: string, extra: Partial<Card> = {}): Card => ({
  id: newId(),
  title: title.trim(),
  kind: 'task',
  status: 'active',
  boardDay: today,
  createdAt: Date.now(),
  x: null,
  y: null,
  target: null,
  generation: 0,
  ...extra,
});

/** A new card that descends from `old`: it points at it and carries its rewrite count and context. */
export const successor = (old: Card, today: Day, title: string, extra: Partial<Card> = {}): Card =>
  makeCard(today, title, {
    parentId: old.id,
    generation: old.generation,
    ...(old.context ? { context: old.context } : {}),
    ...extra,
  });

/** Done stamps `completedAt`; dropped keeps whatever it had. */
export const finish = (c: Card, status: 'done' | 'dropped', now: number, endedAs?: string): Card => ({
  ...c,
  status,
  completedAt: status === 'done' ? c.completedAt ?? now : c.completedAt,
  ...(endedAs ? { endedAs } : {}),
});

/** Without its suggested next steps: they are answered, or no longer apply. */
export const withoutNext = ({ next: _answered, ...c }: Card): Card => c;

/** An active card again, on the board it was on. */
export const reopen = (c: Card): Card => ({ ...withoutNext(c), status: 'active', completedAt: undefined });

export const archive = (c: Card, endedAs: string): Card => ({ ...withoutNext(c), status: 'archived', endedAs });

/** The same card, active on `today`'s board, with its tray and wake stamps cleared. */
export const toBoard = (c: Card, today: Day): Card => ({
  ...c, status: 'active', boardDay: today, expiringSince: undefined, wakeDay: undefined,
});

/** The card sleeps until `day`, then wakes into the tray. */
export const sleepUntil = (c: Card, day: Day): Card => ({ ...c, status: 'sleeping', wakeDay: day, expiringSince: undefined });

/** He moved the card to a later day (Do different day, or a new date on Upcoming). Claude sees the count. */
export const moveTo = (c: Card, day: Day): Card => ({ ...sleepUntil(c, day), moves: (c.moves ?? 0) + 1 });

/** What a follow up is about: the task's title, or for a follow up card, the task it follows up. */
export const followUpSubject = (c: Card): string => (c.kind === 'task' ? c.title : c.note ?? c.title);

export const aiName = (t: Target | null): string | undefined =>
  t === 'workAi' ? 'Work AI' : t === 'personalAi' ? 'Personal AI' : undefined;

/** Who a card is handed to, for display: the person's name, the AI, or "you" when it is his. */
export const targetName = (t: Target | null, person?: Person): string =>
  person?.name ?? aiName(t) ?? (t === 'person' ? 'a person' : 'you');

/** The action of a delegated card's plan step: a message for a person, a prompt for an AI. */
export const handoffAction = (
  target: Exclude<Target, 'none'>, personName: string | undefined, actionText: string,
): Pick<PlanStep, 'group' | 'actionType' | 'actionText' | 'recipient'> => ({
  group: 'handoff',
  actionType: target === 'person' ? 'message' : 'prompt',
  actionText,
  recipient: personName ?? aiName(target),
});
