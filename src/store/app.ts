import { create } from 'zustand';
import type { AppUser } from '../firebase';
import type { Backend } from './storage';
import { addDays, newId, today as todayNow } from '../lib/dates';
import { keepAsIs, rollover } from '../lib/rollover';
import { pause, pausedClock, RITUAL_FLUSH_MS, tick, type RitualClock } from '../lib/ritualClock';
import { keepRevision } from '../lib/history';
import { explain } from '../ai/client';
import type { Ctx } from '../ai/context';
import { fallbackStep, generatePlan } from '../ai/plan';
import { runChatTurn } from '../ai/chat';
import { consolidateLearnings, draftHandoff, LEARNING_CAP, needsTidy, tidyCard } from '../ai/small';
import {
  emptyDay, emptySettings,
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

/** When a next step shows up: on the stage now, at the end of today's plan, or in the tray on a later day. */
export type When = 'now' | 'later' | Day;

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
  drafting: string | null; // a card whose handoff draft Claude is writing
  tidying: string[]; // cards whose dump line Claude is splitting into a title and context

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
  removeCard(id: string): void;
  setDelegation(id: string, target: Target, personId?: string): void;

  // tray
  trayFinish(id: string, status: 'done' | 'dropped'): void;
  trayKeep(id: string, smallerTitle: string): void;
  trayKeepAsIs(id: string): void;
  trayHandOff(id: string, target: Exclude<Target, 'none'>, personId?: string): void;
  trayFollowUpToday(id: string): void;
  trayFollowUpLater(id: string, date: Day, scheduled: boolean): void;
  trayConvert(id: string, title: string): void;

  // Upcoming page: sleeping cards before their wake day
  upcomingMove(id: string, day: Day): void;
  upcomingBringToday(id: string): void;
  upcomingDrop(id: string): void;

  // plan and focus
  buildPlan(): Promise<void>;
  finishStep(cardId: string, status: 'done' | 'dropped'): void;
  copiedStep(cardId: string): void;
  reopenCard(cardId: string): void;
  moveToDay(cardId: string, day: Day): void;
  editStepText(cardId: string, text: string): void;
  acceptChallenge(cardId: string): void;
  dismissChallenge(cardId: string): void;
  addCardToPlan(title: string): Promise<void>;

  // done, next step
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

const makeCard = (today: Day, title: string, extra: Partial<Card> = {}): Card => ({
  id: newId(),
  title: title.trim(),
  kind: 'task',
  status: 'active',
  boardDay: today,
  createdAt: Date.now(),
  x: null,
  y: null,
  target: null,
  generation: 0,
  ...extra,
});

const targetLabel = (t: Target | null) =>
  t === 'person' ? 'a person' : t === 'workAi' ? 'Work AI' : t === 'personalAi' ? 'Personal AI' : "can't delegate";

export const useApp = create<State>((set, get) => {
  /** Merge changed cards into state, persist them, and flash them if asked. */
  const putCards = (changed: Card[], flash = false) => {
    if (changed.length === 0) return;
    const byId = new Map(changed.map((c) => [c.id, c]));
    const s = get();
    const merged = s.cards.map((c) => byId.get(c.id) ?? c);
    for (const c of changed) if (!s.cards.some((x) => x.id === c.id)) merged.push(c);
    const now = Date.now();
    // An archived card stays reachable as an ancestor; a card that came back to life leaves that list.
    const archived = changed.filter((c) => c.status === 'archived');
    const touched = archived.length > 0 || s.ancestors.some((a) => byId.has(a.id));
    set({
      cards: merged,
      ancestors: touched ? [...s.ancestors.filter((a) => !byId.has(a.id)), ...archived] : s.ancestors,
      flash: flash ? { ...s.flash, ...Object.fromEntries(changed.map((c) => [c.id, now])) } : s.flash,
    });
    void live(get()).saveCards(changed).catch(reportSave);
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
    if (plan) putDay({ plan: fn(plan) });
  };

  const patchStep = (cardId: string, patch: Partial<PlanStep>) =>
    putPlan((p) => ({ ...p, steps: p.steps.map((st) => (st.cardId === cardId ? { ...st, ...patch } : st)) }));

  /** The delegated card is archived and a follow up card for it goes on today's board. */
  const followUpNow = (c: Card): Card[] => {
    const person = get().settings.roster.find((p) => p.id === c.personId);
    const who = person?.name ?? (c.target === 'workAi' ? 'Work AI' : c.target === 'personalAi' ? 'Personal AI' : 'them');
    const base = c.kind === 'task' ? c.title : c.note ?? c.title;
    return [
      { ...c, status: 'archived', endedAs: 'Followed up' },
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
   * "Done, next step": `old` is finished and a new card that descends from it carries the next small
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
    const sleeps = when !== 'now' && when !== 'later' && when > s.today;
    const next = makeCard(s.today, title, {
      parentId: old.id, generation: old.generation, x: old.x, y: old.y, target: 'none',
      ...(old.context ? { context: old.context } : {}),
      ...opts.card,
      ...(sleeps ? { status: 'sleeping' as const, wakeDay: when } : {}),
    });
    putCards([{ ...old, status: 'done', completedAt: old.completedAt ?? now, endedAs: 'Done, continued with a next step' }, next], opts.flash);
    if (!sleeps) {
      const step: PlanStep = {
        cardId: next.id, group: 'momentum', actionType: 'timer', actionText: title,
        why: `Next step after "${old.title}".`, ...opts.step,
      };
      putPlan((p) => {
        const at = when === 'later' ? -1 : p.steps.findIndex((st) => st.cardId === old.id);
        const steps = [...p.steps];
        steps.splice(at < 0 ? steps.length : at + 1, 0, step);
        return { ...p, steps };
      });
    }
    if (get().timer?.cardId === old.id) set({ timer: null });
    set({ continuing: null, peekId: sleeps || when === 'later' ? null : next.id });
    return next;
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
        putPlan((p) => {
          const at = before ? p.steps.findIndex((s) => s.cardId === before) : -1;
          const steps = [...p.steps];
          steps.splice(at < 0 ? steps.length : at, 0, step);
          return { ...p, steps };
        });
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
        putCards([{ ...c, status, completedAt: status === 'done' ? Date.now() : undefined }], true);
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
    drafting: null,
    tidying: [],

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

        const hasTray = cards.some((c) => c.status === 'expiring');
        let ritualStep = data.day.ritualStep;
        if (!data.day.plan && hasTray && boardCards({ cards, today }).length === 0) ritualStep = 'tray';
        if (ritualStep === 'tray' && !hasTray) ritualStep = 'dump';

        set({
          phase: 'ready', settings: data.settings, cards, ancestors: rolled.filter((c) => c.status === 'archived'),
          day: { ...data.day, ritualStep }, ritualClock: pausedClock(data.day.ritualActiveMs ?? 0), undo: null, timer: null, peekId: null, continuing: null, drafting: null,
        });
        // Card history reads the ancestors; the ritual can start while they load.
        void loadAncestors().catch(() => {});
      } catch (e) {
        set({ phase: 'failed', loadError: e instanceof Error ? e.message : 'Could not load your data.' });
      }
    },

    setScreen: (screen) => set({ screen }),
    setPeek: (peekId) => set({ peekId }),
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
      // Long lines get a short title and their background moved to the context. Without a key, or when
      // the call fails, the card keeps its text as typed.
      if (!get().settings.apiKey.trim()) return;
      for (const c of added.filter((x) => needsTidy(x.title))) {
        set({ tidying: [...get().tidying, c.id] });
        tidyCard(get().settings, c.title)
          .then(({ title, context }) => {
            const now = card(c.id);
            if (!now || now.title !== c.title || !title) return;
            const merged = [now.context, context].filter(Boolean).join('\n');
            putCards([keepRevision(now, { ...now, title, context: merged || undefined }, 'tidy', Date.now())]);
          })
          .catch(() => {})
          .finally(() => set({ tidying: get().tidying.filter((id) => id !== c.id) }));
      }
    },

    patchCard(id, patch) {
      const c = card(id);
      if (c) putCards([keepRevision(c, { ...c, ...patch }, 'edit', Date.now())]);
    },

    removeCard(id) {
      const c = card(id);
      if (!c) return;
      putCards([{ ...c, status: 'archived', endedAs: 'Removed' }]);
      set({ cards: get().cards.filter((x) => x.id !== id) });
      putPlan((p) => ({ ...p, steps: p.steps.filter((s) => s.cardId !== id) }));
    },

    setDelegation(id, target, personId) {
      const c = card(id);
      if (!c) return;
      const keep = target !== 'none';
      putCards([{ ...c, target, personId: target === 'person' ? personId : undefined, how: keep ? c.how : undefined, confidence: keep ? c.confidence ?? 'medium' : undefined }]);
    },

    trayFinish(id, status) {
      const c = card(id);
      if (c) putCards([{ ...c, status, completedAt: status === 'done' ? Date.now() : undefined }]);
    },

    trayKeep(id, smallerTitle) {
      const c = card(id);
      if (!c || !smallerTitle.trim()) return;
      // The old card is archived; the smaller rewrite starts fresh on today's board but remembers its lineage.
      putCards([
        { ...c, status: 'archived', endedAs: 'Rewritten smaller' },
        makeCard(get().today, smallerTitle, { parentId: c.id, generation: c.generation + 1, context: c.context }),
      ]);
    },

    trayKeepAsIs(id) {
      const c = card(id);
      const back = c && keepAsIs(c, get().today, Date.now());
      if (!back) return;
      putCards([back]);
      // If today's plan already exists, give the kept card a step so it shows up in the focus view.
      putPlan((p) => (p.steps.some((s) => s.cardId === back.id) ? p : { ...p, steps: [...p.steps, fallbackStep(back)] }));
    },

    trayHandOff(id, target, personId) {
      const c = card(id);
      if (!c) return;
      // The copy carries the original createdAt, the time its text was written (see canKeepAsIs).
      putCards([
        { ...c, status: 'archived', endedAs: 'Moved to today as a handoff' },
        makeCard(get().today, c.title, { createdAt: c.createdAt, parentId: c.id, generation: c.generation, context: c.context, target, personId: target === 'person' ? personId : undefined, confidence: 'medium' }),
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
      putCards([keepRevision(c, {
        ...c,
        status: 'sleeping',
        kind: scheduled ? 'responseCheck' : 'followup',
        note: c.kind === 'task' ? c.title : c.note,
        wakeDay: scheduled ? addDays(date, 1) : date,
        expiringSince: undefined,
        expiringFrom: undefined,
      }, 'followUp', Date.now())]);
    },

    trayConvert(id, title) {
      const c = card(id);
      if (!c || !title.trim()) return;
      // The old card is marked done and stays as history; the new task starts fresh on today's board and
      // descends from it. Generation counts keep rewrites, so it carries over unchanged.
      putCards([
        { ...c, status: 'done', completedAt: Date.now(), endedAs: 'Done, turned into a new task' },
        makeCard(get().today, title, { parentId: c.id, generation: c.generation, context: c.context }),
      ]);
    },

    upcomingMove(id, day) {
      const c = card(id);
      if (c?.status === 'sleeping' && day > get().today) putCards([{ ...c, wakeDay: day, moves: (c.moves ?? 0) + 1 }]);
    },

    upcomingBringToday(id) {
      const c = card(id);
      if (c?.status !== 'sleeping') return;
      // A next step goes back on the board as is; a follow up becomes today's check in card.
      const changed: Card[] = c.kind === 'task'
        ? [{ ...c, status: 'active', boardDay: get().today, wakeDay: undefined }]
        : followUpNow(c);
      putCards(changed);
      const back = changed[changed.length - 1];
      putPlan((p) => ({ ...p, steps: [...p.steps, fallbackStep(back)] }));
    },

    upcomingDrop(id) {
      const c = card(id);
      if (c?.status !== 'sleeping') return;
      putCards([{ ...c, status: 'archived', endedAs: 'Dropped before its day' }]);
      set({ cards: get().cards.filter((x) => x.id !== id) });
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
        set({ screen: 'auto', undo: null, peekId: null });
      } catch (e) {
        set({ error: explain(e) });
      } finally {
        set({ planning: false });
      }
    },

    finishStep(cardId, status) {
      const c = card(cardId);
      if (!c) return;
      const now = Date.now();
      putCards([{ ...c, status, completedAt: status === 'done' ? now : c.completedAt }]);
      if (status !== 'dropped') markStarted();
      if (get().timer?.cardId === cardId) set({ timer: null });
      set({ peekId: null });
    },

    copiedStep(cardId) {
      // The draft is copied and the card stays open; its step goes to the end so the next one comes up.
      putPlan((p) => {
        const step = p.steps.find((s) => s.cardId === cardId);
        return step ? { ...p, steps: [...p.steps.filter((s) => s.cardId !== cardId), step] } : p;
      });
      markStarted();
      if (get().timer?.cardId === cardId) set({ timer: null });
      set({ peekId: null });
    },

    reopenCard(cardId) {
      const c = card(cardId);
      if (c) putCards([{ ...c, status: 'active' }]);
      set({ peekId: cardId });
    },

    moveToDay(cardId, day) {
      const c = card(cardId);
      if (c?.status !== 'active' || day <= get().today) return;
      // The card sleeps until that day, then wakes into the tray (rollover rule 3).
      putCards([{ ...c, status: 'sleeping', wakeDay: day, moves: (c.moves ?? 0) + 1 }]);
      putPlan((p) => ({ ...p, steps: p.steps.filter((s) => s.cardId !== cardId) }));
      if (get().timer?.cardId === cardId) set({ timer: null });
      set({ peekId: null });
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
        const step: PlanStep = {
          cardId,
          group: 'handoff',
          actionType: ch.proposedTarget === 'person' ? 'message' : 'prompt',
          actionText: ch.draft,
          recipient: ch.proposedTarget === 'person' ? ch.personName : targetLabel(ch.proposedTarget),
          why: ch.suggestion,
        };
        // Handoffs go first: put it ahead of the first step that still needs him.
        const rest = p.steps.filter((x) => x.cardId !== cardId);
        const at = rest.findIndex((x) => stepOpen(x, get().cards));
        rest.splice(at < 0 ? rest.length : at, 0, step);
        return { ...p, steps: rest, challenges: p.challenges.map((x) => (x.cardId === cardId ? { ...x, dismissed: true } : x)) };
      });
    },

    dismissChallenge: (cardId) =>
      putPlan((p) => ({ ...p, challenges: p.challenges.map((x) => (x.cardId === cardId ? { ...x, dismissed: true } : x)) })),

    async addCardToPlan(line) {
      const title = line.trim();
      if (!title) return;
      const c = makeCard(get().today, title, { x: 0.5, y: 0.5, target: 'none' });
      putCards([c], true);
      putPlan((p) => ({ ...p, steps: [...p.steps, fallbackStep(c)] }));
      await get().sendChat(
        `I just added a card: "${c.title}" (id ${c.id}). It has a placeholder step at the end of the plan. Judge its aversion and importance, set a delegation target if one is obvious, write its ready action with update_step, and move it to where the ordering rule puts it. Do not touch finished steps. Do not add another card for it.`,
        `Added a card: ${c.title}`,
      );
    },

    startContinue(cardId) {
      const c = card(cardId);
      if (!c) return;
      if (c.status === 'active') {
        putCards([{ ...c, status: 'done', completedAt: Date.now() }]);
        markStarted();
      }
      const { timer } = get();
      if (timer && (timer.cardId === cardId || timer.mode === 'ready')) set({ timer: null });
      set({ continuing: cardId, peekId: null });
    },

    cancelContinue: () => set({ continuing: null }),

    async continueCard(cardId, line, handOff, when = 'now') {
      const old = card(cardId);
      if (!old) return;
      const person = handOff?.target === 'person' ? get().settings.roster.find((p) => p.id === handOff.personId) : undefined;
      const next = continueFrom(old, line, {
        when,
        card: handOff ? { target: handOff.target, personId: person?.id, confidence: 'medium' } : {},
      });
      // A card saved for a later day gets its draft from that day's plan.
      if (!next || !handOff || next.status === 'sleeping') return;
      set({ drafting: next.id, error: null });
      try {
        const text = await draftHandoff(buildCtx(get()), next);
        patchStep(next.id, {
          group: 'handoff',
          actionType: handOff.target === 'person' ? 'message' : 'prompt',
          actionText: text,
          recipient: person?.name ?? (handOff.target === 'person' ? undefined : targetLabel(handOff.target)),
        });
      } catch (e) {
        set({ error: explain(e) });
      } finally {
        if (get().drafting === next.id) set({ drafting: null });
      }
    },

    stepShown(cardId) {
      // The next step form holds the stage, and a draft in the making is not ready to act on.
      if (get().continuing || get().drafting === cardId) return;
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
      set({ timer: { cardId, startedAt: Date.now(), mode: 'down', seconds: 300 } });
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
      const changed: Card[] = [];
      for (const c of s.cards) {
        const prev = old.get(c.id);
        if (!prev) changed.push({ ...c, status: 'archived', endedAs: 'Removed by undo' }); // created by the agent
        else if (prev !== c) changed.push(prev);
      }
      putCards(changed, true);
      set({ cards: get().cards.filter((c) => c.status !== 'archived'), undo: null });
      putDay({ plan: snap.plan, chat: [...get().day.chat, { role: 'assistant', text: 'Undone. The board and plan are back to how they were before my last change.' }] });
      putSettings({ roster: snap.roster, learnings: snap.learnings });
    },

    saveSettings: (patch) => putSettings(patch),
    loadArchived: () => live(get()).loadArchived(),

    restoreCard(c) {
      const back: Card = { ...c, status: 'active', boardDay: get().today, x: null, y: null, expiringSince: undefined, expiringFrom: undefined, wakeDay: undefined, completedAt: undefined, endedAs: undefined };
      putCards([back]);
      // If today's plan already exists, give the restored card a step so it shows up in the focus view.
      putPlan((p) => (p.steps.some((s) => s.cardId === back.id) ? p : { ...p, steps: [...p.steps, fallbackStep(back)] }));
    },
  };
});
