import type { Plan, Tip, TipKind } from '../types';

/** What the small heading on the tip says. */
export const TIP_NAME: Record<TipKind, string> = {
  getTo: 'Get to',
  regret: 'Which would you regret?',
  ceo: 'A CEO for the day',
  yearAhead: 'You, a year from now',
};

export const TIP_KINDS = Object.keys(TIP_NAME) as TipKind[];

/** A random kind of tip, never the one he got last. The app picks, since Claude would keep choosing favorites. */
export function pickTipKind(last?: TipKind, random: () => number = Math.random): TipKind {
  const pool = TIP_KINDS.filter((k) => k !== last);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/** How to write each kind, with examples. NAME is replaced with his first name. */
const GUIDE: Record<TipKind, string> = {
  getTo: `The idea: swap "have to" for "get to". The task is a privilege that most people do not have.
How to write it:
- Open with "It's not that you _have_ to" and the task, then "You _get_ to" and what the task really is underneath.
- Then widen it: who would love to have this problem, or what had to go right in the user's life for this task to exist.

Good, for "Automate the trading alerts":
It's not that you _have_ to automate the alerts. You _get_ to build a system that trades the way you would. Most people never trade at all, let alone write down their rules, let alone teach a machine to follow them.

Good, for "Write performance reviews for the team":
It's not that you _have_ to write these reviews. You _get_ to put into words what someone did well this year, and they may remember it for the rest of their career. Most people never have a manager who takes the time.

Bad: You get to write performance reviews today! What a great opportunity to grow as a leader.
Why it is bad: it is cheerful and empty. Nothing in it is about this task, so it could be pasted on any card.`,

  regret: `The idea: people work harder to avoid a loss than to get a gain. Show what is at stake by setting the worst case of doing the task beside the worst case of not doing it.
How to write it:
- "Worst case if you do this:" and a small, honest cost, such as a dull hour or an awkward call.
- "Worst case if you don't:" and the real loss, named as a thing that could happen: money, a date, someone's trust, a choice that stops being available.
- End with a question that makes the user choose, such as "Which one could you live with?"
- The loss must be true and likely. An inflated loss ends the conversation.

Good, for "Automate the trading alerts":
Worst case if you do this: you lose an afternoon to boring setup. Worst case if you don't: the market moves while you're in a meeting, and you find out about the exit after it's gone. Which one could you live with?

Good, for "Call the daycare about the billing mistake":
Worst case if you do this: ten awkward minutes on the phone. Worst case if you don't: they find it first, and it looks like you knew and kept quiet. Which one would bother you more?

Bad: If you don't do this, you could lose everything you've worked for. Don't let that happen!
Why it is bad: the loss is vague and blown up, and it gives an order instead of a choice.`,

  ceo: `The idea: the user steps outside themselves and works out how someone very competent would handle the task. The user must come up with the answer, because people follow through on a solution they thought of themselves.
How to write it:
- Questions ONLY. Never say what the CEO would do, and never hint at a right answer.
- Open with "What would a competent CEO do if they had your day, and" and the task "was on their list?"
- Then one or two questions that open up ways to attack THIS task: where they would start, what they would cut, who they would call, what "good enough by tonight" looks like.

Good, for "Automate the trading alerts":
What would a competent CEO do if they had your day, and "automate the trading alerts" was on their list? How would they tackle it? Which part would they refuse to keep doing by hand?

Good, for "Plan the team offsite":
What would a competent CEO do if they had your day, and the offsite was on their list? What would they decide in the first ten minutes? What would they never touch themselves?

Bad: A good CEO wouldn't keep watching the market by hand. They'd have the first alert written before their coffee got cold.
Why it is bad: it hands over the answer and sounds like a lecture. There is nothing left for the user to think about.`,

  yearAhead: `The idea: the user looks at the task through the eyes of who they will be a year from now, and works out what it is worth.
How to write it:
- Questions ONLY. Never answer for the user's future self.
- Open with "What would NAME a year from now want you to do?"
- Then ask whether they would want this kicked down the road again, in words that fit this task.
- End by asking what they would get from it being done today. Point the question at something real about the task.

Good, for "Automate the trading alerts":
What would NAME a year from now want you to do? Would he want you to kick the can on these alerts again? What would a whole year of not watching the screen be worth to him?

Good, for "Book the physical":
What would NAME a year from now want you to do? Would he be glad you waited another month? What would he get from you making one call today?

Bad: It's next December. You either spent the year checking the screen or spent one afternoon on alerts. Which one do you want to thank yourself for?
Why it is bad: it tells a story and then asks a question with only one answer, so there is nothing to think about.`,
};

const RULES = `Rules for every tip:
- It must be about THIS task. Use its details and context. If the tip would still make sense on a different card, rewrite it.
- Use only facts from the card, the user's notes, and what anyone would agree is true. Never invent a number, a result, a deadline, or praise. "Most people never do this" is fine only when it is plainly true.
- Talk to the user as "you", in plain spoken words, like a friend who knows them well. About as long as the good examples.
- No cheering, no exclamation marks, no scolding, no em dashes, no hyphens.
- Put _underscores_ around a word only when it needs stress. Use no other formatting.
- The examples show the shape. Do not reuse their sentences when the task is different.
- If the task touches someone's health, a death, or a crisis, do not talk about privilege or loss. Return an empty text.`;

/** The part of the plan prompt that asks for today's tip. Only the chosen kind is described, so the others cannot leak in. */
export function tipPrompt(kind: TipKind, name?: string): string {
  const guide = name
    ? GUIDE[kind].replaceAll('NAME', name)
    : GUIDE[kind].replaceAll('What would NAME a year from now want you to do?', 'What would you, a year from now, want you to do today?')
      .replaceAll('NAME', 'the user');
  return `Tip: also write one short tip that makes the user want to start the hard_start card. If there is no hard_start card, write it for the first step in your plan. Return that card's id with it.

Today's tip is "${TIP_NAME[kind]}".

${guide}

${RULES}`;
}

/**
 * The tip as Claude returned it, or undefined when it is empty or about the wrong card: it belongs to
 * the hard start, or to the first step on a day without one.
 */
export function readTip(raw: { card_id?: unknown; text?: unknown } | undefined, kind: TipKind, steps: Plan['steps']): Tip | undefined {
  const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
  const step = steps.find((s) => s.group === 'hard_start') ?? steps[0];
  if (!text || !step || raw?.card_id !== step.cardId) return undefined;
  return { kind, cardId: step.cardId, text };
}
