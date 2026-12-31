import { useState } from 'react';
import { useApp, type HandOff } from '../store/app';
import { DatePicker } from './DatePicker';
import { targetName } from '../lib/cards';
import { addDays, shortDay } from '../lib/dates';
import { isDay, landsOn, type NextOption, type When } from '../lib/nextOptions';
import type { Card, Day } from '../types';

/** A day as he reads it on a next step: Now, Today, Tomorrow, or a short date. */
export const whenLabel = (when: When, today: Day) =>
  when === 'now' ? 'Now' : when === 'later' ? 'Today' : when === addDays(today, 1) ? 'Tomorrow' : shortDay(when);

/** The same, inside a sentence: "Added for tomorrow". */
export const whenPhrase = (when: When, today: Day) =>
  whenLabel(when, today).replace(/^(Now|Today|Tomorrow)$/, (w) => w.toLowerCase());

/** The "Hand this off" choice as the store takes it. */
export const handOffFrom = (to: string): HandOff | undefined =>
  to === 'mine' ? undefined
  : to === 'workAi' || to === 'personalAi' ? { target: to }
  : { target: 'person', personId: to };

export function HandOffSelect({ value, onChange }: { value: string; onChange: (to: string) => void }) {
  const roster = useApp((s) => s.settings.roster);
  return (
    <label className="next-to">
      Hand this off
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="mine">Mine</option>
        {roster.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="workAi">Work AI</option>
        <option value="personalAi">Personal AI</option>
      </select>
    </label>
  );
}

/** The suggestions of one finished card, on the dark stage or on a card in the tray. Add takes one and answers them all. */
export function NextOptions({ card, stage = false }: { card: Card; stage?: boolean }) {
  return (
    <ul className={'next-list' + (stage ? ' onink' : '')}>
      {card.next?.options.map((o) => <OptionRow key={o.id} card={card} option={o} stage={stage} />)}
    </ul>
  );
}

function OptionRow({ card, option: o, stage }: { card: Card; option: NextOption; stage: boolean }) {
  const today = useApp((s) => s.today);
  const roster = useApp((s) => s.settings.roster);
  const add = useApp((s) => s.addOption);
  const setDay = useApp((s) => s.setOptionDay);
  const reword = useApp((s) => s.rewordOption);
  const [draft, setDraft] = useState<string | null>(null);

  const ink = stage ? ' onink' : '';
  const when = landsOn(o.when, today, stage);
  const label = whenLabel(when, today);
  const who = o.kind === 'task' && o.target !== 'none' ? targetName(o.target, roster.find((p) => p.id === o.personId)) : null;

  if (draft !== null) {
    const save = () => {
      if (!draft.trim()) return;
      if (draft.trim() !== o.title) reword(card.id, o.id, draft);
      setDraft(null);
    };
    return (
      <li className="rewording">
        <textarea
          autoFocus
          rows={2}
          aria-label="Reword this next step"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') setDraft(null);
          }}
        />
        <div className="row">
          <button className={'btn' + ink} disabled={!draft.trim()} onClick={save}>Save</button>
          <button className={'link' + ink} onClick={() => setDraft(null)}>Cancel</button>
        </div>
      </li>
    );
  }

  return (
    <li>
      <p className="next-title">{o.title}{who && <span>Hand to {who}</span>}</p>
      <div className="row">
        <button className={'link' + ink} aria-label={`Reword "${o.title}"`} onClick={() => setDraft(o.title)}>Reword</button>
        <DatePicker
          value={isDay(when) ? when : when === 'later' ? today : ''}
          min={today}
          today={today}
          onChange={(d) => setDay(card.id, o.id, d)}
          label={label}
          ariaLabel={`Day for "${o.title}": ${label}`}
          className={`btn next-day${ink}`}
        />
        <button className="btn hot" aria-label={`Add "${o.title}"`} onClick={() => void add(card.id, o.id)}>Add</button>
      </div>
    </li>
  );
}

/**
 * What comes next for a finished card in the tray step: Claude thinking, the suggestions, a form to type
 * his own, or a line saying what came of it.
 */
export function NextInTray({ card }: { card: Card }) {
  const today = useApp((s) => s.today);
  const asking = useApp((s) => s.asking.includes(card.id));
  const added = useApp((s) => s.cards.find((c) => c.parentId === card.id && c.createdAt >= (card.completedAt ?? 0)));
  const tidying = useApp((s) => !!added && s.tidying.includes(added.id));
  const dismiss = useApp((s) => s.dismissNext);
  const [typing, setTyping] = useState(false);

  if (!asking && !card.next && !typing) {
    return (
      <p className="tcard-note" role="status">
        {!added ? 'Nothing added.'
          : tidying ? `Claude is shortening it. Added for ${whenPhrase(added.wakeDay ?? 'later', today)}: ${added.title}`
          : `Added for ${whenPhrase(added.wakeDay ?? 'later', today)}: ${added.title}`}
      </p>
    );
  }
  if (typing) return <OwnNextForm card={card} onClose={() => setTyping(false)} />;
  return (
    <>
      {asking && <p className="tcard-note" role="status"><i className="spinner" aria-hidden="true" />Claude is thinking of next steps. Keep going with the rest.</p>}
      <NextOptions card={card} />
      <div className="row">
        <button className="link" onClick={() => setTyping(true)}>Type my own</button>
        <button className="link" onClick={() => dismiss([card.id])}>Nothing more</button>
      </div>
    </>
  );
}

function OwnNextForm({ card, onClose }: { card: Card; onClose: () => void }) {
  const today = useApp((s) => s.today);
  const go = useApp((s) => s.continueCard);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState<Day>(today);
  const [to, setTo] = useState('mine');
  const submit = () => {
    if (!title.trim()) return;
    void go(card.id, title, handOffFrom(to), day > today ? day : 'later');
    onClose();
  };
  return (
    <div className="tcard-form">
      <label htmlFor={'nx' + card.id}>What is the next step on this?</label>
      <input id={'nx' + card.id} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      <div className="row">
        <DatePicker value={day} min={today} today={today} onChange={setDay} label={whenLabel(day > today ? day : 'later', today)} ariaLabel="Day for this next step" className="btn next-day" />
        <HandOffSelect value={to} onChange={setTo} />
      </div>
      <div className="row">
        <button className="btn primary" disabled={!title.trim()} onClick={submit}>Add</button>
        <button className="link" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
