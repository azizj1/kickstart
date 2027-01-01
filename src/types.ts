import type { NextOption } from './lib/nextOptions';

export type Day = string; // local calendar day, YYYY-MM-DD

export type Target = 'person' | 'workAi' | 'personalAi' | 'none';
export type Confidence = 'low' | 'medium' | 'high';
export type CardKind = 'task' | 'followup' | 'responseCheck';
export type CardStatus =
  | 'active' // on today's board, not finished
  | 'done'
  | 'dropped'
  | 'expiring' // in the Expiring tray
  | 'sleeping' // a follow up waiting for its wake day
  | 'archived';

export type RevisionReason = 'edit' | 'chat' | 'followUp' | 'tidy';

/** Text a card held before an in place edit replaced it. */
export interface Revision {
  title: string;
  note?: string;
  at: number; // when this text was replaced
  reason: RevisionReason; // what replaced it: his own edit, the chat agent, a follow up being scheduled, or Claude summarizing a long dump line
}

export interface Card {
  id: string;
  title: string;
  note?: string;
  kind: CardKind;
  status: CardStatus;
  boardDay: Day;
  createdAt: number;
  x: number | null; // aversion, 0 (don't mind) to 1 (dread it)
  y: number | null; // importance, 0 (low) to 1 (high)
  target: Target | null; // null means the delegation question is unanswered
  personId?: string;
  how?: string;
  context?: string; // background for Claude, kept out of the title
  confidence?: Confidence;
  expiringSince?: Day;
  wakeDay?: Day; // the day a sleeping card wakes into the tray; kept while it sits there
  parentId?: string;
  moves?: number; // how many times he moved this to a later day
  generation: number; // how many times this task has been rewritten to keep it
  revisions?: Revision[]; // earlier text of this same card, oldest first
  startedAt?: number;
  completedAt?: number;
  next?: NextSet; // on a finished card: suggested next steps he has not answered
  endedAs?: string; // what became of it, recorded when it is archived (shown on the Archive page)
}

/** The suggested next steps of one finished card. He adds one, or dismisses them all. */
export interface NextSet {
  options: NextOption[];
  shownDay?: Day; // the day the tray step showed it; it is gone on a later day's open
}

export interface Person {
  id: string;
  name: string;
  role: string;
  channel: 'chat' | 'email';
}

export interface Learning {
  id: string;
  date: Day;
  text: string;
}

export interface Settings {
  apiKey: string;
  model: string;
  aboutMe: string;
  workAiNotes: string;
  personalAiNotes: string;
  roster: Person[];
  learnings: Learning[];
  lastTip?: TipKind; // the kind of tip that came first last time, so the next plan starts with another
}

export type StepGroup = 'handoff' | 'hard_start' | 'momentum' | 'low_importance';
export type ActionType = 'message' | 'prompt' | 'timer' | 'none';
export type Verdict = 'delegate' | 'defer' | 'drop';

export interface PlanStep {
  cardId: string;
  group: StepGroup;
  actionType: ActionType;
  actionText: string; // drafted message, full prompt, or the 5 minute first step
  recipient?: string;
  why: string;
  verdict?: Verdict;
}

export interface Challenge {
  cardId: string;
  suggestion: string;
  proposedTarget: Exclude<Target, 'none'>;
  personName?: string;
  draft: string;
  dismissed?: boolean;
}

export type TipKind = 'getTo' | 'regret' | 'ceo' | 'yearAhead';

/** The day's tips, all about one card. He sees the first and can flip through the rest. */
export interface Tips {
  cardId: string;
  items: { kind: TipKind; text: string }[];
  dismissed?: boolean;
}

export interface Plan {
  summary: string;
  steps: PlanStep[];
  challenges: Challenge[];
  generatedAt: number;
  tips?: Tips; // arrive a few seconds after the plan
}

export type CardField = 'title' | 'action' | 'why';

/** Card text the user highlighted before writing a chat message. */
export interface ChatRef {
  cardId: string;
  title: string; // the card's title when the message was sent
  field?: CardField; // set when the whole highlight sits in one field
  quote: string; // the exact highlighted text
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  ref?: ChatRef;
  edits?: string[]; // short descriptions of what the agent changed
}

export type RitualStep = 'tray' | 'dump' | 'matrix' | 'delegate';

export interface DayDoc {
  day: Day;
  ritualStep: RitualStep;
  plan: Plan | null;
  chat: ChatMessage[];
  firstStartAt?: number;
  ritualStartedAt?: number; // first keystroke or card move of the morning
  ritualEndedAt?: number; // when the first plan was built
  ritualActiveMs?: number; // ritual time with the page open and visible, saved every so often while the clock runs
}

export const DEFAULT_MODEL = 'claude-opus-5-6';
export const MODELS = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6 (default)' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest)' },
];

/** The saved model, or the default when the menu no longer offers it. */
export const offeredModel = (id: string): string => (MODELS.some((m) => m.id === id) ? id : DEFAULT_MODEL);

export const emptySettings = (): Settings => ({
  apiKey: '',
  model: DEFAULT_MODEL,
  aboutMe: '',
  workAiNotes: '',
  personalAiNotes: '',
  roster: [],
  learnings: [],
});

export const emptyDay = (day: Day): DayDoc => ({ day, ritualStep: 'dump', plan: null, chat: [] });
