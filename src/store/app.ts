import { create } from 'zustand';
import type { AppUser } from '../firebase';
import type { Backend } from './storage';
import { addDays, newId, today as todayNow } from '../lib/dates';
import { aiName, archive, finish, followUpSubject, handoffAction, makeCard, moveTo, reopen, sleepUntil, successor, toBoard, withoutNext } from '../lib/cards';
import { fallbackStep, insertAt, syncSteps, toEnd } from '../lib/planSteps';
import { checkInOption, isDay, landsOn, type NextOption, type When } from '../lib/nextOptions';
import { keepAsIs, rollover } from '../lib/rollover';
import { pause, pausedClock, RITUAL_FLUSH_MS, tick, type RitualClock } from '../lib/ritualClock';
import { cardHistory, keepRevision } from '../lib/history';
import { explain, MissingKeyError } from '../ai/client';
import type { Ctx } from '../ai/context';
import { generatePlan } from '../ai/plan';
import { pickTipKind, tipStep, writeTips } from '../ai/tip';
import { runChatTurn } from '../ai/chat';
import { consolidateLearnings, draftReadyAction, LEARNING_CAP, needsTidy, suggestNextSteps, tidyCard } from '../ai/small';
import {
  emptyDay, emptySettings, offeredModel,
  type ActionType, type Card, type ChatMessage, type ChatRef, type Confidence, type Day, type DayDoc, type Person,
  type Plan, type PlanStep, type RitualStep, type Settings, type StepGroup, type Target, type Verdict,
} from '../types';

export interface TimerState {
  cardId: string;
  startedAt: number;
  // ready: the 10 second count before the 5 minutes start on their own; down: the 5 minutes;
  // up: counting up after "keep going"; rang: waiting for a choice at zero
  mode: 'ready' | 'down' | 'up' | 'rang';
  seconds: number;
}

/** Seconds of breathing room before the 5 minute timer starts on its own. */
export const READY_SECONDS = 10;

/** True while the 5 minutes (or the count up after them) run for this card; false during the ready count. */
export const timerRunning = (s: { timer: TimerState | null }, cardId: string) =>
  s.timer?.cardId === cardId && s.timer.mode !== 'ready';

interface Snapshot {
  cards: Card[];
  plan: Plan | null;
  roster: Person[];
  learnings: Settings['learnings'];
}

/** Who a next step goes to when it is delegated. */
export interface HandOff {
  target: Exclude<Target, 'none'>;
  personId?: string;
}

/** What to undo after he adds a suggestion: the card it made, and the finished card as it was, with its options. */
interface AddedNext {
  newId: string;
  title: string;
  when: When;
  old: Card;
}

export type Screen = 'auto' | 'ritual' | 'settings' | 'archive' | 'upcoming';

interface State {
  phase: 'loading' | 'ready' | 'failed';
  loadError: string | null;
  user: AppUser | null;
  backend: Backend | null;
  today: Day;
  settings: Settings;
  cards: Card[];
  ancestors: Card[]; // archived cards that live cards descend from, kept for card history
  day: DayDoc;
  ritualClock: RitualClock; // live ritual time, kept in memory between saves to `day.ritualActiveMs`
  screen: Screen;
  flash: Record<string, number>;
  undo: Snapshot | null;
  planning: boolean;
  chatBusy: boolean;
  streamText: string;
  error: string | null;
  timer: TimerState | null;
  peekId: string | null; // a step he clicked in the plan list to look at, instead of the current one
  continuing: string | null; // a finished card whose next step he is typing; the form holds the stage
  asking: string[]; // finished cards whose next steps Claude is thinking of
  offering: string | null; // the finished card whose suggested next steps hold the stage (see `offerHeld`)
  added: AddedNext | null; // the suggestion he just added, for Undo
  drafting: string | null; // a card whose ready action (handoff draft or first step) Claude is writing
  tidying: string[]; // cards whose typed line Claude is splitting into a title and context
  tidyErrors: Record<string, string>; // why Claude could not shorten a card's title, by card id, until the next try
  skipReady: string | null; // a card whose ready count stays off when it settles, because it was off before "Shorten title"

  init(backend: Backend, user: AppUser | null): Promise<void>;
  setScreen(s: Screen): void;
  setPeek(cardId: string | null): void;
  clearError(): void;

  // ritual
  setRitualStep(s: RitualStep): void;
  startRitualClock(): void;
  tickRitualClock(): void;
  pauseRitualClock(): void;
  addCards(titles: string[]): void;
  patchCard(id: string, patch: Partial<Card>): void;
  shortenTitle(cardId: string): Promise<void>;
  removeCard(id: string): void;
  setDelegation(id: string, target: Target, personId?: string): void;
  addPerson(name: string): string | undefined;

  // tray
  trayFinish(id: string, status: 'done' | 'dropped'): void;
  trayKeep(id: string, smallerTitle: string): void;
  trayKeepAsIs(id: string): void;
  trayHandOff(id: string, target: Exclude<Target, 'none'>, personId?: string): void;
  trayFollowUpToday(id: string): void;
  trayFollowUpLater(id: string, date: Day, scheduled: boolean): void;

  // Upcoming page: sleeping cards before their wake day
  upcomingMove(id: string, day: Day): void;
  upcomingBringToday(id: string): void;
  upcomingDrop(id: string): void;
  upcomingReplied(id: string): void;

  // plan and focus
  buildPlan(): Promise<void>;
  finishStep(cardId: string, status: 'done' | 'dropped'): void;
  copiedStep(cardId: string): void;
  reopenCard(cardId: string): void;
  moveToDay(cardId: string, day: Day): void;
  editStepText(cardId: string, text: string): void;
  acceptChallenge(cardId: string): void;
  dismissChallenge(cardId: string): void;
  dismissTips(): void;
  addCardToPlan(title: string): Promise<void>;

  // what comes next after Done
  askNext(cardId: string): void;
  putOffNext(): void;
  dismissNext(cardIds: string[]): void;
  setOptionDay(cardId: string, id: string, day: Day): void;
  rewordOption(cardId: string, id: string, title: string): void;
  addOption(cardId: string, id: string): Promise<void>;
  undoAdded(): void;
  startContinue(cardId: string): void;
  cancelContinue(): void;
  continueCard(cardId: string, line: string, handOff?: HandOff, when?: When): Promise<void>;

  // timer
  stepShown(cardId: string): void;
  startTimer(cardId: string): void;
  timerRang(): void;
  timerKeepGoing(): void;
  timerStop(): void;

  // chat
  sendChat(text: string, shown?: string, ref?: ChatRef): Promise<void>;
  undoLast(): void;

  // settings and memory
  saveSettings(patch: Partial<Settings>): void;
  loadArchived(): Promise<Card[]>;
  restoreCard(card: Card): void;
}

const live = (s: State) => s.backend!;

/** Cards on today's board, in the order they were written. */
export const boardCards = (s: Pick<State, 'cards' | 'today'>): Card[] =>
  s.cards
    .filter((c) => c.boardDay === s.today && ['active', 'done', 'dropped'].includes(c.status))
    .sort((a, b) => a.createdAt - b.createdAt);

export const trayCards = (s: Pick<State, 'cards'>): Card[] =>
  s.cards.filter((c) => c.status === 'expiring').sort((a, b) => a.createdAt - b.createdAt);

/** Finished cards from earlier boards still loaded: leftovers he marked done in the tray, and cards with suggestions to show. */
export const finishedEarlier = (s: Pick<State, 'cards' | 'today'>): Card[] =>
  s.cards.filter((c) => c.status === 'done' && c.boardDay < s.today);

/** The ones whose unanswered suggestions the tray step shows today, newest first. */
export const morningSets = (s: Pick<State, 'cards' | 'today'>): Card[] =>
  finishedEarlier(s).filter((c) => c.next?.shownDay === s.today).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

/** The finished card whose suggestions hold the stage: Claude is thinking of them, or they wait for an answer. */
export const offerHeld = (s: Pick<State, 'cards' | 'asking' | 'offering'>): Card | undefined =>
  s.cards.find((c) => c.id === s.offering && (!!c.next || s.asking.includes(c.id)));

/** Sleeping cards, soonest wake day first. */
export const upcomingCards = (s: Pick<State, 'cards'>): Card[] =>
  s.cards
    .filter((c) => c.status === 'sleeping')
    .sort((a, b) => (a.wakeDay ?? '').localeCompare(b.wakeDay ?? '') || a.createdAt - b.createdAt);

/** A step still needs the user while its card is active. */
export const stepOpen = (step: PlanStep, cards: Card[]): boolean => {
  const c = cards.find((x) => x.id === step.cardId);
  return !!c && c.status === 'active';
};

export const currentStep = (s: Pick<State, 'day' | 'cards'>): PlanStep | null =>
  s.day.plan?.steps.find((st) => stepOpen(st, s.cards)) ?? null;

/** Every card a history can draw on: the live cards plus their archived ancestors. */
export const lineageCards = (s: Pick<State, 'cards' | 'ancestors'>): Card[] => [...s.cards, ...s.ancestors];

export const buildCtx = (s: Pick<State, 'today' | 'settings' | 'cards' | 'ancestors' | 'day'>): Ctx => ({
  today: s.today,
  settings: s.settings,
  board: boardCards(s),
  tray: trayCards(s),
  plan: s.day.plan,
  lineage: lineageCards(s),
});

export const useApp = create<State>((set, get) => {
  /**
   * Merge changed cards into state, persist them, and flash them if asked.
   * An archived card leaves the live cards and stays reachable as an ancestor; a card that comes back
   * to life leaves the ancestors. Once today's plan exists, it is kept in step with the board.
   */
  const putCards = (changed: Card[], flash = false) => {
    if (changed.length === 0) return;
    const byId = new Map(changed.map((c) => [c.id, c]));
    const s = get();
    const merged = s.cards.map((c) => byId.get(c.id) ?? c);
    for (const c of changed) if (!s.cards.some((x) => x.id === c.id)) merged.push(c);
    const now = Date.now();
    const archived = changed.filter((c) => c.status === 'archived');
    const touched = archived.length > 0 || s.ancestors.some((a) => byId.has(a.id));
    set({
      cards: archived.length ? merged.filter((c) => c.status !== 'archived') : merged,
      ancestors: touched ? [...s.ancestors.filter((a) => !byId.has(a.id)), ...archived] : s.ancestors,
      flash: flash ? { ...s.flash, ...Object.fromEntries(changed.map((c) => [c.id, now])) } : s.flash,
    });
    void live(get()).saveCards(changed).catch(reportSave);
    putPlan((p) => syncSteps(p, boardCards(get())));
    startClock();
  };

  /**
   * The ritual clock starts on the first thing he does in the morning and stops when the plan is built.
   * It counts only time the page is open and visible.
   */
  const startClock = () => {
    const d = get().day;
    if (d.plan || d.ritualStartedAt) return;
    const now = Date.now();
    set({ ritualClock: { activeMs: 0, lastTickAt: now } });
    putDay({ ritualStartedAt: now, ritualActiveMs: 0 });
  };

  const clockRunning = () => {
    const d = get().day;
    return !!d.ritualStartedAt && !d.ritualEndedAt;
  };

  const putDay = (patch: Partial<DayDoc>) => {
    const day = { ...get().day, ...patch };
    set({ day });
    void live(get()).saveDay(day).catch(reportSave);
  };

  const putSettings = (patch: Partial<Settings>) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    void live(get()).saveSettings(settings).catch(reportSave);
  };

  /** Load the archived cards that live cards descend from, following parentId up each chain. */
  const loadAncestors = async () => {
    const have = new Set(lineageCards(get()).map((c) => c.id));
    let wanted = lineageCards(get());
    for (let depth = 0; depth < 50; depth++) {
      const missing = [...new Set(wanted.map((c) => c.parentId).filter((id): id is string => !!id && !have.has(id)))];
      if (missing.length === 0) return;
      wanted = await live(get()).loadCards(missing);
      if (wanted.length === 0) return;
      for (const c of wanted) have.add(c.id);
      set({ ancestors: [...get().ancestors, ...wanted] });
    }
  };

  const reportSave = () => set({ error: 'Could not save your last change. Check your connection.' });

  const card = (id: string) => get().cards.find((c) => c.id === id);

  const putPlan = (fn: (p: Plan) => Plan) => {
    const plan = get().day.plan;
    const next = plan && fn(plan);
    if (next && next !== plan) putDay({ plan: next });
  };

  /** Writes the tips for a new plan in the background. They are a bonus: a failure shows nothing. */
  const addTips = async (plan: Plan) => {
    const s = get();
    const c = card(tipStep(plan.steps)?.cardId ?? '');
    if (!c) return;
    try {
      const tips = await writeTips(buildCtx(s), c, pickTipKind(s.settings.lastTip), s.user?.name?.trim().split(/\s+/)[0]);
      // A plan built again in the meantime gets tips of its own.
      if (!tips || get().day.plan?.generatedAt !== plan.generatedAt) return;
      putPlan((p) => ({ ...p, tips }));
      putSettings({ lastTip: tips.items[0].kind });
    } catch (e) {
      console.error('Could not write the tips.', e);
    }
  };

  /** The card is off the stage: its clock stops and the stage goes back to the current step. */
  const leaveStage = (cardId: string) => {
    if (get().timer?.cardId === cardId) set({ timer: null });
    set({ peekId: null });
  };

  const dismissed = (p: Plan, cardId: string): Plan =>
    ({ ...p, challenges: p.challenges.map((x) => (x.cardId === cardId ? { ...x, dismissed: true } : x)) });

  const patchStep = (cardId: string, patch: Partial<PlanStep>) =>
    putPlan((p) => ({ ...p, steps: p.steps.map((st) => (st.cardId === cardId ? { ...st, ...patch } : st)) }));

  /** The delegated card is archived and a follow up card for it goes on today's board. */
  const followUpNow = (c: Card): Card[] => {
    const person = get().settings.roster.find((p) => p.id === c.personId);
    const who = person?.name ?? aiName(c.target) ?? 'them';
    const base = followUpSubject(c);
    return [
      archive(c, 'Followed up'),
      makeCard(get().today, person ? `Check in with ${who} about: ${base}` : `Check the result from ${who}: ${base}`, {
        kind: 'followup', parentId: c.id, note: base,
        target: person ? 'person' : 'none', personId: person?.id, confidence: person ? 'high' : undefined,
      }),
    ];
  };

  const markStarted = () => {
    if (!get().day.firstStartAt) putDay({ firstStartAt: Date.now() });
  };

  const addLearnings = (texts: string[]) => {
    const s = get();
    const have = new Set(s.settings.learnings.map((l) => l.text.trim().toLowerCase()));
    const fresh = texts.map((t) => t.trim()).filter((t) => t && !have.has(t.toLowerCase()));
    if (fresh.length === 0) return;
    putSettings({ learnings: [...s.settings.learnings, ...fresh.map((text) => ({ id: newId(), date: s.today, text }))] });
    if (get().settings.learnings.length > LEARNING_CAP) {
      // Over the cap: merge the list down in the background. If it fails, the list just stays long.
      void consolidateLearnings(get().settings, get().today)
        .then((learnings) => learnings.length && putSettings({ learnings }))
        .catch(() => {});
    }
  };

  const addPeople = (people: { name: string; role?: string; channel?: 'chat' | 'email' }[]): Person[] => {
    const roster = get().settings.roster;
    const added: Person[] = [];
    for (const p of people) {
      const name = p.name.trim();
      if (!name || [...roster, ...added].some((r) => r.name.toLowerCase() === name.toLowerCase())) continue;
      added.push({ id: newId(), name, role: p.role ?? '', channel: p.channel ?? 'chat' });
    }
    if (added.length) putSettings({ roster: [...roster, ...added] });
    return added;
  };

  /** Find a roster person by name, adding them if the name is new. */
  const personIdFor = (name?: string): string | undefined => {
    if (!name?.trim()) return undefined;
    const hit = get().settings.roster.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
    return hit?.id ?? addPeople([{ name }])[0]?.id;
  };

  /**
   * What comes next: `old` is finished and a new card that descends from it carries the next small
   * step toward the same bigger task. The new card keeps the matrix position, context, and rewrite count.
   *
   *   now      its step goes right after the old one and takes the stage
   *   later    its step goes to the end of today's plan
   *   a day    the card sleeps until that day, then enters the tray (rollover rule 3)
   *
   * Returns the new card, or null when the title is blank.
   */
  const continueFrom = (
    old: Card,
    line: string,
    opts: { card?: Partial<Card>; step?: Partial<PlanStep>; when?: When; flash?: boolean } = {},
  ): Card | null => {
    const title = line.trim();
    if (!title) return null;
    const s = get();
    const now = Date.now();
    const when = opts.when ?? 'now';
    cancelAsk(old.id);
    const sleeps = isDay(when) && when > s.today;
    const made = successor(old, s.today, title, { x: old.x, y: old.y, target: 'none', ...opts.card });
    const next = sleeps ? sleepUntil(made, when) : made;
    putCards([finish(withoutNext(old), 'done', now, 'Done, continued with a next step'), next], opts.flash);
    if (!sleeps) {
      const step: PlanStep = {
        cardId: next.id, group: 'momentum', actionType: 'timer', actionText: title,
        why: `Next step after "${old.title}".`, ...opts.step,
      };
      putPlan((p) => {
        const after = p.steps.findIndex((st) => st.cardId === old.id);
        return insertAt(p, step, when === 'later' || after < 0 ? -1 : after + 1);
      });
    }
    leaveStage(old.id);
    set({ continuing: null, offering: null, peekId: sleeps || when === 'later' ? null : next.id });
    return next;
  };

  /**
   * A long line gets a clear title and its background moved to the context. Claude also reads the
   * card's earlier titles, so a line like "put it up" gets a title that names what "it" is.
   * A smaller rewrite and a click on "Shorten title" (`force`) are tidied at any length.
   * A plan step that still reads as the old title takes the new one. When the call fails or times
   * out, the card keeps its text as typed and `tidyErrors` says why. Without a key, only a click
   * reports it. Resolves once the card is settled either way.
   */
  const tidy = async (c: Card, opts: { smaller?: boolean; force?: boolean } = {}): Promise<void> => {
    if (!opts.smaller && !opts.force && !needsTidy(c.title)) return;
    if (!get().settings.apiKey.trim()) {
      if (opts.force) setTidyError(c.id, explain(new MissingKeyError()));
      return;
    }
    setTidyError(c.id, null);
    set({ tidying: [...get().tidying, c.id] });
    try {
      const titles = cardHistory(c, lineageCards(get()), get().settings.roster).slice(0, 5).map((v) => v.title);
      const { title, context } = await tidyCard(get().settings, c.title, titles.length ? { titles, context: c.context, smaller: opts.smaller } : undefined);
      const now = card(c.id);
      if (!now || now.title !== c.title || !title) return;
      const merged = [now.context, context].filter(Boolean).join('\n');
      putCards([keepRevision(now, { ...now, title, context: merged || undefined }, 'tidy', Date.now())]);
      putPlan((p) => p.steps.some((st) => st.cardId === c.id && st.actionText === c.title)
        ? { ...p, steps: p.steps.map((st) => (st.cardId === c.id && st.actionText === c.title ? { ...st, actionText: title } : st)) }
        : p);
    } catch (e) {
      // The card keeps its text as typed. An error for a title he has since replaced is not worth showing.
      if (card(c.id)?.title === c.title) setTidyError(c.id, explain(e));
    } finally {
      set({ tidying: get().tidying.filter((id) => id !== c.id) });
    }
  };

  /** The delegation fields of a next step he or Claude hands off. */
  const handOffCard = (handOff?: HandOff): Partial<Card> =>
    handOff ? { target: handOff.target, personId: handOff.personId, confidence: 'medium' } : {};

  /** Claude writes the ready action of a next step that shows today: a draft when handed off, else the first 5 minutes. */
  const writeReady = async (next: Card, handOff?: HandOff): Promise<void> => {
    // A card saved for a later day, or added before today's plan is built, gets its ready action from the plan.
    if (next.status === 'sleeping' || !get().day.plan) return;
    // Without a key his own step stays a timer on the title; a handoff still reports the missing key.
    if (!handOff && !get().settings.apiKey.trim()) return;
    const person = get().settings.roster.find((p) => p.id === handOff?.personId);
    set({ drafting: next.id, error: null });
    try {
      const text = await draftReadyAction(buildCtx(get()), card(next.id) ?? next);
      patchStep(next.id, handOff ? handoffAction(handOff.target, person?.name, text) : { actionText: text });
    } catch (e) {
      // His own step works on the title alone, so only a failed handoff draft is reported.
      if (handOff && card(next.id)) set({ error: explain(e) });
    } finally {
      if (get().drafting === next.id) set({ drafting: null });
    }
  };

  /** The asks Claude has not answered, by finished card. An answer whose ask is no longer here is dropped. */
  const asks = new Map<string, symbol>();

  const cancelAsk = (cardId: string) => {
    if (asks.delete(cardId)) set({ asking: get().asking.filter((id) => id !== cardId) });
  };

  /**
   * Suggested next steps for a finished card, saved on it so they last until he answers. Asks Claude
   * once: a card that has a set, or is waiting for one, keeps it. When nothing comes back, the stage moves on.
   */
  const requestNext = (cardId: string) => {
    const done = card(cardId);
    if (!done || done.next || asks.has(cardId)) return;
    const { settings, today } = get();
    const checkIn = checkInOption(done, today, settings.roster);
    const fallback = checkIn ? [checkIn] : [];
    const settle = (options: NextOption[]) => {
      const c = card(cardId);
      if (c?.status === 'done' && options.length) putCards([{ ...c, next: { options } }]);
      else if (get().offering === cardId) set({ offering: null });
    };
    if (!settings.apiKey.trim()) return settle(fallback);

    const ask = Symbol(cardId);
    asks.set(cardId, ask);
    set({ asking: [...get().asking, cardId] });
    const ctx = buildCtx(get());
    // A leftover finished in the tray is not on today's board, and Claude reads the card from the board.
    if (!ctx.board.some((c) => c.id === cardId)) ctx.board = [...ctx.board, done];
    void suggestNextSteps(ctx, done).catch((e) => {
      console.warn('Could not suggest next steps.', e);
      return fallback;
    }).then((options) => {
      if (asks.get(cardId) !== ask) return;
      settle(options);
      cancelAsk(cardId);
    });
  };

  const patchOption = (cardId: string, id: string, patch: Partial<NextOption>) => {
    const c = card(cardId);
    if (!c?.next) return;
    putCards([{ ...c, next: { ...c.next, options: c.next.options.map((o) => (o.id === id ? { ...o, ...patch } : o)) } }]);
  };

  const setTidyError = (cardId: string, message: string | null) => {
    const { [cardId]: old, ...rest } = get().tidyErrors;
    if (message) set({ tidyErrors: { ...rest, [cardId]: message } });
    else if (old) set({ tidyErrors: rest });
  };

  const snapshot = (): Snapshot => {
    const s = get();
    return { cards: s.cards, plan: s.day.plan, roster: s.settings.roster, learnings: s.settings.learnings };
  };

  /** The chat agent's tools (plan.md section 2.4). Each returns a short result for Claude and logs an edit for the user. */
  const execTool = (name: string, input: Record<string, unknown>, edits: string[]): string => {
    const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : undefined);
    const num = (k: string) => (typeof input[k] === 'number' ? Math.min(1, Math.max(0, input[k] as number)) : undefined);
    const need = (id?: string): Card => {
      const c = id ? card(id) : undefined;
      if (!c) throw new Error(`No card with id ${id}`);
      return c;
    };
    const stepPatch = (): Partial<PlanStep> => {
      const p: Partial<PlanStep> = {};
      if (str('group')) p.group = str('group') as StepGroup;
      if (str('action_type')) p.actionType = str('action_type') as ActionType;
      if (str('action_text') !== undefined) p.actionText = str('action_text');
      if (str('recipient') !== undefined) p.recipient = str('recipient');
      if (str('why') !== undefined) p.why = str('why');
      if (str('verdict')) p.verdict = str('verdict') as Verdict;
      return p;
    };
    const cardPatch = (): Partial<Card> => {
      const p: Partial<Card> = {};
      if (str('title')) p.title = str('title')!.trim();
      if (str('target')) {
        p.target = str('target') as Target;
        p.personId = p.target === 'person' ? personIdFor(str('person_name')) : undefined;
      } else if (str('person_name')) p.personId = personIdFor(str('person_name'));
      if (str('how') !== undefined) p.how = str('how');
      if (str('context') !== undefined) p.context = str('context');
      if (str('confidence')) p.confidence = str('confidence') as Confidence;
      if (num('aversion') !== undefined) p.x = num('aversion')!;
      if (num('importance') !== undefined) p.y = num('importance')!;
      return p;
    };

    switch (name) {
      case 'set_plan_order': {
        const ids = Array.isArray(input.card_ids) ? (input.card_ids as string[]) : [];
        putPlan((p) => {
          const listed = ids.map((id) => p.steps.find((s) => s.cardId === id)).filter((s): s is PlanStep => !!s);
          const rest = p.steps.filter((s) => !ids.includes(s.cardId));
          return { ...p, steps: [...listed, ...rest] };
        });
        set({ flash: { ...get().flash, ...Object.fromEntries(ids.map((id) => [id, Date.now()])) } });
        edits.push('Reordered the plan');
        return 'Plan reordered.';
      }
      case 'update_step': {
        const c = need(str('card_id'));
        patchStep(c.id, stepPatch());
        set({ flash: { ...get().flash, [c.id]: Date.now() } });
        edits.push(`Rewrote the action for "${c.title}"`);
        return 'Step updated.';
      }
      case 'update_card': {
        const c = need(str('card_id'));
        const patch = cardPatch();
        putCards([keepRevision(c, { ...c, ...patch }, 'chat', Date.now())], true);
        edits.push(patch.title && patch.title !== c.title ? `Renamed "${c.title}" to "${patch.title}"` : `Updated "${c.title}"`);
        return 'Card updated.';
      }
      case 'add_card': {
        const title = str('title');
        if (!title) throw new Error('title is required');
        const c = makeCard(get().today, title, { x: 0.5, y: 0.5, target: 'none', ...cardPatch() });
        putCards([c], true);
        const step: PlanStep = { ...fallbackStep(c), ...stepPatch() };
        const before = str('insert_before_card_id');
        putPlan((p) => insertAt(p, step, before ? p.steps.findIndex((s) => s.cardId === before) : -1));
        edits.push(`Added "${c.title}"`);
        return `Card added with id ${c.id}.`;
      }
      case 'continue_card': {
        const c = need(str('card_id'));
        const title = str('title');
        if (!title?.trim()) throw new Error('title is required');
        const { title: _unused, ...extra } = cardPatch();
        const when: When = str('wake_day') ?? (str('when') === 'later_today' ? 'later' : 'now');
        const next = continueFrom(c, title, { card: extra, step: stepPatch(), when, flash: true });
        if (!next) throw new Error('title is required');
        edits.push(`Finished "${c.title}" and added "${next.title}"${next.status === 'sleeping' ? ` for ${next.wakeDay}` : ''}`);
        return `Card ${c.id} marked done. Next step added with id ${next.id}.`;
      }
      case 'set_status': {
        const c = need(str('card_id'));
        const status = str('status') as 'done' | 'dropped' | 'active';
        putCards([status === 'active' ? reopen(c) : finish(c, status, Date.now())], true);
        edits.push(`Marked "${c.title}" ${status}`);
        return 'Status set.';
      }
      case 'remember': {
        const text = str('text');
        if (text) addLearnings([text]);
        edits.push('Saved a note to memory');
        return 'Saved.';
      }
      case 'add_person': {
        const added = addPeople([{ name: str('name') ?? '', role: str('role'), channel: str('channel') as 'chat' | 'email' | undefined }]);
        if (added.length) edits.push(`Added ${added[0].name} to your roster`);
        return added.length ? 'Person added.' : 'That person is already on the roster.';
      }
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  };

  return {
    phase: 'loading',
    loadError: null,
    user: null,
    backend: null,
    today: todayNow(),
    settings: emptySettings(),
    cards: [],
    ancestors: [],
    day: emptyDay(todayNow()),
    ritualClock: pausedClock(),
    screen: 'auto',
    flash: {},
    undo: null,
    planning: false,
    chatBusy: false,
    streamText: '',
    error: null,
    timer: null,
    peekId: null,
    continuing: null,
    asking: [],
    offering: null,
    added: null,
    drafting: null,
    tidying: [],
    tidyErrors: {},
    skipReady: null,

    async init(backend, user) {
      const today = todayNow();
      set({ phase: 'loading', backend, user, today, loadError: null });
      try {
        const data = await backend.load(today);
        const changed = rollover(data.cards, today);
        const byId = new Map(changed.map((c) => [c.id, c]));
        const rolled = data.cards.map((c) => byId.get(c.id) ?? c);
        const cards = rolled.filter((c) => c.status !== 'archived');
        if (changed.length) await backend.saveCards(changed);

        // A morning that starts with leftovers and nothing written yet opens on the tray.
        asks.clear();
        const hasTray = cards.some((c) => c.status === 'expiring') || morningSets({ cards, today }).length > 0;
        const ritualStep = !data.day.plan && hasTray && boardCards({ cards, today }).length === 0 ? 'tray' : data.day.ritualStep;

        set({
          phase: 'ready', settings: { ...data.settings, model: offeredModel(data.settings.model) }, cards, ancestors: rolled.filter((c) => c.status === 'archived'),
          day: { ...data.day, ritualStep }, ritualClock: pausedClock(data.day.ritualActiveMs ?? 0), undo: null, timer: null, peekId: null, continuing: null, asking: [], offering: null, added: null, drafting: null, tidying: [], tidyErrors: {}, skipReady: null,
        });
        // Card history reads the ancestors; the ritual can start while they load.
        void loadAncestors().catch(() => {});
      } catch (e) {
        set({ phase: 'failed', loadError: e instanceof Error ? e.message : 'Could not load your data.' });
      }
    },

    setScreen: (screen) => set({ screen }),
    // Going to a step from the plan list puts any suggestions off until the next morning.
    setPeek: (peekId) => set({ peekId, offering: null }),
    clearError: () => set({ error: null }),

    setRitualStep: (ritualStep) => putDay({ ritualStep }),
    startRitualClock: () => startClock(),

    tickRitualClock() {
      if (!clockRunning()) return;
      const ritualClock = tick(get().ritualClock, Date.now());
      set({ ritualClock });
      if (ritualClock.activeMs - (get().day.ritualActiveMs ?? 0) >= RITUAL_FLUSH_MS) putDay({ ritualActiveMs: ritualClock.activeMs });
    },

    pauseRitualClock() {
      if (!clockRunning()) return;
      const ritualClock = pause(get().ritualClock, Date.now());
      set({ ritualClock });
      if (ritualClock.activeMs !== get().day.ritualActiveMs) putDay({ ritualActiveMs: ritualClock.activeMs });
    },

    addCards(titles) {
      const today = get().today;
      const base = Date.now();
      const added = titles.map((t) => t.trim()).filter(Boolean).map((t, i) => ({ ...makeCard(today, t), createdAt: base + i }));
      putCards(added);
      for (const c of added) void tidy(c);
    },

    patchCard(id, patch) {
      const c = card(id);
      if (!c) return;
      const next = keepRevision(c, { ...c, ...patch }, 'edit', Date.now());
      putCards([next]);
      if (next.title === c.title) return;
      setTidyError(id, null);
      void tidy(next);
    },

    async shortenTitle(cardId) {
      const c = card(cardId);
      if (!c || get().tidying.includes(cardId)) return;
      // The 10 second count stops while Claude works. It starts over after, unless he had it off.
      const { timer } = get();
      if (timer?.cardId === cardId && timer.mode === 'ready') set({ timer: null });
      else if (!timer) set({ skipReady: cardId });
      await tidy(c, { force: true });
    },

    removeCard(id) {
      const c = card(id);
      if (!c) return;
      putCards([archive(c, 'Removed')]);
    },

    setDelegation(id, target, personId) {
      const c = card(id);
      if (!c) return;
      const keep = target !== 'none';
      putCards([{ ...c, target, personId: target === 'person' ? personId : undefined, how: keep ? c.how : undefined, confidence: keep ? c.confidence ?? 'medium' : undefined }]);
    },

    addPerson: (name) => personIdFor(name),

    trayFinish(id, status) {
      const c = card(id);
      if (!c) return;
      putCards([finish(c, status, Date.now())]);
      if (status === 'done') requestNext(id);
    },

    trayKeep(id, smallerTitle) {
      const c = card(id);
      if (!c || !smallerTitle.trim()) return;
      // The old card is archived; the smaller rewrite starts fresh on today's board but remembers its lineage.
      const next = successor(c, get().today, smallerTitle, { generation: c.generation + 1 });
      putCards([archive(c, 'Rewritten smaller'), next]);
      // His line leans on the old title, so Claude writes a title that reads on its own.
      void tidy(next, { smaller: true });
    },

    trayKeepAsIs(id) {
      const c = card(id);
      const back = c && keepAsIs(c, get().today, Date.now());
      if (back) putCards([back]);
    },

    trayHandOff(id, target, personId) {
      const c = card(id);
      if (!c) return;
      // The copy carries the original createdAt, the time its text was written (see canKeepAsIs).
      putCards([
        archive(c, 'Moved to today as a handoff'),
        successor(c, get().today, c.title, { createdAt: c.createdAt, target, personId: target === 'person' ? personId : undefined, confidence: 'medium' }),
      ]);
    },

    trayFollowUpToday(id) {
      const c = card(id);
      if (c) putCards(followUpNow(c));
    },

    trayFollowUpLater(id, date, scheduled) {
      const c = card(id);
      if (!c) return;
      // "Scheduled it" means a send later message goes out on `date`, so the card comes back the day after
      // to ask whether they responded. Otherwise it simply comes back on `date` as a reminder.
      const asleep = sleepUntil(c, scheduled ? addDays(date, 1) : date);
      putCards([keepRevision(c, { ...asleep, kind: scheduled ? 'responseCheck' : 'followup', note: followUpSubject(c) }, 'followUp', Date.now())]);
    },

    upcomingMove(id, day) {
      const c = card(id);
      if (c?.status === 'sleeping' && day > get().today) putCards([moveTo(c, day)]);
    },

    upcomingBringToday(id) {
      const c = card(id);
      if (c?.status !== 'sleeping') return;
      // A next step goes back on the board as is; a follow up becomes today's check in card.
      putCards(c.kind === 'task' ? [toBoard(c, get().today)] : followUpNow(c));
    },

    upcomingDrop(id) {
      const c = card(id);
      if (c?.status !== 'sleeping') return;
      putCards([archive(c, 'Dropped before its day')]);
    },

    upcomingReplied(id) {
      const c = card(id);
      if (c?.status !== 'sleeping' || c.kind === 'task') return;
      putCards([archive(c, 'They replied')]);
    },

    async buildPlan() {
      const s = get();
      if (s.planning) return;
      set({ planning: true, error: null });
      try {
        const result = await generatePlan(buildCtx(s));
        addPeople(result.newPeople);
        addLearnings(result.learnings);
        const now = Date.now();
        const ritualClock = pause(get().ritualClock, now);
        const ended = clockRunning() ? { ritualEndedAt: now, ritualActiveMs: ritualClock.activeMs } : {};
        set({ ritualClock });
        putDay({ plan: result.plan, chat: [], ...ended });
        set({ screen: 'auto', undo: null, peekId: null, added: null });
        void addTips(result.plan);
      } catch (e) {
        set({ error: explain(e) });
      } finally {
        set({ planning: false });
      }
    },

    dismissTips() {
      putPlan((p) => (p.tips ? { ...p, tips: { ...p.tips, dismissed: true } } : p));
    },

    finishStep(cardId, status) {
      const c = card(cardId);
      if (!c) return;
      putCards([finish(c, status, Date.now())]);
      leaveStage(cardId);
      set({ added: null });
      if (status === 'dropped') return;
      markStarted();
      get().askNext(cardId);
    },

    copiedStep(cardId) {
      // The draft is copied and the card stays open; its step goes to the end so the next one comes up.
      putPlan((p) => toEnd(p, cardId));
      markStarted();
      leaveStage(cardId);
      set({ added: null });
    },

    reopenCard(cardId) {
      const c = card(cardId);
      cancelAsk(cardId);
      if (c) putCards([reopen(c)]);
      set({ peekId: cardId, offering: null, added: null });
    },

    moveToDay(cardId, day) {
      const c = card(cardId);
      if (c?.status !== 'active' || day <= get().today) return;
      // The card sleeps until that day, then wakes into the tray (rollover rule 3).
      putCards([moveTo(c, day)]);
      leaveStage(cardId);
      set({ added: null });
    },
    editStepText: (cardId, text) => patchStep(cardId, { actionText: text }),

    acceptChallenge(cardId) {
      const s = get();
      const ch = s.day.plan?.challenges.find((c) => c.cardId === cardId);
      const c = card(cardId);
      if (!ch || !c) return;
      const personId = ch.proposedTarget === 'person' ? personIdFor(ch.personName) : undefined;
      putCards([{ ...c, target: ch.proposedTarget, personId, confidence: 'medium' }], true);
      putPlan((p) => {
        const step: PlanStep = { cardId, why: ch.suggestion, ...handoffAction(ch.proposedTarget, ch.personName, ch.draft) };
        // Handoffs go first: put it ahead of the first step that still needs him.
        const at = p.steps.findIndex((x) => x.cardId !== cardId && stepOpen(x, get().cards));
        return dismissed(insertAt(p, step, at), cardId);
      });
    },

    dismissChallenge: (cardId) => putPlan((p) => dismissed(p, cardId)),

    async addCardToPlan(line) {
      const title = line.trim();
      if (!title) return;
      const added = makeCard(get().today, title, { x: 0.5, y: 0.5, target: 'none' });
      putCards([added], true);
      // Claude places the card by its tidied title.
      await tidy(added);
      const c = card(added.id);
      if (c?.status !== 'active') return; // he finished or removed it meanwhile
      await get().sendChat(
        `I just added a card: "${c.title}" (id ${c.id}). It has a placeholder step at the end of the plan. Judge its aversion and importance, set a delegation target if one is obvious, write its ready action with update_step, and move it to where the ordering rule puts it. Do not touch finished steps. Do not add another card for it.`,
        `Added a card: ${c.title}`,
      );
    },

    startContinue(cardId) {
      if (!card(cardId)) return;
      // The form takes the stage, so a ready count for any step stops too.
      if (get().timer?.mode === 'ready') set({ timer: null });
      leaveStage(cardId);
      set({ continuing: cardId, offering: null, added: null });
    },

    // "Nothing more" on the form answers the suggestions too.
    cancelContinue() {
      const { continuing } = get();
      set({ continuing: null });
      if (continuing) get().dismissNext([continuing]);
    },

    async continueCard(cardId, line, handOff, when = 'now') {
      const old = card(cardId);
      const next = old && continueFrom(old, line, { when, card: handOffCard(handOff) });
      if (!next) return;
      // The ready action is written from the tidied title.
      await tidy(next);
      await writeReady(next, handOff);
    },

    askNext(cardId) {
      if (card(cardId)?.status !== 'done') return;
      // The options take the stage, so a ready count for any step stops too.
      if (get().timer?.mode === 'ready') set({ timer: null });
      set({ peekId: null, continuing: null, added: null, offering: cardId });
      requestNext(cardId);
    },

    putOffNext: () => set({ offering: null }),

    dismissNext(cardIds) {
      cardIds.forEach(cancelAsk);
      putCards(cardIds.map(card).filter((c): c is Card => !!c?.next).map(withoutNext));
      const { offering } = get();
      if (offering && cardIds.includes(offering)) set({ offering: null });
    },

    setOptionDay(cardId, id, day) {
      if (day < get().today) return;
      patchOption(cardId, id, { when: day === get().today ? 'later' : day });
    },

    rewordOption(cardId, id, title) {
      if (title.trim()) patchOption(cardId, id, { title: title.trim(), reworded: true });
    },

    async addOption(cardId, id) {
      const old = card(cardId);
      const option = old?.next?.options.find((o) => o.id === id);
      if (!old || !option) return;
      const onStage = get().offering === cardId;
      const when = landsOn(option.when, get().today, onStage);
      const handOff = option.target === 'none' ? undefined : { target: option.target, personId: option.personId };
      const next = continueFrom(old, option.title, {
        when,
        card: { ...handOffCard(handOff), ...(option.kind === 'followup' ? { kind: 'followup', note: followUpSubject(old) } : {}) },
      });
      if (!next) return;
      if (onStage) set({ added: { newId: next.id, title: next.title, when, old } });
      // Claude wrote the title, so it needs no tidying unless he reworded it.
      if (option.reworded) await tidy(next);
      await writeReady(next, handOff);
    },

    undoAdded() {
      const { added, timer, drafting } = get();
      if (!added) return;
      const made = card(added.newId);
      putCards([...(made ? [archive(made, 'Removed by undo')] : []), added.old]);
      set({
        added: null, peekId: null, continuing: null, offering: added.old.id,
        timer: timer?.mode === 'ready' || timer?.cardId === added.newId ? null : timer,
        drafting: drafting === added.newId ? null : drafting,
      });
    },

    stepShown(cardId) {
      // The suggestions or the next step form hold the stage, and a draft or title in the making is not ready to act on.
      if (offerHeld(get()) || get().continuing || get().drafting === cardId || get().tidying.includes(cardId)) return;
      if (get().skipReady === cardId) {
        set({ skipReady: null });
        return;
      }
      const { timer } = get();
      if (timer && timer.mode !== 'ready') return; // a running 5 minutes is never interrupted
      if (card(cardId)?.status !== 'active') {
        if (timer) set({ timer: null });
        return;
      }
      if (timer?.cardId === cardId) return;
      set({ timer: { cardId, startedAt: Date.now(), mode: 'ready', seconds: READY_SECONDS } });
    },

    startTimer(cardId) {
      const c = card(cardId);
      if (c && !c.startedAt) putCards([{ ...c, startedAt: Date.now() }]);
      markStarted();
      set({ added: null, timer: { cardId, startedAt: Date.now(), mode: 'down', seconds: 300 } });
    },
    timerRang: () => set((s) => (s.timer ? { timer: { ...s.timer, mode: 'rang' } } : {})),
    timerKeepGoing: () => set((s) => (s.timer ? { timer: { ...s.timer, mode: 'up' } } : {})),
    timerStop: () => set({ timer: null }),

    async sendChat(text, shown, ref) {
      const s = get();
      if (s.chatBusy || !text.trim()) return;
      const history = s.day.chat;
      const userMsg: ChatMessage = { role: 'user', text: shown ?? text, ...(ref ? { ref } : {}) };
      const before = snapshot();
      const edits: string[] = [];
      set({ chatBusy: true, streamText: '', error: null });
      putDay({ chat: [...history, userMsg] });
      try {
        const reply = await runChatTurn({
          ctx: () => buildCtx(get()),
          history,
          userText: text,
          ref,
          onText: (t) => set({ streamText: t }),
          exec: (name, input) => execTool(name, input, edits),
        });
        putDay({ chat: [...get().day.chat, { role: 'assistant', text: reply || (edits.length ? 'Done.' : ''), edits }] });
        if (edits.length) set({ undo: before });
      } catch (e) {
        if (edits.length) set({ undo: before });
        putDay({ chat: [...get().day.chat, { role: 'assistant', text: explain(e), edits }] });
      } finally {
        set({ chatBusy: false, streamText: '' });
      }
    },

    undoLast() {
      const s = get();
      const snap = s.undo;
      if (!snap) return;
      const old = new Map(snap.cards.map((c) => [c.id, c]));
      const current = new Set(s.cards.map((c) => c.id));
      const changed: Card[] = [];
      for (const c of s.cards) {
        const prev = old.get(c.id);
        if (!prev) changed.push(archive(c, 'Removed by undo')); // created by the agent
        else if (prev !== c) changed.push(prev);
      }
      for (const prev of snap.cards) if (!current.has(prev.id)) changed.push(prev);
      putCards(changed, true);
      set({ undo: null, offering: null, added: null });
      putDay({ plan: snap.plan, chat: [...get().day.chat, { role: 'assistant', text: 'Undone. The board and plan are back to how they were before my last change.' }] });
      putSettings({ roster: snap.roster, learnings: snap.learnings });
    },

    saveSettings: (patch) => putSettings(patch),
    loadArchived: () => live(get()).loadArchived(),

    restoreCard(c) {
      // It goes back unplaced, so the matrix asks where it stands today.
      putCards([{ ...toBoard(c, get().today), x: null, y: null, completedAt: undefined, endedAs: undefined }]);
    },
  };
});
