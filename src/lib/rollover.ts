import type { Card, Day } from '../types';

/**
 * The Expiring tray rules (plan.md section 4). Runs every time the app opens on local day D.
 *
 *  1. A card that entered the tray on a day before D is archived.
 *  2. An unfinished card (active or fired) from a board before D enters the tray, stamped with D.
 *  3. A sleeping card whose wake day is D or earlier enters the tray, stamped with D.
 *  Finished cards (done, dropped) from earlier boards are archived so the board starts clean.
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
        changed.push({ ...c, status: 'expiring', expiringSince: d, expiringFrom: 'sleeping' });
      }
      continue;
    }
    if (c.boardDay >= d) continue;

    if (c.status === 'active' || c.status === 'fired') {
      changed.push({ ...c, status: 'expiring', expiringSince: d, expiringFrom: c.status });
    } else if (c.status === 'done' || c.status === 'dropped') {
      changed.push({ ...c, status: 'archived', endedAs: c.status === 'done' ? 'Done' : 'Dropped' });
    }
  }
  return changed;
}
