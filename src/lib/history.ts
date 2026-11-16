import type { Card, Person, Revision, RevisionReason } from '../types';
import { isDelegated } from './rollover';

/** One earlier version of a card's text. */
export interface Version {
  cardId: string; // the card that held this text: the card itself, or an archived ancestor
  title: string;
  note?: string;
  from: number; // when this text became current
  until: number; // when it was replaced
  what: string; // what happened to it
  context?: string; // where an ancestor stood, such as "handed to Work AI"
}

const REASON: Record<RevisionReason, string> = {
  edit: 'Edited',
  chat: 'Rewritten by Claude',
  followUp: 'Set to follow up later',
  tidy: 'Summarized by Claude',
};

/**
 * `next`, with the text of `prev` recorded as a revision when the edit would lose it:
 * the title changed, or an existing note was replaced.
 */
export function keepRevision(prev: Card, next: Card, reason: RevisionReason, at: number): Card {
  const lost = next.title !== prev.title || (!!prev.note && next.note !== prev.note);
  if (!lost) return next;
  const rev: Revision = { title: prev.title, at, reason };
  if (prev.note) rev.note = prev.note;
  return { ...next, revisions: [...(prev.revisions ?? []), rev] };
}

const context = (c: Card, people: Person[]): string | undefined => {
  if (isDelegated(c)) {
    const who =
      c.target === 'workAi' ? 'Work AI'
      : c.target === 'personalAi' ? 'Personal AI'
      : people.find((p) => p.id === c.personId)?.name ?? 'someone';
    return `handed to ${who}`;
  }
  return c.kind === 'task' ? undefined : 'follow up';
};

/**
 * The earlier versions of a card's text, newest first.
 *
 * Two sources, walked from the card back through `parentId`:
 *  - `revisions` on a card: text replaced by an in place edit.
 *  - each ancestor: the card that was archived when this one was made from it.
 *
 * `pool` is every card available for the walk (live cards and archived ancestors). The walk
 * ends at the first ancestor missing from it. A version whose text is still carried by the
 * version after it (as its title or its note) is left out, so a handoff or a follow up that
 * kept the same words adds no entry.
 */
export function cardHistory(card: Card, pool: Card[], people: Person[] = []): Version[] {
  const byId = new Map(pool.map((c) => [c.id, c]));
  const out: Version[] = [];
  const seen = new Set<string>();
  let newer = { title: card.title, note: card.note ?? '' };
  const add = (v: Version) => {
    const text = { title: v.title, note: v.note ?? '' };
    const carried = (text.title === newer.title || text.title === newer.note) && (!text.note || text.note === newer.note);
    if (!carried) out.push(v);
    newer = text;
  };

  let cur: Card | undefined = card;
  let replacedAt: number | null = null; // when the card being visited was replaced by its child
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const revs: Revision[] = cur.revisions ?? [];
    if (replacedAt !== null) {
      const v: Version = {
        cardId: cur.id,
        title: cur.title,
        from: revs.length ? revs[revs.length - 1].at : cur.createdAt,
        until: replacedAt,
        what: cur.endedAs ?? 'Replaced by a new card',
      };
      if (cur.note) v.note = cur.note;
      const ctx = context(cur, people);
      if (ctx) v.context = ctx;
      add(v);
    }
    for (let i = revs.length - 1; i >= 0; i--) {
      const v: Version = {
        cardId: cur.id,
        title: revs[i].title,
        from: i > 0 ? revs[i - 1].at : cur.createdAt,
        until: revs[i].at,
        what: REASON[revs[i].reason] ?? 'Edited',
      };
      if (revs[i].note) v.note = revs[i].note;
      add(v);
    }
    replacedAt = cur.createdAt;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}
