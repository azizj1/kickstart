import { structured } from './client';
import { describeContext, PRODUCT, type Ctx } from './context';
import type { Card, Day, Learning, Settings } from '../types';

const textTool = (name: string, description: string) => ({
  name,
  description,
  input_schema: { type: 'object' as const, properties: { text: { type: 'string' } }, required: ['text'] },
});

/** "Shrink it for me": a smaller version of a leftover card, sized to finish by end of day. */
export async function shrinkCard(ctx: Ctx, card: Card): Promise<string> {
  const r = await structured<{ text: string }>(ctx.settings, {
    system: `${PRODUCT}\n\nThe user avoided a task and it is about to expire. Rewrite it as a smaller task they can finish by the end of today. One short line, starting with a verb, concrete enough that "done" is obvious. Do not explain.`,
    user: `${describeContext(ctx)}\n\nThe leftover task: "${card.title}"${card.generation > 0 ? ` (already rewritten ${card.generation} time(s), so go smaller than before)` : ''}`,
    tool: textTool('smaller_task', 'The smaller task title.'),
    maxTokens: 300,
  });
  return r.text.trim();
}

/** A check in message for a handoff, meant to be scheduled with send later. */
export async function draftCheckIn(ctx: Ctx, card: Card, sendDay: Day): Promise<string> {
  const r = await structured<{ text: string }>(ctx.settings, {
    system: `${PRODUCT}\n\nThe user handed a task to someone earlier and wants to schedule a check in message. Write that message: short, friendly, specific about what was asked, easy to answer in one line.`,
    user: `${describeContext(ctx)}\n\nThe handoff: "${card.title}"${card.how ? ` (how: ${card.how})` : ''}. The message will be sent on ${sendDay}.`,
    tool: textTool('check_in_message', 'The message text only.'),
    maxTokens: 500,
  });
  return r.text.trim();
}

/** "Suggest one": the next small step after a card he just finished, toward the same bigger task. */
export async function suggestNext(ctx: Ctx, card: Card): Promise<string> {
  const r = await structured<{ text: string }>(ctx.settings, {
    system: `${PRODUCT}\n\nThe user just finished one small step of a bigger task and wants to keep going. Write the next small step toward the same goal. One short line, starting with a verb, small enough to start in 5 minutes, concrete enough that "done" is obvious. Do not explain.`,
    user: `${describeContext(ctx)}\n\nThe step just finished: "${card.title}" (card ${card.id}). Its earlier text on the board above shows the steps before it.`,
    tool: textTool('next_step', 'The next step title.'),
    maxTokens: 300,
  });
  return r.text.trim();
}

/** Past this, writing his own first step gives up and the step stays on the title. */
export const FIRST_STEP_TIMEOUT_MS = 12_000;

/**
 * The ready action for one card written outside the plan call: a message to the person, a prompt for
 * the AI, or, when the card is his own, one concrete first step he can do in 5 minutes.
 */
export async function draftReadyAction(ctx: Ctx, card: Card): Promise<string> {
  const own = card.target === 'none';
  const abort = new AbortController();
  const timeout = own ? setTimeout(() => abort.abort(), FIRST_STEP_TIMEOUT_MS) : undefined;
  const r = await structured<{ text: string }>(ctx.settings, {
    signal: own ? abort.signal : undefined,
    system: own
      ? `${PRODUCT}\n\nThe user is doing one card themselves. Write its ready action following the rules above: one concrete first step small enough to do in 5 minutes. One short line, starting with a verb. Output the text only.`
      : `${PRODUCT}\n\nThe user is handing off one card. Write its ready action for the card's target, following the rules above: a message for a person, a complete prompt for an AI. Output the text only.`,
    user: `${describeContext(ctx)}\n\n${own ? 'The card to start' : 'The card to hand off'}: ${card.id} "${card.title}"${card.context ? `\nIts context: ${card.context}` : ''}.`,
    tool: textTool('ready_action', 'The ready action text only.'),
    maxTokens: 1500,
  }).finally(() => clearTimeout(timeout));
  return r.text.trim();
}

/** The model for tidying typed task lines: it runs once per long card, so it is the small, cheap one. */
export const TIDY_MODEL = 'claude-haiku-5-5';
const TIDY_MIN_WORDS = 10;
/** Past this, tidying gives up and the card keeps the line as typed. */
export const TIDY_TIMEOUT_MS = 12_000;

/** A typed task line gets tidied when it is long or carries bracketed background. Short plain lines keep his words. */
export function needsTidy(line: string): boolean {
  return /[([]/.test(line) || line.trim().split(/\s+/).length >= TIDY_MIN_WORDS;
}

/** The card a line rewrites: its earlier titles, newest first, and the context it already carries. */
export interface Rewrites {
  titles: string[];
  context?: string;
}

const REWRITE_RULES = `
The line is a smaller rewrite of an earlier task, typed with the earlier task in mind, so on its own it can lean on words that are not in it ("just the intro", "call them first"). The earlier versions and the context the card already carries are given below. Split it into:
- title: the smaller step as one clear line, starting with a verb, that makes sense to someone who never saw the earlier versions. There is no word limit: cut filler, but keep every word the reader needs to understand the task. Name what it is about from the earlier versions. Keep the smaller scope of the line, never the size of the earlier task. Keep the user's own words where they fit. No parentheses.
- context: every fact from the line that the title leaves out, written as plain sentences that make sense on their own. Leave out what the card's context already says. Keep every number, name, date, and quote. Add nothing that is not in the line or the earlier versions. Empty when the title already says everything.`;

const DUMP_RULES = `
The user typed one task line in a hurry, often with background crammed into parentheses or brackets. Split it into:
- title: the task itself as one clear line, starting with a verb. There is no word limit: cut filler, but keep every word the reader needs to understand the task. Keep the user's own words where they fit. No parentheses.
- context: every other fact from the line, written as plain sentences that make sense on their own, without the title next to them. Resolve fragments using the rest of the line: "Jordan Lee (swim coach)" becomes "Jordan Lee is the coach at the swim club." and "(when it should be $120/mo/kid)" becomes "The standard rate is $120 per kid per month." Keep every number, name, date, and quote. Add nothing that is not in the line. Empty when the title already says everything.`;

/**
 * Splits a line into a short title and self contained context for Claude. With `rewrites`, the
 * line is a smaller rewrite of that card, and the title names its subject from the earlier versions.
 * Only what helps with names and terms is sent: about me, the roster, and learnings.
 * Rejects after TIDY_TIMEOUT_MS.
 */
export async function tidyCard(settings: Settings, line: string, rewrites?: Rewrites): Promise<{ title: string; context: string }> {
  const about = [
    '## About the user', settings.aboutMe.trim() || '(nothing written)',
    '', '## People they work with', settings.roster.map((p) => `- ${p.name}: ${p.role || 'role unknown'}`).join('\n') || '(none)',
    '', '## Known facts', settings.learnings.map((l) => `- ${l.text}`).join('\n') || '(none)',
  ].join('\n');
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), TIDY_TIMEOUT_MS);
  const r = await structured<{ title: string; context: string }>(settings, {
    signal: abort.signal,
    model: TIDY_MODEL,
    effort: 'low',
    system: `${PRODUCT}\n${rewrites ? REWRITE_RULES : DUMP_RULES}`,
    user: rewrites
      ? [
        about, '', '## Earlier versions, newest first', ...rewrites.titles.map((t) => `- ${t}`),
        '', "## The card's context", rewrites.context?.trim() || '(none)', '', '## The smaller rewrite', line,
      ].join('\n')
      : `${about}\n\nThe line:\n${line}`,
    tool: {
      name: 'tidy_card',
      description: 'The short title and the context for Claude.',
      input_schema: {
        type: 'object' as const,
        properties: { title: { type: 'string' }, context: { type: 'string' } },
        required: ['title', 'context'],
      },
    },
    maxTokens: 2000,
  }).finally(() => clearTimeout(timeout));
  return { title: r.title.trim(), context: r.context.trim() };
}

export const LEARNING_CAP = 30;

/** When memory grows past the cap, merge it down instead of letting it grow forever. */
export async function consolidateLearnings(settings: Settings, today: Day): Promise<Learning[]> {
  const r = await structured<{ entries: string[] }>(settings, {
    system: `You maintain a small memory of durable facts about a user for a daily planning tool. The list has grown too long. Merge overlapping entries, drop anything stale or one off, and keep what will still be useful next month. Return at most 18 entries, each one sentence.`,
    user: settings.learnings.map((l) => `- (${l.date}) ${l.text}`).join('\n'),
    tool: {
      name: 'consolidated_memory',
      description: 'The consolidated list.',
      input_schema: { type: 'object', properties: { entries: { type: 'array', items: { type: 'string' } } }, required: ['entries'] },
    },
    maxTokens: 2000,
  });
  return r.entries.filter((t) => t.trim()).map((text, i) => ({ id: `m${Date.now().toString(36)}${i}`, date: today, text: text.trim() }));
}
