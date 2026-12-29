import { structured } from './client';
import { describeContext, PRODUCT, type Ctx } from './context';
import { addDays, prettyDay } from '../lib/dates';
import { CHECK_IN_WORKDAYS, readOptions, type NextOption, type RawOption } from '../lib/nextOptions';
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

/** Past this, suggesting next steps gives up. */
export const NEXT_TIMEOUT_MS = 12_000;

/** What could come next after the card he just finished: none, one, or a few to pick from. */
export async function suggestNextSteps(ctx: Ctx, done: Card): Promise<NextOption[]> {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), NEXT_TIMEOUT_MS);
  // Weekday names are spelled out, since working them out from a date is easy to get wrong.
  const days = Array.from({ length: 21 }, (_, i) => addDays(ctx.today, i)).map((d) => `${d} ${prettyDay(d)}`).join('\n');
  const r = await structured<{ steps: RawOption[] }>(ctx.settings, {
    signal: abort.signal,
    system: `${PRODUCT}

The user just marked one card done. Suggest what could come next because of it. They pick at most one, with one click.

* Return 0 to 3 steps, best first. Return one when only one makes sense. Return none when the task is simply finished: most errands are, and a made up step only adds clutter.
* Take the title at its word: "finish the last 8" means all 8 are finished. The exception is a card that names something that could have stopped it (a daily limit, a retry, a reply to wait for). "Done" then only means the user did what they could that day. The first step checks whether it went through, or tries again on the day that becomes possible. Leave out steps that only make sense once it went through.
* Preparing for something is not doing it. After prep for a talk, a call, or a visit, the next step is to have it, never what comes after it.
* No filler. Never suggest writing down what happened, saving a record, or rereading finished work the user did themselves.
* Performance reviews, ratings, pay, and other private facts about people are the user's alone. Never suggest showing them to a report or a coworker.
* Each step follows from the finished card. Never repeat a card already on the board or in the plan.
* title: one short line that makes sense on its own, starting with a verb, small enough to start in 5 minutes, concrete enough that "done" is obvious.
* kind: "followup" only for checking in with a person about something the user asked them for. Everything else is "task".
* when: "now" when it should happen right away, "today" when it can wait until later today, or a date (YYYY-MM-DD) when a later day fits better. Use the calendar below. Keep work off weekends.
* A message to a person: suggest a follow up, usually ${CHECK_IN_WORKDAYS} working days later, or earlier when a deadline calls for it. "Done" can mean the message was sent or that the person already answered. When you cannot tell, offer one step for each.
* A prompt to an AI: "done" means the result came back, so the next step is usually to review it or use it.
* target: who does the step. "none" means the user, and is the default. Use "person" with person_name only for someone they delegate to.`,
    user: `${describeContext(ctx)}\n\n## Calendar, starting today\n${days}\n\nThe card just finished: "${done.title}" (card ${done.id}).${done.context ? ` Its context: ${done.context}` : ''}${done.note ? ` It followed up on: ${done.note}` : ''}`,
    tool: {
      name: 'next_steps',
      description: 'The suggested next steps, best first. An empty list when nothing should follow.',
      input_schema: {
        type: 'object' as const,
        properties: {
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                kind: { type: 'string', enum: ['task', 'followup'] },
                when: { type: 'string', description: '"now", "today", or a date as YYYY-MM-DD' },
                target: { type: 'string', enum: ['none', 'person', 'workAi', 'personalAi'] },
                person_name: { type: 'string' },
              },
              required: ['title', 'kind', 'when', 'target'],
            },
          },
        },
        required: ['steps'],
      },
    },
    maxTokens: 1500,
  }).finally(() => clearTimeout(timeout));
  return readOptions(Array.isArray(r.steps) ? r.steps : [], done, ctx.today, ctx.settings.roster);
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

/** The stage and the dump list offer "Shorten title" on a long title he wrote. One Claude already wrote is left alone. */
export function canShorten(card: Card): boolean {
  return card.status === 'active' && needsTidy(card.title) && card.revisions?.at(-1)?.reason !== 'tidy';
}

/** Where a typed line comes from: the card's earlier titles, newest first, and the context it already carries. */
export interface Lineage {
  titles: string[];
  context?: string;
  /** The line is a smaller rewrite of the newest earlier title ("Keep, but smaller"). */
  smaller?: boolean;
}

/** One line on the product. The full description talks about drafting messages, which this job must not do. */
const TIDY_INTRO = 'Kickstart is a daily tool for starting tasks the user has been avoiding.';

/** No word limit on purpose: a number becomes the length to aim for. The examples vary in length instead. */
const TITLE_RULES = `Leave out reasons, feelings, the day's schedule, and background; they go in the context. Keep a detail that changes what to do. When the line lists several steps of one task, cover them all or name what they add up to. When it wanders, name what the user set out to do. A line that opens with a task is about that task, even if it drifts to another one; a line that opens with news or progress is about the step that follows. Keep the user's own words where they fit. No parentheses.`;

const TIDY_EXAMPLES = `
Examples of line and title:
- "Call Sam (plumber)" becomes "Call Sam"
- "ugh the dentist keeps calling, i should just book the cleaning already" becomes "Book the dentist cleaning"
- "figure out if we should fly or drive to chicago for the wedding since flights went up and the baby hates the car" becomes "Decide whether to fly or drive to Chicago for the wedding"

Only split the line. Never write a draft, a message, or advice.`;

const NEW_LINE_RULES = `
The user typed one task line in a hurry, often with background crammed into parentheses or brackets. Split it into:
- title: what to do and to what, starting with a verb, so it makes sense at a glance to someone who has not read the line. ${TITLE_RULES}
- context: every other fact from the line, written as plain sentences that make sense on their own, without the title next to them. Resolve fragments using the rest of the line: "Jordan Lee (swim coach)" becomes "Jordan Lee is the coach at the swim club." and "(when it should be $120/mo/kid)" becomes "The standard rate is $120 per kid per month." Keep every number, name, date, and quote. Add nothing that is not in the line. Empty when the title already says everything.
${TIDY_EXAMPLES}`;

const lineageRules = (smaller: boolean) => `
${smaller
    ? 'The line is a smaller rewrite of an earlier task, typed with the earlier task in mind, so on its own it can lean on words that are not in it ("just the intro", "call them first").'
    : 'The line is what the user wants to do now. It grew out of the earlier titles below and was typed with them in mind, so on its own it can lean on words that are not in it ("put it up", "call them first").'} The earlier titles and the context the card already carries are given below. Split the line into:
- title: ${smaller ? 'the smaller step' : 'what to do now and to what'}, starting with a verb, so it makes sense at a glance to someone who never saw the earlier titles. Use the earlier titles only to name what the line is about. ${smaller
    ? 'Keep the smaller scope of the line, never the size of the earlier task.'
    : 'Never bring back an earlier task, or a step the line does not mention.'} ${TITLE_RULES}
- context: every fact from the line that the title leaves out, written as plain sentences that make sense on their own. Leave out what the card's context already says. Keep every number, name, date, and quote. Add nothing that is not in the line or the earlier titles. Empty when the title already says everything.
${TIDY_EXAMPLES}`;

/**
 * Splits a line into a title that is easy to understand and self contained context for Claude.
 * With `lineage`, the title names its subject from the card's earlier titles.
 * Only what helps with names and terms is sent: about me, the roster, and learnings.
 * Rejects when the call fails or runs past TIDY_TIMEOUT_MS.
 */
export async function tidyCard(settings: Settings, line: string, lineage?: Lineage): Promise<{ title: string; context: string }> {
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
    system: `${TIDY_INTRO}\n${lineage ? lineageRules(!!lineage.smaller) : NEW_LINE_RULES}`,
    user: lineage
      ? [
        about, '', '## Earlier titles, newest first', ...lineage.titles.map((t) => `- ${t}`),
        '', "## The card's context", lineage.context?.trim() || '(none)', '', '## The line', line,
      ].join('\n')
      : `${about}\n\nThe line:\n${line}`,
    tool: {
      name: 'tidy_card',
      description: 'The title and the context for Claude.',
      input_schema: {
        type: 'object' as const,
        properties: { title: { type: 'string' }, context: { type: 'string' } },
        required: ['title', 'context'],
      },
    },
    maxTokens: 2000,
  }).catch((e) => {
    throw abort.signal.aborted ? new Error(`Claude took longer than ${TIDY_TIMEOUT_MS / 1000} seconds.`) : e;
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
