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

/** The ready action for a card he is handing off outside the plan call: a message to the person, or a prompt for the AI. */
export async function draftHandoff(ctx: Ctx, card: Card): Promise<string> {
  const r = await structured<{ text: string }>(ctx.settings, {
    system: `${PRODUCT}\n\nThe user is handing off one card. Write its ready action for the card's target, following the rules above: a message for a person, a complete prompt for an AI. Output the text only.`,
    user: `${describeContext(ctx)}\n\nThe card to hand off: ${card.id} "${card.title}".`,
    tool: textTool('ready_action', 'The message or prompt text only.'),
    maxTokens: 1500,
  });
  return r.text.trim();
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
