import { useMemo } from 'react';
import { useApp } from '../store/app';
import { cardHistory } from '../lib/history';
import { shortDay, toDay } from '../lib/dates';
import type { Card } from '../types';

const dayOf = (t: number) => shortDay(toDay(new Date(t)));

/**
 * The earlier versions of a card's text, behind one quiet "History" control.
 * Renders nothing for a card with no earlier versions.
 * `pool` is the set of cards to search for ancestors; it defaults to the live cards and their loaded ancestors.
 */
export function CardHistory({ card, pool }: { card: Card; pool?: Card[] }) {
  const cards = useApp((s) => s.cards);
  const ancestors = useApp((s) => s.ancestors);
  const roster = useApp((s) => s.settings.roster);
  const versions = useMemo(
    () => cardHistory(card, pool ?? [...cards, ...ancestors], roster),
    [card, pool, cards, ancestors, roster],
  );
  if (versions.length === 0) return null;

  return (
    <details className="history">
      <summary>History</summary>
      <ol>
        {versions.map((v) => {
          const from = dayOf(v.from);
          const until = dayOf(v.until);
          return (
            <li key={v.cardId + v.until}>
              <span className="history-text">{v.title}</span>
              {v.note && v.note !== v.title && <span className="history-text">{v.note}</span>}
              <span className="history-when">
                {from === until ? from : `${from} to ${until}`}. {v.what}{v.context ? `, ${v.context}` : ''}.
              </span>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
