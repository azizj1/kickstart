import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { boardCards, buildCtx, finishedEarlier, morningSets, trayCards, useApp } from '../store/app';
import { Matrix } from './Matrix';
import { DatePicker } from './DatePicker';
import { CopyButton, PersonPicker, TARGETS } from './common';
import { followUpSubject, targetName } from '../lib/cards';
import { CardHistory } from './History';
import { NextInTray } from './NextStep';
import { addDays, prettyDay, shortDay, toDay } from '../lib/dates';
import { formatDuration, RITUAL_BUDGET_MS, RITUAL_TICK_MS } from '../lib/ritualClock';
import { isDelegated, isScheduledStep, trayExits, type TrayExit } from '../lib/rollover';
import { draftCheckIn, shrinkCard } from '../ai/small';
import { explain } from '../ai/client';
import type { Card, Confidence, RitualStep, Target } from '../types';

const STEPS: { id: RitualStep; label: string }[] = [
  { id: 'tray', label: 'Clear the tray' },
  { id: 'dump', label: 'Write them down' },
  { id: 'matrix', label: 'Place them' },
  { id: 'delegate', label: 'Who could do it' },
];

export function Ritual() {
  const step = useApp((s) => s.day.ritualStep);
  const setStep = useApp((s) => s.setRitualStep);
  const cards = useApp((s) => s.cards);
  const today = useApp((s) => s.today);
  const hasPlan = useApp((s) => !!s.day.plan);
  const planning = useApp((s) => s.planning);
  const buildPlan = useApp((s) => s.buildPlan);
  const setScreen = useApp((s) => s.setScreen);

  const board = useMemo(() => boardCards({ cards, today }), [cards, today]);
  const tray = useMemo(() => trayCards({ cards }), [cards]);
  const finished = useMemo(() => finishedEarlier({ cards, today }), [cards, today]);
  const waiting = tray.length + finished.filter((c) => c.next).length;
  const open = board.filter((c) => c.status === 'active');
  const steps = tray.length || finished.length ? STEPS : STEPS.filter((s) => s.id !== 'tray');
  const idx = Math.max(0, steps.findIndex((s) => s.id === step));
  const current = steps[idx].id;

  const unplaced = open.filter((c) => c.x === null).length;
  const unanswered = open.filter((c) => c.target === null).length;
  const blocker =
    open.length === 0 ? 'Write down at least one task first.'
    : unplaced ? `${unplaced} card${unplaced === 1 ? ' is' : 's are'} not on the matrix yet.`
    : unanswered ? `${unanswered} card${unanswered === 1 ? ' needs' : 's need'} a delegation answer.`
    : '';

  return (
    <div className="ritual">
      <div className="ritual-top">
      <ol className="stepper">
        {steps.map((s, i) => (
          <li key={s.id} className={i === idx ? 'on' : i < idx ? 'past' : ''}>
            <button onClick={() => setStep(s.id)}>
              <span className="n">{i + 1}</span>
              {s.label}
              {s.id === 'tray' && waiting > 0 && <span className="count">{waiting}</span>}
            </button>
          </li>
        ))}
      </ol>
      <RitualClock />
      </div>

      <section className="ritual-body">
        {current === 'tray' && <TrayStep tray={tray} finished={finished} />}
        {current === 'dump' && <DumpStep board={board} />}
        {current === 'matrix' && <MatrixStep board={board} />}
        {current === 'delegate' && <DelegateStep board={board} />}
      </section>

      <footer className="ritual-foot">
        {idx > 0 && <button className="btn" onClick={() => setStep(steps[idx - 1].id)}>Back</button>}
        <span className="spacer" />
        {hasPlan && <button className="btn" onClick={() => setScreen('auto')}>Back to the plan</button>}
        {current !== 'delegate' ? (
          <button className="btn primary" onClick={() => setStep(steps[idx + 1].id)}>
            {current === 'tray' && waiting ? 'Leave the rest to expire' : 'Next'}
          </button>
        ) : (
          <>
            {blocker && <span className="hint">{blocker}</span>}
            <button className="btn primary big" disabled={!!blocker || planning} onClick={() => buildPlan()}>
              {planning ? 'Claude is building your plan' : hasPlan ? 'Rebuild my plan' : 'Build my plan'}
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

/** How long the morning ritual is taking, against the 5 minute budget. Starts on the first keystroke or card move. */
function RitualClock() {
  const started = useApp((s) => s.day.ritualStartedAt);
  const ended = useApp((s) => s.day.ritualEndedAt);
  const saved = useApp((s) => s.day.ritualActiveMs);
  const live = useApp((s) => s.ritualClock.activeMs);
  if (!started) return <p className="rclock idle">The clock starts when you do. Aim for under 5m.</p>;
  if (ended && saved === undefined) return null;
  const ms = ended ? saved! : live;
  const over = ms > RITUAL_BUDGET_MS;
  return (
    <p className={'rclock' + (over ? ' over' : '') + (ended ? ' stopped' : '')} aria-live="off">
      <span className="rclock-time">{formatDuration(ms)}</span>
      {ended ? 'ritual time this morning' : over ? 'over the 5m budget' : 'of 5m'}
    </p>
  );
}

/** Runs the ritual clock while the page is visible and pauses it when the page is hidden. Mounted once. */
export function RitualClockDriver() {
  const running = useApp((s) => !!s.day.ritualStartedAt && !s.day.ritualEndedAt);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (!document.hidden) useApp.getState().tickRitualClock();
    };
    const pause = () => useApp.getState().pauseRitualClock();
    const onVisibility = () => (document.hidden ? pause() : tick());
    const id = setInterval(tick, RITUAL_TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pause);
    tick();
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', pause);
    };
  }, [running]);

  return null;
}

/* ---------- Step: write them down ---------- */

const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';

function DumpStep({ board }: { board: Card[] }) {
  const addCards = useApp((s) => s.addCards);
  const removeCard = useApp((s) => s.removeCard);
  const patchCard = useApp((s) => s.patchCard);
  const startClock = useApp((s) => s.startRitualClock);
  const tidying = useApp((s) => s.tidying);
  const tidyErrors = useApp((s) => s.tidyErrors);
  const shorten = useApp((s) => s.shortenTitle);
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  const add = () => {
    if (text.trim()) addCards([text]);
    setText('');
    input.current?.focus();
  };

  // The box grows with what he types, up to a cap, then scrolls.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  // Anything still sitting in the box when he leaves this step counts as a task,
  // so a title typed without pressing Enter is never lost.
  const pending = useRef('');
  pending.current = text;
  useEffect(
    () => () => {
      const left = pending.current.trim();
      if (left) useApp.getState().addCards([left]);
    },
    [],
  );

  return (
    <div className="dump">
      <h1>What do you NOT want to do today?</h1>
      <p className="lede">Things you should do and don't want to. One task at a time, with as much background as you like. Claude turns a long one into a short title and keeps the rest as context.</p>
      <div className="dump-box">
        <textarea
          ref={input}
          autoFocus
          rows={1}
          className="dump-input"
          placeholder="Reply to the reorg thread"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            startClock();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              add();
            }
          }}
        />
        <div className="dump-actions">
          <span className="hint">Enter for a new line. {MOD_KEY}+Enter to add.</span>
          <button className="btn" disabled={!text.trim()} onClick={add}>Add</button>
        </div>
      </div>
      <ul className="dump-list">
        {board.filter((c) => c.status === 'active').map((c) => tidying.includes(c.id) ? (
          <li key={c.id} className="tidying" aria-busy="true">
            <span className="spinner" aria-hidden="true" />
            <div className="dump-row">
              <span className="dump-raw">{c.title}</span>
              <span className="dump-context">Claude is writing a short title and moving the details into context</span>
            </div>
          </li>
        ) : (
          <li key={c.id}>
            <div className="dump-row">
              <textarea
                key={c.title}
                rows={1}
                className="dump-title"
                defaultValue={c.title}
                onBlur={(e) => {
                  const title = e.target.value.trim();
                  if (title && title !== c.title) patchCard(c.id, { title });
                }}
                aria-label="Task title"
              />
              {c.context && <span className="dump-context">{c.context}</span>}
              {tidyErrors[c.id] && (
                <span className="dump-failed" role="alert">
                  Could not shorten this title. {tidyErrors[c.id]}{' '}
                  <button className="link" onClick={() => void shorten(c.id)}>Try again</button>
                </span>
              )}
            </div>
            {c.generation > 0 && <span className="tag">smaller rewrite</span>}
            {c.kind !== 'task' && <span className="tag">follow up</span>}
            <button className="x" onClick={() => removeCard(c.id)} aria-label={`Remove ${c.title}`}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Step: place them ---------- */

function MatrixStep({ board }: { board: Card[] }) {
  const patchCard = useApp((s) => s.patchCard);
  const tidying = useApp((s) => s.tidying);
  return (
    <div className="matrix-step">
      <div className="step-head">
        <h1>How much do you hate doing it, and how much does it matter?</h1>
        <p className="lede">Drag each card onto the board. Go with your gut; a few seconds per card.</p>
      </div>
      <Matrix cards={board.filter((c) => c.status === 'active')} onPlace={(id, x, y) => patchCard(id, { x, y })} showDock busyIds={tidying} />
    </div>
  );
}

/* ---------- Step: who could do it ---------- */

function DelegateStep({ board }: { board: Card[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const open = board.filter((c) => c.status === 'active');
  const sorted = [...open].sort((a, b) => (b.y ?? -1) - (a.y ?? -1));
  return (
    <div className="delegate">
      <div className="delegate-list">
        <h1>How could you hand each one off?</h1>
        <p className="lede">Most important first. One tap each; say how only when someone else could do it.</p>
        {sorted.map((c) => (
          <DelegateRow key={c.id} card={c} onHover={setHover} />
        ))}
      </div>
      <aside className="delegate-board">
        <Matrix cards={open} highlightId={hover} />
      </aside>
    </div>
  );
}

function DelegateRow({ card, onHover }: { card: Card; onHover: (id: string | null) => void }) {
  const setDelegation = useApp((s) => s.setDelegation);
  const patchCard = useApp((s) => s.patchCard);
  const tidying = useApp((s) => s.tidying.includes(card.id));
  const delegatable = card.target !== null && card.target !== 'none';
  return (
    <div className={'drow' + (card.target === null ? ' todo' : '')} onMouseEnter={() => onHover(card.id)} onMouseLeave={() => onHover(null)}>
      <p className="drow-title">{card.title}</p>
      <div className="seg" role="group" aria-label="Who could do it">
        {TARGETS.map((t) => (
          <button key={t.id} className={card.target === t.id ? 'on' : ''} onClick={() => setDelegation(card.id, t.id, card.personId)}>
            {t.label}
          </button>
        ))}
      </div>
      {card.target === 'person' && <PersonPicker value={card.personId} onPick={(id) => setDelegation(card.id, 'person', id)} />}
      <textarea
        key={(card.context ?? '') + tidying}
        rows={Math.min(6, Math.max(1, Math.ceil((card.context ?? '').length / 90)))}
        className="drow-context"
        disabled={tidying}
        placeholder={tidying ? 'Claude is summarizing this card into a title and context' : 'Context for Claude (optional)'}
        aria-label={`Context for Claude about ${card.title}`}
        aria-busy={tidying}
        defaultValue={card.context ?? ''}
        onBlur={(e) => e.target.value.trim() !== (card.context ?? '') && patchCard(card.id, { context: e.target.value.trim() || undefined })}
      />
      {delegatable && (
        <div className="drow-more">
          <input
            placeholder="How? One line"
            defaultValue={card.how ?? ''}
            onBlur={(e) => e.target.value !== (card.how ?? '') && patchCard(card.id, { how: e.target.value })}
          />
          <div className="seg small" role="group" aria-label="Confidence it lands">
            <span className="seg-label">Will it land?</span>
            {(['low', 'medium', 'high'] as Confidence[]).map((c) => (
              <button key={c} className={card.confidence === c ? 'on' : ''} onClick={() => patchCard(card.id, { confidence: c })}>
                {c[0].toUpperCase() + c.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Step: clear the tray ---------- */

function TrayStep({ tray, finished }: { tray: Card[]; finished: Card[] }) {
  const today = useApp((s) => s.today);
  const dismiss = useApp((s) => s.dismissNext);
  // Finished leftovers stay in their place, so their next steps open where he pressed Done.
  const leftovers = [...tray, ...finished.filter((c) => c.expiringSince === today)].sort((a, b) => a.createdAt - b.createdAt);
  // The sets that were waiting when the step opened. An answered one stays, to say what came of it.
  const [setIds] = useState(() => morningSets(useApp.getState()).map((c) => c.id));
  const sets = setIds.map((id) => finished.find((c) => c.id === id)).filter((c): c is Card => !!c);
  const waiting = sets.filter((c) => c.next).map((c) => c.id);
  return (
    <div className="tray">
      {(leftovers.length > 0 || sets.length === 0) && (
        <>
          <h1>Left over from last time</h1>
          <p className="lede">
            Anything you leave here is archived the next day you open Kickstart. To keep a task that is yours, rewrite it smaller.
          </p>
          {tray.length === 0 && !finished.some((c) => c.next) && <p className="empty">The tray is clear. On to today.</p>}
          {leftovers.map((c) => c.status === 'done' ? <FinishedCard key={c.id} card={c} /> : <TrayCard key={c.id} card={c} />)}
        </>
      )}
      {sets.length > 0 && (
        <>
          <h1 className={leftovers.length ? 'tray-second' : undefined}>Next steps from what you finished</h1>
          <p className="lede">These show once. Any you leave are gone the next day you open Kickstart.</p>
          {sets.map((c) => <FinishedCard key={c.id} card={c} />)}
          {waiting.length > 1 && <div className="row"><button className="link" onClick={() => dismiss(waiting)}>Dismiss all</button></div>}
        </>
      )}
    </div>
  );
}

/** A finished card in the tray step, with what could come next. */
function FinishedCard({ card }: { card: Card }) {
  const today = useApp((s) => s.today);
  const on = card.completedAt ? toDay(new Date(card.completedAt)) : today;
  return (
    <div className="tcard finished">
      <p className="tcard-kicker">Done: {followUpSubject(card)}{on < today && `. Finished ${prettyDay(on)}`}</p>
      <NextInTray card={card} />
    </div>
  );
}

type TrayForm = 'keepSmaller' | 'handOff';

/** A card left over from an earlier day, with the exits `trayExits` gives it. */
function TrayCard({ card }: { card: Card }) {
  const finish = useApp((s) => s.trayFinish);
  const keepAsIs = useApp((s) => s.trayKeepAsIs);
  const [form, setForm] = useState<TrayForm | null>(null);
  const follow = useFollowUp(card);
  const close = () => setForm(null);

  const kicker =
    card.kind === 'responseCheck' ? `Did ${follow.who} respond?`
    : card.kind === 'followup' ? `Follow up with ${follow.who} is due`
    : isScheduledStep(card) ? 'A next step you saved for today'
    : isDelegated(card) ? `You handed this to ${follow.who}`
    : null;

  const button = (exit: TrayExit, label: string) => {
    if (exit === 'followUp') return <Fragment key={exit}>{follow.control(label)}</Fragment>;
    const onClick =
      exit === 'done' ? () => finish(card.id, 'done')
      : exit === 'drop' ? () => finish(card.id, 'dropped')
      : exit === 'keepAsIs' ? () => keepAsIs(card.id)
      : () => setForm(exit);
    return <button key={exit} className="btn" onClick={onClick}>{label}</button>;
  };

  return (
    <div className="tcard">
      {kicker && <p className="tcard-kicker">{kicker}</p>}
      <p className="tcard-title">{followUpSubject(card)}</p>
      {card.kind === 'task' && card.generation > 0 && <p className="hint">Already rewritten {card.generation === 1 ? 'once' : `${card.generation} times`}.</p>}
      <CardHistory card={card} />
      {form === null && (
        <>
          <div className="row">{trayExits(card, Date.now()).map(({ exit, label }) => button(exit, label))}</div>
          {follow.form}
        </>
      )}
      {form === 'keepSmaller' && <KeepSmallerForm card={card} onCancel={close} />}
      {form === 'handOff' && <HandOffForm card={card} onCancel={close} />}
    </div>
  );
}

/** Keep a task by rewriting it smaller, sized to finish today. */
function KeepSmallerForm({ card, onCancel }: { card: Card; onCancel: () => void }) {
  const keep = useApp((s) => s.trayKeep);
  const [smaller, setSmaller] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const shrink = async () => {
    setBusy(true);
    setErr('');
    try {
      setSmaller(await shrinkCard(buildCtx(useApp.getState()), card));
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tcard-form">
      <label htmlFor={'sm' + card.id}>What is a smaller version you can finish today?</label>
      <input id={'sm' + card.id} autoFocus value={smaller} onChange={(e) => setSmaller(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && keep(card.id, smaller)} />
      <div className="row">
        <button className="btn primary" disabled={!smaller.trim()} onClick={() => keep(card.id, smaller)}>Keep this version</button>
        <button className="btn" disabled={busy} onClick={shrink}>{busy ? 'Thinking' : 'Shrink it for me'}</button>
        <button className="link" onClick={onCancel}>Cancel</button>
      </div>
      {err && <p className="inline-error">{err}</p>}
    </div>
  );
}

/** Give a task to a person or an AI; it moves to today's board as a handoff. */
function HandOffForm({ card, onCancel }: { card: Card; onCancel: () => void }) {
  const handOff = useApp((s) => s.trayHandOff);
  const [target, setTarget] = useState<Exclude<Target, 'none'>>('person');
  const [personId, setPersonId] = useState<string | undefined>(card.personId);
  return (
    <div className="tcard-form">
      <div className="seg" role="group" aria-label="Hand it to">
        {TARGETS.filter((t) => t.id !== 'none').map((t) => (
          <button key={t.id} className={target === t.id ? 'on' : ''} onClick={() => setTarget(t.id as Exclude<Target, 'none'>)}>{t.label}</button>
        ))}
      </div>
      {target === 'person' && <PersonPicker value={personId} onPick={setPersonId} />}
      <div className="row">
        <button className="btn primary" disabled={target === 'person' && !personId} onClick={() => handOff(card.id, target, personId)}>Move to today</button>
        <button className="link" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/**
 * The Follow up [date] control for a delegated card or a due follow up: a follow up card today, or a
 * check in on a later day with a send later message to schedule now. `control` sits in the card's
 * row of exits; `form` goes below it.
 */
function useFollowUp(card: Card) {
  const today = useApp((s) => s.today);
  const person = useApp((s) => s.settings.roster.find((p) => p.id === card.personId));
  const followToday = useApp((s) => s.trayFollowUpToday);
  const followLater = useApp((s) => s.trayFollowUpLater);
  const [date, setDate] = useState(today);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const who = targetName(card.target, person);
  const later = date > today;
  const dateLabel = date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : shortDay(date);
  const template = `Hi${person ? ' ' + person.name.split(' ')[0] : ''}, checking in on this: ${followUpSubject(card)}. Where does it stand?`;

  const draftIt = async () => {
    setBusy(true);
    setErr('');
    try {
      setDraft(await draftCheckIn(buildCtx(useApp.getState()), card, date));
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const control = (label: string) => (
    <span className="follow">
      <button className="btn" onClick={() => !later && followToday(card.id)} disabled={later}>{label}</button>
      <DatePicker value={date} min={today} today={today} onChange={setDate} label={dateLabel} ariaLabel="Pick the follow up day" className="datechip" />
    </span>
  );

  const form = later ? (
    <div className="tcard-form sendlater">
      <p>
        Schedule a send later message to {who} now, for {shortDay(date)} or the day before. Then you don't have to remember.
      </p>
      <textarea rows={3} value={draft || template} onChange={(e) => setDraft(e.target.value)} />
      <div className="row">
        <CopyButton text={draft || template} label="Copy message" className="btn" />
        <button className="btn" disabled={busy} onClick={draftIt}>{busy ? 'Drafting' : 'Draft it with Claude'}</button>
      </div>
      {err && <p className="inline-error">{err}</p>}
      <div className="row">
        <button className="btn primary" onClick={() => followLater(card.id, date, true)}>Scheduled it</button>
        <button className="btn" onClick={() => followLater(card.id, date, false)}>Just remind me {dateLabel}</button>
      </div>
      <p className="hint">
        "Scheduled it" brings this back the day after, asking whether they responded.
      </p>
    </div>
  ) : null;

  return { who, control, form };
}
