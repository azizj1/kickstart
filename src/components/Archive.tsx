import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/app';
import { prettyDay } from '../lib/dates';
import { CardHistory } from './History';
import type { Card } from '../types';

/** What became of an archived card, as far as its fields can tell. */
const fate = (c: Card): string =>
  c.endedAs ?? (c.completedAt ? 'Done' : 'Archived');

/** Every card that has left the board: finished, dropped, rewritten, or expired. Grouped by the day it was on the board. */
export function ArchivePage() {
  const loadArchived = useApp((s) => s.loadArchived);
  const restore = useApp((s) => s.restoreCard);
  const setScreen = useApp((s) => s.setScreen);
  const liveCards = useApp((s) => s.cards);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    loadArchived().then(setCards).catch(() => setFailed(true));
  }, [loadArchived]);

  const pool = useMemo(() => [...liveCards, ...(cards ?? [])], [liveCards, cards]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byDay = new Map<string, Card[]>();
    for (const c of cards ?? []) {
      if (q && !c.title.toLowerCase().includes(q)) continue;
      byDay.set(c.boardDay, [...(byDay.get(c.boardDay) ?? []), c]);
    }
    return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [cards, query]);

  return (
    <div className="archive-page">
      <h1>Archive</h1>
      <p className="lede">Cards that left the board: finished, dropped, rewritten smaller, or expired in the tray. Restore one to put it back on today's board.</p>

      {failed && <p className="inline-error">Could not load the archive. Check your connection and reopen this page.</p>}
      {cards === null && !failed && <p className="empty">Loading the archive</p>}
      {cards !== null && cards.length === 0 && <p className="empty">Nothing here yet. Cards arrive the day after they leave the board.</p>}

      {cards !== null && cards.length > 0 && (
        <>
          <input className="archive-search" placeholder="Search archived cards" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search archived cards" />
          {groups.length === 0 && <p className="empty">No archived card matches "{query}".</p>}
          {groups.map(([day, list]) => (
            <section key={day}>
              <h2>{prettyDay(day)}</h2>
              <ul className="archive">
                {list.sort((a, b) => a.createdAt - b.createdAt).map((c) => (
                  <li key={c.id}>
                    <div>
                      <span className="archive-title">{c.title}</span>
                      <CardHistory card={c} pool={pool} />
                    </div>
                    <span className="hint">{fate(c)}</span>
                    <button
                      className="link"
                      onClick={() => {
                        restore(c);
                        setCards((all) => (all ?? []).filter((x) => x.id !== c.id));
                      }}
                    >
                      Restore to today
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <button className="link" onClick={() => setScreen('auto')}>Back to today</button>
        </>
      )}
    </div>
  );
}
