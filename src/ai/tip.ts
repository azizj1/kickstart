import type Anthropic from '@anthropic-ai/sdk';
import { structured } from './client';
import { describeContext, type Ctx } from './context';
import type { Card, PlanStep, TipKind, Tips } from '../types';

/** What the small heading on the tip says. */
export const TIP_NAME: Record<TipKind, string> = {
  getTo: 'Get to',
  regret: 'Which would you regret?',
  ceo: 'A CEO for the day',
  yearAhead: 'You, a year from now',
};

export const TIP_KINDS = Object.keys(TIP_NAME) as TipKind[];

/** The kind shown first: random, but never the one that came first last time. */
export function pickTipKind(last?: TipKind, random: () => number = Math.random): TipKind {
  const pool = TIP_KINDS.filter((k) => k !== last);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/** How to write each kind, with examples. NAME is replaced with his first name. */
const GUIDE: Record<TipKind, string> = {
  getTo: `The idea: swap "have to" for "get to". The task is a privilege that most people do not have.
How to write it:
- Open with "It's not that you _have_ to" and the task, then "You _get_ to" and what the task really is underneath.
- Make it about what the USER gets: how they will be seen and by whom, what they get to show off, how they grow, or what they have that most people do not. Someone else may benefit too, but say what that does for the user.

Good, for "Automate the trading alerts":
It's not that you _have_ to automate the alerts. You _get_ to build a system that trades the way you would. Most people never trade at all, let alone write down their rules, let alone teach a machine to follow them.

Good, for "Write performance reviews for the team":
It's not that you _have_ to write these reviews. You _get_ to put your team in the spotlight and show how good each person on it is. If they grow, you grow. And you _get_ to show the other managers how well you know your reports' work, and how technically involved you still are.

Bad: You get to write performance reviews today! What a great opportunity to grow as a leader.
Why it is bad: it is cheerful and empty. It never says what the user gets or who will notice, so it could be pasted on any card.`,

  regret: `The idea: people work harder to avoid a loss than to get a gain. Show what is at stake by setting the worst case of doing the task beside the worst case of not doing it.
How to write it:
- "Worst case if you do this:" and a small, honest cost, such as a dull hour or an awkward call.
- "Worst case if you don't:" and what the USER stands to lose, spelled out. Name how bad they could look and to whom, whose trust they could lose, and what it could cost in money, such as interest or a fee. Use the ones that fit, and stack two or three when they are real.
- End with a question that makes the user choose, such as "Which one could you live with?"
- Say the uncomfortable part out loud instead of hinting at it. But every loss must be one that could really happen with this task. Say "could" or "may" when it is not certain. An inflated loss ends the conversation.

Good, for "Automate the trading alerts":
Worst case if you do this: you lose an afternoon to boring setup. Worst case if you don't: the market moves while you're in a meeting, and you find out about the exit after it's gone. Which one could you live with?

Good, for "Call the daycare about the billing mistake":
Worst case if you do this: ten awkward minutes on the phone. Worst case if you don't: they find it first. Now you look like the parent who knew and said nothing, they stop trusting you, and you could owe all of it at once, maybe with interest. Which one could you live with?

Bad: If you don't do this, you could lose everything you've worked for. Don't let that happen!
Why it is bad: the loss is vague and blown up, and it gives an order instead of a choice.`,

  ceo: `The idea: the user steps outside themselves and works out how someone very competent would handle the task. The user must come up with the answer, because people follow through on a solution they thought of themselves.
How to write it:
- Questions ONLY. Never say what the CEO would do, and never hint at a right answer.
- Open with "What would a competent CEO do if they had your day, and" and the task "was on their list?"
- Then two questions that push toward HIGH AGENCY on this task. High agency means acting as if there is a way and finding it: going straight to the person who can decide, doing it in a fifth of the usual time, dropping a step everyone assumes is required, getting around whatever it is waiting on, or making the problem never come back. Pick the two that fit THIS task best and ask them in words that only make sense for it. Do not fall back on a stock question about what they would skip.

Good, for "Automate the trading alerts":
What would a competent CEO do if they had your day, and "automate the trading alerts" was on their list? How would they get one alert working tonight instead of planning the whole system for a month? Who has already built something like this, and how would they get a look at it today?

Good, for "Plan the team offsite":
What would a competent CEO do if they had your day, and the offsite was on their list? If they had one hour instead of two weeks, how would they still pull it off? Who would they call right now instead of waiting for a reply?

Good, for "Get the gutter fixed":
What would a competent CEO do if they had your day, and the leaking gutter was on their list? How would they have it fixed by Friday without ever climbing a ladder? What would they ask for so it never leaks again?

Bad: A good CEO wouldn't keep watching the market by hand. They'd have the first alert written before their coffee got cold.
Why it is bad: it hands over the answer and sounds like a lecture. There is nothing left for the user to think about.`,

  yearAhead: `The idea: the user looks at the task through the eyes of who they will be a year from now, and works out what it is worth.
How to write it:
- Questions ONLY. Never answer for the user's future self.
- Open with "What would NAME a year from now want you to do?"
- Then ask how they would FEEL if it was put off and the bad thing happened. Name the fear plainly: what could go wrong, get worse, or be missed because of the wait.
- End with something the user loves or cares about that waiting could cost them. Take it from their notes, learnings, or the card. If nothing there fits, use what the task itself is protecting.

Good, for "Automate the trading alerts":
What would NAME a year from now want you to do? How would he feel looking back at a year of exits he missed because you kicked the can on this again? How annoyed would he be that he is still stuck watching the screen?

Good, for "Book the physical", when the user's notes say they love jiu jitsu:
What would NAME a year from now want you to do? How would he feel if something serious could have been caught earlier, and wasn't? How annoyed would he be to miss weeks of jiu jitsu because you put off one phone call?

Bad: It's next December. You either spent the year checking the screen or spent one afternoon on alerts. Which one do you want to thank yourself for?
Why it is bad: it tells a story and then asks a question with only one answer, and it never names what could go wrong.`,
};

const RULES = `Rules for every tip:
- It must be about THIS task. Use its details and context. If the tip would still make sense on a different card, rewrite it.
- Use only facts from the card, the user's notes, and what anyone would agree is true. Never invent a number, a result, a deadline, or praise, and never work out a new number from the ones on the card: say "the whole gap", not a sum. "Most people never do this" is fine only when it is plainly true.
- Talk to the user as "you", in plain spoken words, like a friend who knows them well. About as long as the good examples.
- No cheering, no exclamation marks, no scolding, no em dashes, no hyphens.
- Put _underscores_ around a word only when it needs stress. Use no other formatting.
- The examples show the shape. Do not reuse their sentences when the task is different.
- Keep the user at the center: what they gain, what they could lose, how they will be seen.
- Booking a checkup or other routine care is fine. But if the card is about an illness someone already has, a death, or a crisis, leave every field empty.`;

/** The whole prompt. Without a name, the year from now tip speaks to "you". */
export function tipPrompt(name?: string): string {
  const guide = (kind: TipKind) => name
    ? GUIDE[kind].replaceAll('NAME', name)
    : GUIDE[kind].replaceAll('What would NAME a year from now want you to do?', 'What would you, a year from now, want you to do today?')
      .replaceAll('NAME', 'the user');
  return `Kickstart is a daily tool for starting tasks the user has been avoiding. They are about to start the one task on the board. Write four short tips that make them want to start it, one of each kind below. They see one at a time and can flip to the next.

${TIP_KINDS.map((k) => `## ${k}: "${TIP_NAME[k]}"\n${guide(k)}`).join('\n\n')}

## Rules
${RULES}
- Each of the four must make a different point about the task. If two lean on the same fact or the same fear, change one.`;
}

const TOOL: Anthropic.Messages.Tool = {
  name: 'submit_tips',
  description: 'Submit the four tips, each as plain text with no heading.',
  input_schema: {
    type: 'object',
    properties: Object.fromEntries(TIP_KINDS.map((k) => [k, { type: 'string', description: `The "${TIP_NAME[k]}" tip.` }])),
    required: TIP_KINDS,
  },
};

/** The step the tips are about: the hard start, or the first step on a day without one. */
export const tipStep = (steps: PlanStep[]): PlanStep | undefined => steps.find((s) => s.group === 'hard_start') ?? steps[0];

/** The tips Claude wrote, starting with `first` and then in the usual order. Undefined when it wrote none. */
export function readTips(raw: Partial<Record<TipKind, unknown>>, cardId: string, first: TipKind): Tips | undefined {
  const at = TIP_KINDS.indexOf(first);
  const items = [...TIP_KINDS.slice(at), ...TIP_KINDS.slice(0, at)].flatMap((kind) => {
    const text = raw[kind];
    return typeof text === 'string' && text.trim() ? [{ kind, text: text.trim() }] : [];
  });
  return items.length ? { cardId, items } : undefined;
}

/** Writes the tips for one card. Its own call, so a change to a tip can never change the plan. */
export async function writeTips(ctx: Ctx, card: Card, first: TipKind, name?: string): Promise<Tips | undefined> {
  const raw = await structured<Partial<Record<TipKind, unknown>>>(ctx.settings, {
    system: tipPrompt(name),
    user: describeContext({ ...ctx, board: [card], tray: [], plan: null }),
    tool: TOOL,
    maxTokens: 3000,
    effort: 'low', // about 5 seconds instead of 13, and the tips read as well
  });
  return readTips(raw, card.id, first);
}
