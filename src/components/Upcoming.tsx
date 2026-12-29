import { useMemo } from 'react';
import { upcomingCards, useApp } from '../store/app';
import { addDays, prettyDay, shortDay } from '../lib/dates';
import { DatePicker } from './DatePicker';
import { CardHistory } from './History';
import { targetName } from '../lib/cards';
import type { Card, Person } from '../types';

const KIND: Record<Card['kind'], string> = {
  task: 'Next step',
  followup: 'Follow up',
  responseCheck: 'Check for a reply',
};

const handedTo = (c: Card, roster: Person[]): string | null =>
  c.target && c.target !== 'none' ? targetName(c.target, roster.find((p) => p.id === c.personId)) : null;

/** Cards saved for a later day, grouped by the day they come back in the tray. */
export function UpcomingPage() {
  const cards = useApp((s) => s.cards);
  const today = useApp((s) => s.today);
  const roster = useApp((s) => s.settings.roster);
  const move = useApp((s) => s.upcomingMove);
  const bring = useApp((s) => s.upcomingBringToday);
  const drop = useApp((s) => s.upcomingDrop);
  const replied = useApp((s) => s.upcomingReplied);
  const setScreen = useApp((s) => s.setScreen);

  const groups = useMemo(() => {
    const byDay = new Map<string, Card[]>();
    for (const c of upcomingCards({ cards })) {
      const day = c.wakeDay ?? '';
      byDay.set(day, [...(byDay.get(day) ?? []), c]);
    }
    return [...byDay.entries()];
  }, [cards]);

  return (
    <div className="archive-page">
      <h1>Upcoming</h1>
      <p className="lede">Follow ups and next steps saved for a later day. Each one comes back in the tray on its day.</p>

      {groups.length === 0 && <p className="empty">Nothing saved for a later day.</p>}

      {groups.map(([day, list]) => (
        <section key={day}>
          <h2>{day ? prettyDay(day) : 'No day set'}</h2>
          <ul className="archive upcoming">
            {list.map((c) => {
              const who = handedTo(c, roster);
              return (
                <li key={c.id}>
                  <div>
                    <span className="archive-title">{c.title}</span>
                    <span className="hint upcoming-kind">{KIND[c.kind]}{who ? `, ${who}` : ''}</span>
                    <CardHistory card={c} />
                  </div>
                  <DatePicker
                    value={c.wakeDay ?? ''}
                    min={addDays(today, 1)}
                    today={today}
                    onChange={(d) => move(c.id, d)}
                    label={c.wakeDay ? shortDay(c.wakeDay) : 'Pick a day'}
                    ariaLabel={`Day "${c.title}" comes back`}
                  />
                  <button className="link" onClick={() => bring(c.id)}>Bring to today</button>
                  {c.kind !== 'task' && <button className="link" onClick={() => replied(c.id)}>They replied</button>}
                  <button className="link" onClick={() => drop(c.id)}>Drop</button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <button className="link" onClick={() => setScreen('auto')}>Back to today</button>
    </div>
  );
}
