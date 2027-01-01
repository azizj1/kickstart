import type Anthropic from '@anthropic-ai/sdk';
import { structured } from './client';
import { describeContext, MEMORY_RULES, PRODUCT, type Ctx } from './context';
import { readTip, tipPrompt } from './tip';
import { fallbackStep } from '../lib/planSteps';
import type { ActionType, Challenge, Plan, PlanStep, StepGroup, TipKind, Verdict } from '../types';

const SYSTEM = `${PRODUCT}

You are building today's plan. Order the cards with this rule unless the user's notes say otherwise:

1. handoff: every card the user marked as delegatable (person, Work AI, Personal AI), highest confidence first. These take a minute each and then run in parallel while the user works.
2. hard_start: exactly ONE card, the most important high aversion task that only the user can do. If no card fits, skip this group.
3. momentum: the remaining important cards that only the user can do, easiest (lowest aversion) first.
4. low_importance: cards in the bottom half of importance that are not already handoffs. Each MUST get a verdict: delegate, defer, or drop. Be willing to say drop.

Include every card on today's board that has status "active" exactly once. Do not include cards that are done or dropped.

Challenges: you may challenge at most two "can't delegate" cards where you see a real, concrete way to hand it off. Only do this when you would bet on it. Give the suggestion in one sentence and a ready draft (message or prompt). Do not challenge the hard_start card unless the case is strong.

Lineage: a card "rewritten 2 times" or more has been dodged for days. Say so plainly in its "why" and push toward handing it off or dropping it. The same goes for a card "moved to a later day 2 times" or more.

If a card is marked "hand to a person (not named)", write the draft with a clear placeholder for the name and say in "why" who you would send it to.

"why" is one short sentence explaining why this step sits where it does.
"summary" is one or two sentences on the shape of the day, addressed to the user.

${MEMORY_RULES}
You may also list people who appear by name on the cards but are missing from the roster.`;

const TOOL: Anthropic.Messages.Tool = {
  name: 'submit_plan',
  description: "Submit today's ordered plan.",
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            card_id: { type: 'string' },
            group: { type: 'string', enum: ['handoff', 'hard_start', 'momentum', 'low_importance'] },
            action_type: { type: 'string', enum: ['message', 'prompt', 'timer', 'none'], description: 'message for a person, prompt for an AI, timer for a task only the user can do, none when the verdict is drop or defer' },
            action_text: { type: 'string', description: 'The drafted message, the full prompt, or the 5 minute first step. Empty when action_type is none.' },
            recipient: { type: 'string', description: 'Person name, "Work AI", or "Personal AI". Omit for timer steps.' },
            why: { type: 'string' },
            verdict: { type: 'string', enum: ['delegate', 'defer', 'drop'], description: 'Required for low_importance steps, omitted otherwise.' },
          },
          required: ['card_id', 'group', 'action_type', 'action_text', 'why'],
        },
      },
      challenges: {
        type: 'array',
        maxItems: 2,
        items: {
          type: 'object',
          properties: {
            card_id: { type: 'string' },
            suggestion: { type: 'string' },
            proposed_target: { type: 'string', enum: ['person', 'workAi', 'personalAi'] },
            person_name: { type: 'string' },
            draft: { type: 'string' },
          },
          required: ['card_id', 'suggestion', 'proposed_target', 'draft'],
        },
      },
      tip: {
        type: 'object',
        description: "Today's tip, written last, once the steps are settled.",
        properties: {
          card_id: { type: 'string', description: 'The hard_start card, or the first step when there is none.' },
          text: { type: 'string', description: 'The tip itself, with no heading.' },
        },
        required: ['card_id', 'text'],
      },
      learnings: { type: 'array', items: { type: 'string' }, description: 'New durable learnings for memory. Usually empty.' },
      new_people: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, role: { type: 'string' }, channel: { type: 'string', enum: ['chat', 'email'] } },
          required: ['name'],
        },
      },
    },
    required: ['summary', 'steps', 'challenges', 'tip', 'learnings'],
  },
};

interface RawPlan {
  summary: string;
  steps: { card_id: string; group: StepGroup; action_type: ActionType; action_text: string; recipient?: string; why: string; verdict?: Verdict }[];
  challenges: { card_id: string; suggestion: string; proposed_target: Challenge['proposedTarget']; person_name?: string; draft: string }[];
  tip?: { card_id?: string; text?: string };
  learnings?: string[];
  new_people?: { name: string; role?: string; channel?: 'chat' | 'email' }[];
}

export interface PlanResult {
  plan: Plan;
  learnings: string[];
  newPeople: { name: string; role: string; channel: 'chat' | 'email' }[];
}

export async function generatePlan(ctx: Ctx, tipKind: TipKind, name?: string): Promise<PlanResult> {
  const raw = await structured<RawPlan>(ctx.settings, {
    system: `${SYSTEM}\n\n${tipPrompt(tipKind, name)}`,
    user: describeContext({ ...ctx, plan: null }),
    tool: TOOL,
    maxTokens: 8000,
  });

  const open = new Map(ctx.board.filter((c) => c.status === 'active').map((c) => [c.id, c]));
  const seen = new Set<string>();
  const steps: PlanStep[] = [];
  for (const s of raw.steps ?? []) {
    if (!open.has(s.card_id) || seen.has(s.card_id)) continue;
    seen.add(s.card_id);
    steps.push({
      cardId: s.card_id,
      group: s.group,
      actionType: s.action_type,
      actionText: s.action_text ?? '',
      recipient: s.recipient,
      why: s.why ?? '',
      verdict: s.group === 'low_importance' ? s.verdict ?? 'defer' : undefined,
    });
  }
  for (const c of open.values()) if (!seen.has(c.id)) steps.push(fallbackStep(c));

  const challenges: Challenge[] = (raw.challenges ?? [])
    .filter((c) => open.has(c.card_id))
    .slice(0, 2)
    .map((c) => ({ cardId: c.card_id, suggestion: c.suggestion, proposedTarget: c.proposed_target, personName: c.person_name, draft: c.draft }));

  const tip = readTip(raw.tip, tipKind, steps);

  return {
    // Firestore rejects undefined, so a missing tip leaves no field.
    plan: { summary: raw.summary ?? '', steps, challenges, generatedAt: Date.now(), ...(tip && { tip }) },
    learnings: (raw.learnings ?? []).filter((t) => t.trim()),
    newPeople: (raw.new_people ?? []).filter((p) => p.name?.trim()).map((p) => ({ name: p.name.trim(), role: p.role ?? '', channel: p.channel ?? 'chat' })),
  };
}
