import type { Card, Plan, PlanStep } from '../types';

/** The step a card gets when it joins a plan without one written for it. */
export function fallbackStep(card: Card): PlanStep {
  return {
    cardId: card.id,
    group: 'momentum',
    actionType: 'timer',
    actionText: 'Open what you need for this and do the first small piece.',
    why: 'Added to the plan as is.',
  };
}

/** `step` placed before index `at` (the end when `at` is negative), replacing any step the card already had. */
export function insertAt(plan: Plan, step: PlanStep, at: number): Plan {
  const old = plan.steps.findIndex((s) => s.cardId === step.cardId);
  const steps = plan.steps.filter((s) => s.cardId !== step.cardId);
  const index = at < 0 ? steps.length : old >= 0 && old < at ? at - 1 : at;
  steps.splice(Math.min(index, steps.length), 0, step);
  return { ...plan, steps };
}

/** The card's step moved to the end of the plan. */
export function toEnd(plan: Plan, cardId: string): Plan {
  const step = plan.steps.find((s) => s.cardId === cardId);
  return step ? insertAt(plan, step, -1) : plan;
}

/**
 * The plan matched to today's board: a step whose card left the board is removed, and an active
 * card without a step gets the fallback step at the end. Returns `plan` itself when nothing changed.
 */
export function syncSteps(plan: Plan, board: Card[]): Plan {
  const onBoard = new Set(board.map((c) => c.id));
  const kept = plan.steps.filter((s) => onBoard.has(s.cardId));
  const has = new Set(kept.map((s) => s.cardId));
  const added = board.filter((c) => c.status === 'active' && !has.has(c.id)).map(fallbackStep);
  if (added.length === 0 && kept.length === plan.steps.length) return plan;
  return { ...plan, steps: [...kept, ...added] };
}
