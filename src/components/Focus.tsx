import { useEffect, useMemo, useRef, useState } from 'react';
import { boardCards, buildCtx, currentStep, stepOpen, timerRunning, useApp, type HandOff, type When } from '../store/app';
import { Matrix } from './Matrix';
import { AskPopover } from './AskPopover';
import { CopyButton } from './common';
import { CardHistory } from './History';
import { fmt, timerValue, useNow } from './Timer';
import { formatDuration, RITUAL_BUDGET_MS } from '../lib/ritualClock';
import { truncateQuote } from '../lib/chatRef';
import { addDays, shortDay } from '../lib/dates';
import { suggestNext } from '../ai/small';
import { explain } from '../ai/client';
import type { Card, PlanStep, StepGroup } from '../types';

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
  const drafting = useApp((s) => s.drafting);
  const shownId = card?.id;
  const shownStatus = card?.status;
  useEffect(() => {
    if (shownId) stepShown(shownId);
  }, [shownId, shownStatus, continuing, drafting, stepShown]);

  // "Done, next step": the form holds the stage until he adds the next step or says there is none.
  const finished = continuing ? cards.find((c) => c.id === continuing) : undefined;
  if (finished) return <ContinueForm card={finished} />;

  if (!step || !card) return <AllClear />;

  const peeking = !!peeked && peeked.cardId !== now?.cardId;
  const position = plan.steps.findIndex((st) => st.cardId === step.cardId) + 1;

  return (
    <section className="stage" key={step.cardId + (flash[step.cardId] ?? '')} data-card-id={card.id}>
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
      <h1 className={'stage-title' + (flash[step.cardId] ? ' flash-text' : '')} data-card-field="title">{card.title}</h1>
      <p className="stage-why" data-card-field="why">{step.why}</p>
      <CardHistory card={card} />
      {drafting === card.id
        ? <p className="settled-state">Claude is writing the draft</p>
        : card.status === 'active' ? <StepAction step={step} card={card} /> : <SettledAction step={step} card={card} />}
    </section>
  );
}

/**
 * The next small step toward the same bigger task, typed right after finishing a card.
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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dateInput = useRef<HTMLInputElement>(null);
  const tomorrow = addDays(today, 1);
  const picked = when !== 'now' && when !== 'later' && when !== tomorrow;

  const handOff: HandOff | undefined =
    to === 'mine' ? undefined
    : to === 'workAi' || to === 'personalAi' ? { target: to }
    : { target: 'person', personId: to };

  const submit = () => {
    if (title.trim()) void go(card.id, title, handOff, when);
  };

  const suggest = async () => {
    setBusy(true);
    setErr('');
    try {
      setTitle(await suggestNext(buildCtx(useApp.getState()), card));
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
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
        <button className="btn onink big" disabled={busy} onClick={suggest}>{busy ? 'Thinking' : 'Suggest one'}</button>
      </div>
      {err && <p className="inline-error">{err}</p>}
      <div className="next-options">
        <div className="seg onink" role="group" aria-label="When">
          <span className="seg-label">When</span>
          <button className={when === 'now' ? 'on' : ''} onClick={() => setWhen('now')}>Now</button>
          <button className={when === 'later' ? 'on' : ''} onClick={() => setWhen('later')}>Later today</button>
          <button className={when === tomorrow ? 'on' : ''} onClick={() => setWhen(tomorrow)}>Tomorrow</button>
          <span className="follow">
            <button className={picked ? 'on' : ''} onClick={() => dateInput.current?.showPicker?.() ?? dateInput.current?.focus()}>
              {picked ? shortDay(when) : 'Pick a date'}
            </button>
            <input ref={dateInput} type="date" className="date-hidden" min={tomorrow} value={picked ? when : ''} onChange={(e) => setWhen(e.target.value || 'now')} tabIndex={-1} />
          </span>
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
      {when !== 'now' && when !== 'later' && (
        <p className="stage-why">It leaves today's plan and comes back in the tray that morning, ready to add.</p>
      )}
      <div className="stage-foot">
        <button className="link onink" onClick={cancel}>Nothing more, it is finished</button>
      </div>
    </section>
  );
}

/** The 5 minute clock, available on every step. Shows the ready count (click to hold off), the start button, or the running clock with its choices. */
function StepTimer({ step, card, solo }: { step: PlanStep; card: Card; solo: boolean }) {
  const timer = useApp((s) => s.timer);
  const start = useApp((s) => s.startTimer);
  const keepGoing = useApp((s) => s.timerKeepGoing);
  const stop = useApp((s) => s.timerStop);
  const finish = useApp((s) => s.finishStep);
  const next = useApp((s) => s.startContinue);
  const sendChat = useApp((s) => s.sendChat);
  const mine = timer?.cardId === card.id ? timer : null;
  const now = useNow(!!mine);

  if (!mine) {
    return (
      <button className={solo ? 'btn hot big' : 'btn onink big'} onClick={() => start(card.id)}>
        Start 5 minutes
      </button>
    );
  }

  if (mine.mode === 'ready') {
    return (
      <button className={solo ? 'btn hot big' : 'btn onink big'} onClick={stop} title="Click to hold off">
        5 minutes start in {Math.ceil(timerValue(mine, now))}
      </button>
    );
  }

  const rang = mine.mode === 'rang';
  const v = timerValue(mine, now);
  return (
    <div className={'timer' + (rang ? ' rang' : '') + (solo ? '' : ' compact')}>
      <p className="clock">{rang ? '0:00' : (mine.mode === 'up' ? '+' : '') + fmt(v)}</p>
      <p className="timer-note">
        {rang
          ? 'Five minutes in. You started, which was the hard part.'
          : mine.mode === 'up'
            ? 'Past five minutes. No clock to beat now.'
            : solo
              ? (step.actionText !== card.title ? step.actionText : 'Five minutes on this one.')
              : 'Five minutes to get this one out the door.'}
      </p>
      <div className="row">
        {rang && <button className="btn hot big" onClick={keepGoing}>Keep going</button>}
        {solo && !rang && <button className="btn hot big" onClick={() => finish(card.id, 'done')}>Done</button>}
        {solo && !rang && <button className="btn onink big" onClick={() => next(card.id)}>Done, next step</button>}
        {solo && rang ? (
          <>
            <button
              className="btn onink big"
              onClick={() => {
                stop();
                void sendChat(
                  `I worked on "${card.title}" (id ${card.id}) for 5 minutes and stopped. Shrink what remains: retitle the card to the next small piece and rewrite its first step. Ask me one short question first if you need to know how far I got.`,
                  `Stopped "${card.title}" after 5 minutes. Shrink what remains.`,
                );
              }}
            >
              Stop here
            </button>
            <button className="btn onink big" onClick={() => finish(card.id, 'done')}>It's done</button>
            <button className="btn onink big" onClick={() => next(card.id)}>Done, next step</button>
          </>
        ) : (
          <button className="btn onink big" onClick={stop}>Stop the timer</button>
        )}
      </div>
    </div>
  );
}

function StepAction({ step, card }: { step: PlanStep; card: Card }) {
  const finish = useApp((s) => s.finishStep);
  const next = useApp((s) => s.startContinue);
  const skip = useApp((s) => s.skipStep);
  const defer = useApp((s) => s.deferStep);
  const editText = useApp((s) => s.editStepText);
  const running = useApp((s) => timerRunning(s, card.id));

  const isHandoff = step.actionType === 'message' || step.actionType === 'prompt';
  const verdictOnly = step.actionType === 'none';

  return (
    <>
      {isHandoff && (
        <div className="action">
          {running && <StepTimer step={step} card={card} solo={false} />}
          <label htmlFor="draft">
            {step.actionType === 'message' ? `Message for ${step.recipient || 'them'}` : `Prompt for ${step.recipient || 'your AI'}`}
          </label>
          <textarea id="draft" data-card-field="action" key={step.actionText} defaultValue={step.actionText} rows={draftRows(step.actionText)}
            onBlur={(e) => e.target.value !== step.actionText && editText(card.id, e.target.value)} />
          <div className="row">
            <CopyButton text={step.actionText} label={step.actionType === 'message' ? 'Copy message' : 'Copy prompt'} className="btn hot big" />
            <button className="btn onink big" onClick={() => finish(card.id, 'fired')}>
              {step.actionType === 'message' ? 'Sent it' : 'Pasted it'}
            </button>
            {!running && <StepTimer step={step} card={card} solo={false} />}
          </div>
        </div>
      )}

      {step.actionType === 'timer' && (
        <div className="action">
          {!running && step.actionText !== card.title && <p className="first-step" data-card-field="action"><span>First 5 minutes</span>{step.actionText}</p>}
          <div className="row">
            <StepTimer step={step} card={card} solo />
            {!running && <button className="btn onink big" onClick={() => finish(card.id, 'done')}>Already done</button>}
            {!running && <button className="btn onink big" onClick={() => next(card.id)}>Done, next step</button>}
          </div>
        </div>
      )}

      {verdictOnly && (
        <div className="action">
          {!running && (
            <p className="first-step">
              <span>Claude's call</span>
              {step.verdict === 'drop' ? 'Drop it.' : step.verdict === 'delegate' ? 'Hand it to someone.' : 'Let it wait.'}
            </p>
          )}
          <div className="row">
            {!running && (step.verdict === 'drop'
              ? <button className="btn hot big" onClick={() => finish(card.id, 'dropped')}>Drop it</button>
              : <button className="btn hot big" onClick={() => defer(card.id)}>Let it wait</button>)}
            <StepTimer step={step} card={card} solo={running} />
          </div>
        </div>
      )}

      {!(running && !isHandoff) && (
        <div className="stage-foot">
          {!verdictOnly && step.actionType !== 'timer' && <button className="link onink" onClick={() => finish(card.id, 'done')}>Mark done</button>}
          {!verdictOnly && step.actionType !== 'timer' && <button className="link onink" onClick={() => next(card.id)}>Done, next step</button>}
          <button className="link onink" onClick={() => skip(card.id)}>Skip for now</button>
          {!verdictOnly && <button className="link onink" onClick={() => defer(card.id)}>Not today</button>}
          {step.verdict !== 'drop' && <button className="link onink" onClick={() => finish(card.id, 'dropped')}>Drop it</button>}
        </div>
      )}
    </>
  );
}

const draftRows = (text: string) => Math.min(14, Math.max(4, Math.ceil(text.length / 70) + text.split('\n').length));

/** A step looked at from the plan list after it was finished, handed off, or dropped. */
function SettledAction({ step, card }: { step: PlanStep; card: Card }) {
  const reopen = useApp((s) => s.reopenCard);
  const finish = useApp((s) => s.finishStep);
  const next = useApp((s) => s.startContinue);
  const running = useApp((s) => timerRunning(s, card.id));
  const fired = card.status === 'fired';
  const hasText = step.actionText.trim().length > 0;
  return (
    <div className="action">
      <p className="settled-state">
        {card.status === 'done' ? 'Done.' : card.status === 'dropped' ? 'Dropped.' : `Handed to ${step.recipient || 'someone'}. Waiting on the result.`}
      </p>
      {fired && running && <StepTimer step={step} card={card} solo={false} />}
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
        {fired && <button className="btn hot big" onClick={() => finish(card.id, 'done')}>It came back, done</button>}
        {fired && <button className="btn onink big" onClick={() => next(card.id)}>Done, next step</button>}
        {card.status === 'done' && <button className="btn onink big" onClick={() => next(card.id)}>Next step</button>}
        {fired && !running && <StepTimer step={step} card={card} solo={false} />}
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
  const fired = board.filter((c) => c.status === 'fired').length;
  const waiting = day.plan!.steps.filter((s) => s.deferred && cards.find((c) => c.id === s.cardId)?.status === 'active').length;
  const mins = day.firstStartAt && day.plan ? Math.max(0, Math.round((day.firstStartAt - day.plan.generatedAt) / 60000)) : null;
  return (
    <section className="stage clear">
      <p className="clear-eyebrow">All clear</p>
      <h1 className="stage-title">You got through everything you didn't want to do.</h1>
      <p className="clear-kicker">
        {waiting ? 'The rest is waiting on other people. ' : ''}The rest of the day is yours. Go have fun.
      </p>
      <ul className="clear-stats">
        <li><b>{done}</b> done</li>
        <li><b>{fired}</b> handed off</li>
        {waiting > 0 && <li><b>{waiting}</b> waiting</li>}
        {mins !== null && <li><b>{mins < 1 ? '<1' : mins}</b> {mins === 1 ? 'minute' : 'minutes'} to get started</li>}
      </ul>
      {fired > 0 && <p className="clear-note">Handed off cards come back in the tray next time, so you can check they landed.</p>}
    </section>
  );
}

/* ---------- Side panel: plan list ---------- */

function PlanList() {
  const cards = useApp((s) => s.cards);
  const plan = useApp((s) => s.day.plan)!;
  const flash = useApp((s) => s.flash);
  const reopen = useApp((s) => s.reopenCard);
  const accept = useApp((s) => s.acceptChallenge);
  const dismiss = useApp((s) => s.dismissChallenge);
  const addCard = useApp((s) => s.addCardToPlan);
  const setScreen = useApp((s) => s.setScreen);
  const buildPlan = useApp((s) => s.buildPlan);
  const planning = useApp((s) => s.planning);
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
          const state = c.status === 'done' ? 'done' : c.status === 'fired' ? 'fired' : c.status === 'dropped' ? 'dropped' : st.deferred ? 'waiting' : 'open';
          return (
            <li key={st.cardId + (flash[st.cardId] ?? '')} className={`${state}${nowId === st.cardId ? ' now' : ''}${shownId === st.cardId ? ' shown' : ''}${flash[st.cardId] ? ' flash' : ''}`}>
              <button className="plan-row" onClick={() => setPeek(st.cardId === nowId ? null : st.cardId)} aria-current={shownId === st.cardId}>
                <span className="plan-title">{c.title}</span>
                <span className="plan-meta">
                  {state === 'open' ? GROUP[st.group] : state === 'fired' ? `Handed to ${st.recipient || 'someone'}` : state === 'waiting' ? 'Waiting' : state === 'done' ? 'Done' : 'Dropped'}
                </span>
              </button>
              {state === 'waiting' && <button className="link plan-reopen" onClick={() => reopen(c.id)}>Bring back</button>}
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
      <p className="hint">Faded cards are finished or handed off. The outlined one is the current step.</p>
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
