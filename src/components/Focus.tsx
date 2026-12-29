import { useEffect, useMemo, useRef, useState } from 'react';
import { boardCards, currentStep, stepOpen, timerRunning, useApp, type HandOff } from '../store/app';
import { Matrix } from './Matrix';
import { DatePicker } from './DatePicker';
import { AskPopover } from './AskPopover';
import { CopyButton, copyText } from './common';
import { CardHistory } from './History';
import { fmt, timerValue, useNow } from './Timer';
import { formatDuration, RITUAL_BUDGET_MS } from '../lib/ritualClock';
import { truncateQuote } from '../lib/chatRef';
import { addDays, shortDay } from '../lib/dates';
import { aiName, targetName } from '../lib/cards';
import { canShorten } from '../ai/small';
import { isDay, type NextOption, type When } from '../lib/nextOptions';
import type { Card, Day, PlanStep, StepGroup } from '../types';

const GROUP: Record<StepGroup, string> = {
  handoff: 'Hand off',
  hard_start: 'The hard one',
  momentum: 'Keep moving',
  low_importance: 'Low importance',
};

export function Focus() {
  const [tab, setTab] = useState<'plan' | 'board' | 'chat'>('plan');
  const chatBusy = useApp((s) => s.chatBusy);
  useEffect(() => {
    if (chatBusy) setTab('chat');
  }, [chatBusy]);

  return (
    <div className="focus">
      <Stage />
      <aside className="side">
        <div className="side-tabs" role="tablist">
          {(['plan', 'board', 'chat'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {t === 'plan' ? 'Plan' : t === 'board' ? 'Board' : 'Chat'}
            </button>
          ))}
        </div>
        {tab === 'plan' && <PlanList />}
        {tab === 'board' && <BoardTab />}
        {tab === 'chat' && <Chat />}
      </aside>
      <AskPopover />
    </div>
  );
}

/* ---------- The stage: one step, one button ---------- */

function Stage() {
  const cards = useApp((s) => s.cards);
  const day = useApp((s) => s.day);
  const flash = useApp((s) => s.flash);
  const peekId = useApp((s) => s.peekId);
  const setPeek = useApp((s) => s.setPeek);
  const now = useMemo(() => currentStep({ day, cards }), [day, cards]);
  const plan = day.plan!;
  const total = plan.steps.length;
  const settled = plan.steps.filter((st) => !stepOpen(st, cards)).length;

  // A step picked from the plan list takes over the stage until he acts on it or goes back.
  const peeked = peekId ? plan.steps.find((st) => st.cardId === peekId) : undefined;
  const step = peeked ?? now;
  const card = step && cards.find((c) => c.id === step.cardId);

  // Going to a step counts down 10 seconds, then starts its 5 minutes.
  const stepShown = useApp((s) => s.stepShown);
  const continuing = useApp((s) => s.continuing);
  const offer = useApp((s) => s.offer);
  const drafting = useApp((s) => s.drafting);
  const tidying = useApp((s) => s.tidying);
  const tidyErrors = useApp((s) => s.tidyErrors);
  const shorten = useApp((s) => s.shortenTitle);
  const shownId = card?.id;
  const shownStatus = card?.status;
  const shownTidying = !!shownId && tidying.includes(shownId);
  useEffect(() => {
    if (shownId) stepShown(shownId);
  }, [shownId, shownStatus, offer, continuing, drafting, shownTidying, stepShown]);

  // After Done, the suggested next steps hold the stage until he adds one, types his own, or moves on.
  const offered = offer ? cards.find((c) => c.id === offer.cardId) : undefined;
  if (offer && offered) return <NextOffer card={offered} options={offer.options} />;
  const finished = continuing ? cards.find((c) => c.id === continuing) : undefined;
  if (finished) return <ContinueForm card={finished} />;

  if (!step || !card) return <AllClear />;

  const peeking = !!peeked && peeked.cardId !== now?.cardId;
  const position = plan.steps.findIndex((st) => st.cardId === step.cardId) + 1;

  return (
    <section className="stage" key={step.cardId + (flash[step.cardId] ?? '')} data-card-id={card.id}>
      <AddedNote />
      <div className="progress" aria-label={`Step ${position} of ${total}`}>
        <span className="progress-count">{peeking ? `Step ${position} of ${total}` : `${settled + 1} of ${total}`}</span>
        <span className="progress-bar"><i style={{ width: `${(settled / total) * 100}%` }} /></span>
        <span className="progress-group">{GROUP[step.group]}</span>
        {peeking && (
          <button className="link onink back-now" onClick={() => setPeek(null)}>
            {now ? 'Back to the current step' : 'Close'}
          </button>
        )}
      </div>
      <h1 className={'stage-title' + (flash[step.cardId] ? ' flash-text' : '') + (shownTidying ? ' tidying' : '')} data-card-field="title" aria-busy={shownTidying}>{card.title}</h1>
      <p className="stage-why" data-card-field="why">{step.why}</p>
      <div className="title-tools">
        <CardHistory card={card} />
        {!shownTidying && canShorten(card) && <button className="link onink" onClick={() => void shorten(card.id)}>Shorten title</button>}
      </div>
      {!shownTidying && tidyErrors[card.id] && canShorten(card) && <p className="inline-error" role="alert">Could not shorten this title. {tidyErrors[card.id]}</p>}
      {shownTidying
        ? <p className="settled-state" aria-busy="true">Claude is shortening this step into a title and context</p>
        : drafting === card.id
        ? <DraftingAction card={card} />
        : card.status === 'active' ? <StepAction key={card.id} step={step} card={card} /> : <SettledAction step={step} card={card} />}
    </section>
  );
}

/** A day as he reads it on a next step: Now, Today, Tomorrow, or a short date. */
const whenLabel = (when: When, today: Day) =>
  when === 'now' ? 'Now' : when === 'later' ? 'Today' : when === addDays(today, 1) ? 'Tomorrow' : shortDay(when);

/** What could come next after the card he just finished. One click on Add takes a suggestion on the day shown. */
function NextOffer({ card, options }: { card: Card; options: NextOption[] | null }) {
  const today = useApp((s) => s.today);
  const roster = useApp((s) => s.settings.roster);
  const add = useApp((s) => s.addOption);
  const setDay = useApp((s) => s.setOptionDay);
  const typeOwn = useApp((s) => s.startContinue);
  const close = useApp((s) => s.closeOffer);
  return (
    <section className="stage next-step" aria-busy={!options}>
      <p className="next-done">Done: {card.title}</p>
      {options ? (
        <>
          <h1 className="stage-title">{options.length > 1 ? 'Pick a next step' : 'Add this next step?'}</h1>
          <ul className="next-list">
            {options.map((o) => {
              const label = whenLabel(o.when, today);
              const who = o.kind === 'task' && o.target !== 'none' ? targetName(o.target, roster.find((p) => p.id === o.personId)) : null;
              return (
                <li key={o.id}>
                  <p className="next-title">{o.title}{who && <span>Hand to {who}</span>}</p>
                  <div className="row">
                    <DatePicker
                      value={o.when === 'now' ? '' : o.when === 'later' ? today : o.when}
                      min={today}
                      today={today}
                      onChange={(d) => setDay(o.id, d)}
                      label={label}
                      ariaLabel={`Day for "${o.title}": ${label}`}
                      className="btn onink next-day"
                    />
                    <button className="btn hot" aria-label={`Add "${o.title}"`} onClick={() => void add(o.id)}>Add</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="first-step drafting" role="status">
          <i className="spinner onink" aria-hidden="true" />Claude is thinking of next steps
        </p>
      )}
      <div className="stage-foot">
        <button className="link onink" onClick={() => typeOwn(card.id)}>Type my own</button>
        <button className="link onink" onClick={close}>Nothing more</button>
      </div>
    </section>
  );
}

/** Says what was just added, with Undo, until he starts or finishes something. */
function AddedNote() {
  const added = useApp((s) => s.added);
  const today = useApp((s) => s.today);
  const undo = useApp((s) => s.undoAdded);
  if (!added) return null;
  return (
    <p className="added-note" role="status">
      <span>Added for {whenLabel(added.when, today).replace(/^(Now|Today|Tomorrow)$/, (w) => w.toLowerCase())}: {added.title}</span>
      <button className="link onink" onClick={undo}>Undo</button>
    </p>
  );
}

/**
 * The next small step toward the same bigger task, typed right after finishing a card ("Type my own").
 * The new card descends from the finished one. It is his own 5 minute step unless he hands it off,
 * and it shows now, later today, or in the tray on a day he picks.
 */
function ContinueForm({ card }: { card: Card }) {
  const today = useApp((s) => s.today);
  const roster = useApp((s) => s.settings.roster);
  const go = useApp((s) => s.continueCard);
  const cancel = useApp((s) => s.cancelContinue);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState<When>('now');
  const [to, setTo] = useState('mine');
  const tomorrow = addDays(today, 1);
  const picked = isDay(when) && when !== tomorrow;

  const handOff: HandOff | undefined =
    to === 'mine' ? undefined
    : to === 'workAi' || to === 'personalAi' ? { target: to }
    : { target: 'person', personId: to };

  const submit = () => {
    if (title.trim()) void go(card.id, title, handOff, when);
  };

  return (
    <section className="stage next-step">
      <p className="next-done">Done: {card.title}</p>
      <label className="stage-title" htmlFor="next-title">What is the next step on this?</label>
      <input id="next-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      <div className="row">
        <button className="btn hot big" disabled={!title.trim()} onClick={submit}>
          {when === 'now' ? 'Go' : when === 'later' ? 'Add for later today' : `Save for ${when === tomorrow ? 'tomorrow' : shortDay(when)}`}
        </button>
      </div>
      <div className="next-options">
        <div className="seg onink" role="group" aria-label="When">
          <span className="seg-label">When</span>
          <button className={when === 'now' ? 'on' : ''} onClick={() => setWhen('now')}>Now</button>
          <button className={when === 'later' ? 'on' : ''} onClick={() => setWhen('later')}>Later today</button>
          <button className={when === tomorrow ? 'on' : ''} onClick={() => setWhen(tomorrow)}>Tomorrow</button>
          <DatePicker
            value={picked ? when : ''}
            min={tomorrow}
            today={today}
            onChange={setWhen}
            label={picked ? shortDay(when) : 'Pick a date'}
            ariaLabel="Pick a date"
            className={picked ? 'on' : ''}
            icon={false}
          />
        </div>
        <label className="next-to">
          Hand this off
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="mine">Mine</option>
            {roster.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="workAi">Work AI</option>
            <option value="personalAi">Personal AI</option>
          </select>
        </label>
      </div>
      {isDay(when) && (
        <p className="stage-why">It leaves today's plan and comes back in the tray that morning, ready to add.</p>
      )}
      <div className="stage-foot">
        <button className="link onink" onClick={cancel}>Nothing more, it is finished</button>
      </div>
    </section>
  );
}

/** Starts the 5 minutes, or shows the 10 second ready count (click to hold off). */
function StartTimer({ card, hot }: { card: Card; hot: boolean }) {
  const timer = useApp((s) => s.timer);
  const start = useApp((s) => s.startTimer);
  const stop = useApp((s) => s.timerStop);
  const ready = timer?.cardId === card.id && timer.mode === 'ready' ? timer : null;
  const now = useNow(!!ready);
  const className = hot ? 'btn hot big' : 'btn onink big';
  return ready
    ? <button className={className} onClick={stop} title="Click to hold off">5 minutes start in {Math.ceil(timerValue(ready, now))}</button>
    : <button className={className} onClick={() => start(card.id)}>Start 5 minutes</button>;
}

/**
 * The running 5 minutes and its choices. `solo` is the full clock on a step he does himself;
 * otherwise it is the compact strip above a handoff draft.
 */
function RunningClock({ step, card, solo }: { step: PlanStep; card: Card; solo: boolean }) {
  const timer = useApp((s) => s.timer)!;
  const keepGoing = useApp((s) => s.timerKeepGoing);
  const stop = useApp((s) => s.timerStop);
  const finish = useApp((s) => s.finishStep);
  const sendChat = useApp((s) => s.sendChat);
  const now = useNow(true);
  const rang = timer.mode === 'rang';

  const note =
    rang ? 'Five minutes in. You started, which was the hard part.'
    : timer.mode === 'up' ? 'Past five minutes. No clock to beat now.'
    : !solo ? 'Five minutes to get this one out the door.'
    : step.actionText !== card.title ? step.actionText
    : 'Five minutes on this one.';

  const stopHere = () => {
    stop();
    void sendChat(
      `I worked on "${card.title}" (id ${card.id}) for 5 minutes and stopped. Shrink what remains: retitle the card to the next small piece and rewrite its first step. Ask me one short question first if you need to know how far I got.`,
      `Stopped "${card.title}" after 5 minutes. Shrink what remains.`,
    );
  };

  return (
    <div className={'timer' + (rang ? ' rang' : '') + (solo ? '' : ' compact')}>
      <p className="clock">{rang ? '0:00' : (timer.mode === 'up' ? '+' : '') + fmt(timerValue(timer, now))}</p>
      <p className="timer-note">{note}</p>
      <div className="row">
        {rang && <button className="btn hot big" onClick={keepGoing}>Keep going</button>}
        {solo && !rang && <button className="btn hot big" onClick={() => finish(card.id, 'done')}>Done</button>}
        {solo && rang ? (
          <>
            <button className="btn onink big" onClick={stopHere}>Stop here</button>
            <button className="btn onink big" onClick={() => finish(card.id, 'done')}>It's done</button>
          </>
        ) : (
          <button className="btn onink big" onClick={stop}>Stop the timer</button>
        )}
      </div>
    </div>
  );
}

/**
 * The action for an open step, by kind:
 *
 *   handoff   draft box; Copy, Done, Start 5 minutes (the clock runs as a strip above)
 *   timer     first step text; Start 5 minutes, Already done
 *   verdict   Claude's call; Drop it or Let it wait, Start 5 minutes
 *
 * While the 5 minutes run on a timer or verdict step, the clock replaces all of it.
 */
/** The slot the ready action will fill, with a spinner while Claude writes it. */
function DraftingAction({ card }: { card: Card }) {
  const roster = useApp((s) => s.settings.roster);
  const person = roster.find((p) => p.id === card.personId);
  const label = card.target === 'none' ? 'First 5 minutes'
    : card.target === 'person' ? `Message for ${person?.name ?? 'them'}`
    : `Prompt for ${aiName(card.target)}`;
  const doing = card.target === 'none' ? 'Claude is writing the first step'
    : card.target === 'person' ? 'Claude is writing the message'
    : 'Claude is writing the prompt';
  return (
    <div className="action" aria-busy="true">
      <p className="first-step drafting">
        <span>{label}</span>
        <i className="spinner onink" aria-hidden="true" />{doing}
      </p>
    </div>
  );
}

function StepAction({ step, card }: { step: PlanStep; card: Card }) {
  const finish = useApp((s) => s.finishStep);
  const moveToDay = useApp((s) => s.moveToDay);
  const today = useApp((s) => s.today);
  const editText = useApp((s) => s.editStepText);
  const copied = useApp((s) => s.copiedStep);
  const running = useApp((s) => timerRunning(s, card.id));
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const [copiedOnce, setCopiedOnce] = useState(false);

  const kind = step.actionType === 'message' || step.actionType === 'prompt' ? 'handoff' : step.actionType === 'none' ? 'verdict' : 'timer';
  const tomorrow = addDays(today, 1);
  const otherDay = (label: string, className: string) => (
    <DatePicker value="" min={tomorrow} today={today} onChange={(d) => moveToDay(card.id, d)} label={label} ariaLabel="Pick the day to do this" className={className} icon={false} />
  );

  if (running && kind !== 'handoff') {
    return <div className="action"><div className="row"><RunningClock step={step} card={card} solo /></div></div>;
  }

  const copy = async () => {
    if (await copyText(draftRef.current?.value ?? step.actionText)) {
      setCopiedOnce(true);
      copied(card.id);
    }
  };

  return (
    <>
      <div className="action">
        {kind === 'handoff' && (
          <>
            {running && <RunningClock step={step} card={card} solo={false} />}
            <label htmlFor="draft">
              {step.actionType === 'message' ? `Message for ${step.recipient || 'them'}` : `Prompt for ${step.recipient || 'your AI'}`}
            </label>
            <textarea ref={draftRef} id="draft" data-card-field="action" key={step.actionText} defaultValue={step.actionText} rows={draftRows(step.actionText)}
              onBlur={(e) => e.target.value !== step.actionText && editText(card.id, e.target.value)} />
            <div className="row">
              <button className="btn hot big" onClick={copy}>
                {copiedOnce ? 'Copy again' : step.actionType === 'message' ? 'Copy message' : 'Copy prompt'}
              </button>
              <button className="btn onink big" onClick={() => finish(card.id, 'done')}>Done</button>
              {!running && <StartTimer card={card} hot={false} />}
            </div>
          </>
        )}

        {kind === 'timer' && (
          <>
            {step.actionText !== card.title && <p className="first-step" data-card-field="action"><span>First 5 minutes</span>{step.actionText}</p>}
            <div className="row">
              <StartTimer card={card} hot />
              <button className="btn onink big" onClick={() => finish(card.id, 'done')}>Already done</button>
            </div>
          </>
        )}

        {kind === 'verdict' && (
          <>
            <p className="first-step">
              <span>Claude's call</span>
              {step.verdict === 'drop' ? 'Drop it.' : step.verdict === 'delegate' ? 'Hand it to someone.' : 'Let it wait.'}
            </p>
            <div className="row">
              {step.verdict === 'drop'
                ? <button className="btn hot big" onClick={() => finish(card.id, 'dropped')}>Drop it</button>
                : otherDay('Let it wait', 'btn hot big')}
              <StartTimer card={card} hot={false} />
            </div>
          </>
        )}
      </div>

      <div className="stage-foot">
        {kind !== 'verdict' && otherDay('Do different day', 'link onink')}
        {step.verdict !== 'drop' && <button className="link onink" onClick={() => finish(card.id, 'dropped')}>Drop it</button>}
      </div>
    </>
  );
}

const draftRows = (text: string) => Math.min(14, Math.max(4, Math.ceil(text.length / 70) + text.split('\n').length));

/** A step looked at from the plan list after it was finished or dropped. */
function SettledAction({ step, card }: { step: PlanStep; card: Card }) {
  const reopen = useApp((s) => s.reopenCard);
  const next = useApp((s) => s.askNext);
  const hasText = step.actionText.trim().length > 0;
  return (
    <div className="action">
      <p className="settled-state">
        {card.status === 'done' ? 'Done.' : 'Dropped.'}
      </p>
      {hasText && (
        <>
          <label htmlFor="draft-ro">
            {step.actionType === 'message' ? `Message for ${step.recipient || 'them'}` : step.actionType === 'prompt' ? `Prompt for ${step.recipient || 'your AI'}` : 'First step'}
          </label>
          <textarea id="draft-ro" readOnly value={step.actionText} rows={draftRows(step.actionText)} />
        </>
      )}
      <div className="row">
        {hasText && step.actionType !== 'timer' && <CopyButton text={step.actionText} label="Copy again" className="btn onink big" />}
        {card.status === 'done' && <button className="btn onink big" onClick={() => next(card.id)}>Next step</button>}
        <button className="btn onink big" onClick={() => reopen(card.id)}>Reopen</button>
      </div>
    </div>
  );
}

function AllClear() {
  const cards = useApp((s) => s.cards);
  const today = useApp((s) => s.today);
  const day = useApp((s) => s.day);
  const board = boardCards({ cards, today });
  const done = board.filter((c) => c.status === 'done').length;
  const mins = day.firstStartAt && day.plan ? Math.max(0, Math.round((day.firstStartAt - day.plan.generatedAt) / 60000)) : null;
  return (
    <section className="stage clear">
      <AddedNote />
      <p className="clear-eyebrow">All clear</p>
      <h1 className="stage-title">You got through everything you didn't want to do.</h1>
      <p className="clear-kicker">
        The rest of the day is yours. Go have fun.
      </p>
      <ul className="clear-stats">
        <li><b>{done}</b> done</li>
        {mins !== null && <li><b>{mins < 1 ? '<1' : mins}</b> {mins === 1 ? 'minute' : 'minutes'} to get started</li>}
      </ul>
    </section>
  );
}

/* ---------- Side panel: plan list ---------- */

function PlanList() {
  const cards = useApp((s) => s.cards);
  const plan = useApp((s) => s.day.plan)!;
  const flash = useApp((s) => s.flash);
  const accept = useApp((s) => s.acceptChallenge);
  const dismiss = useApp((s) => s.dismissChallenge);
  const addCard = useApp((s) => s.addCardToPlan);
  const setScreen = useApp((s) => s.setScreen);
  const buildPlan = useApp((s) => s.buildPlan);
  const planning = useApp((s) => s.planning);
  const tidying = useApp((s) => s.tidying);
  const [title, setTitle] = useState('');
  const nowId = useApp((s) => currentStep(s)?.cardId ?? null);
  const peekId = useApp((s) => s.peekId);
  const setPeek = useApp((s) => s.setPeek);
  const shownId = peekId ?? nowId;

  const challenges = plan.challenges.filter((c) => !c.dismissed && cards.find((x) => x.id === c.cardId)?.status === 'active');

  return (
    <div className="side-body">
      {plan.summary && <p className="summary">{plan.summary}</p>}
      <RitualTime />

      {challenges.map((ch) => {
        const c = cards.find((x) => x.id === ch.cardId)!;
        return (
          <div className="challenge" key={ch.cardId}>
            <p className="challenge-head">You said you can't delegate "{c.title}". Claude disagrees.</p>
            <p>{ch.suggestion}</p>
            <div className="row">
              <button className="btn small primary" onClick={() => accept(ch.cardId)}>Hand it off</button>
              <button className="link" onClick={() => dismiss(ch.cardId)}>Keep it mine</button>
            </div>
          </div>
        );
      })}

      <ol className="plan">
        {plan.steps.map((st) => {
          const c = cards.find((x) => x.id === st.cardId);
          if (!c) return null;
          const state = c.status === 'done' ? 'done' : c.status === 'dropped' ? 'dropped' : 'open';
          return (
            <li key={st.cardId + (flash[st.cardId] ?? '')} className={`${state}${nowId === st.cardId ? ' now' : ''}${shownId === st.cardId ? ' shown' : ''}${flash[st.cardId] ? ' flash' : ''}`}>
              <button className="plan-row" onClick={() => setPeek(st.cardId === nowId ? null : st.cardId)} aria-current={shownId === st.cardId}>
                <span className="plan-title">{c.title}</span>
                <span className="plan-meta">
                  {tidying.includes(c.id) ? 'Claude is shortening this' : state === 'open' ? GROUP[st.group] : state === 'done' ? 'Done' : 'Dropped'}
                </span>
              </button>
              <CardHistory card={c} />
            </li>
          );
        })}
      </ol>

      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault();
          void addCard(title);
          setTitle('');
        }}
      >
        <input placeholder="Something else came up" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Add a card" />
        <button className="btn small" disabled={!title.trim()}>Add</button>
      </form>
      <p className="hint">Click any step to see its action. Claude slots new cards into the plan without redoing it.</p>

      <div className="row side-foot">
        <button className="link" onClick={() => setScreen('ritual')}>Edit the board</button>
        <button className="link" disabled={planning} onClick={() => buildPlan()}>{planning ? 'Rebuilding' : 'Rebuild the plan'}</button>
      </div>
    </div>
  );
}

function RitualTime() {
  const ended = useApp((s) => s.day.ritualEndedAt);
  const ms = useApp((s) => s.day.ritualActiveMs);
  if (!ended || ms === undefined) return null;
  return <p className="hint">This morning's ritual took {formatDuration(ms)}{ms > RITUAL_BUDGET_MS ? ', over the 5m budget.' : '.'}</p>;
}

function BoardTab() {
  const cards = useApp((s) => s.cards);
  const today = useApp((s) => s.today);
  const flash = useApp((s) => s.flash);
  const patchCard = useApp((s) => s.patchCard);
  const now = useApp((s) => currentStep(s)?.cardId ?? null);
  return (
    <div className="side-body">
      <Matrix cards={boardCards({ cards, today })} highlightId={now} flash={flash} onPlace={(id, x, y) => patchCard(id, { x, y })} />
      <p className="hint">Faded cards are finished. The outlined one is the current step.</p>
    </div>
  );
}

/* ---------- Side panel: chat ---------- */

const STARTERS = ['Put the hard one after my 10 o\'clock', 'Make that message shorter and warmer', 'Split the biggest card in two'];

function Chat() {
  const chat = useApp((s) => s.day.chat);
  const busy = useApp((s) => s.chatBusy);
  const stream = useApp((s) => s.streamText);
  const canUndo = useApp((s) => !!s.undo);
  const send = useApp((s) => s.sendChat);
  const undo = useApp((s) => s.undoLast);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [chat.length, stream]);

  const submit = () => {
    if (!text.trim() || busy) return;
    void send(text.trim());
    setText('');
  };

  return (
    <div className="side-body chat">
      <div className="chat-log">
        {chat.length === 0 && !busy && (
          <div className="chat-empty">
            <p>Claude can see today's board and plan, and changes them directly. Try:</p>
            {STARTERS.map((s) => (
              <button key={s} className="pill" onClick={() => setText(s)}>{s}</button>
            ))}
          </div>
        )}
        {chat.map((m, i) => (
          <div key={i} className={'msg ' + m.role}>
            {m.ref && (
              <blockquote className="msg-ref">
                <span className="msg-ref-card">{m.ref.title}</span>
                {truncateQuote(m.ref.quote)}
              </blockquote>
            )}
            {m.text && <p>{m.text}</p>}
            {m.edits && m.edits.length > 0 && (
              <ul className="edits">{m.edits.map((e, j) => <li key={j}>{e}</li>)}</ul>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant"><p>{stream || 'Working on it'}<span className="caret" /></p></div>}
        <div ref={end} />
      </div>
      {canUndo && !busy && (
        <button className="btn small undo" onClick={undo}>Undo Claude's last change</button>
      )}
      <div className="chat-input">
        <textarea
          rows={2}
          placeholder="Change the plan, a draft, or a card"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button className="btn primary" disabled={busy || !text.trim()} onClick={submit}>Send</button>
      </div>
    </div>
  );
}
