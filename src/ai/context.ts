import { cardHistory } from '../lib/history';
import type { Card, Day, Plan, Settings } from '../types';

export interface Ctx {
  today: Day;
  settings: Settings;
  board: Card[]; // today's cards
  tray: Card[];
  plan: Plan | null;
  lineage?: Card[]; // live cards plus archived ancestors, for each card's earlier text
}

const clip = (t: string) => (t.length > 140 ? t.slice(0, 140) + '...' : t);

const pct = (n: number | null) => (n === null ? 'unplaced' : `${Math.round(n * 100)}%`);

export function describeCard(c: Card, settings: Settings, lineage: Card[] = []): string {
  const parts = [`[${c.id}] "${c.title}"`, `aversion ${pct(c.x)}`, `importance ${pct(c.y)}`];
  if (c.target === 'person') {
    const p = settings.roster.find((r) => r.id === c.personId);
    parts.push(p ? `hand to person: ${p.name} (${p.role || 'role unknown'}, via ${p.channel})` : 'hand to a person (not named)');
  } else if (c.target === 'workAi') parts.push('hand to Work AI');
  else if (c.target === 'personalAi') parts.push('hand to Personal AI');
  else if (c.target === 'none') parts.push("can't delegate");
  else parts.push('delegation not answered');
  if (c.how) parts.push(`how: ${c.how}`);
  if (c.context) parts.push(`context from the user: ${c.context}`);
  if (c.confidence) parts.push(`confidence it lands: ${c.confidence}`);
  parts.push(`status: ${c.status}`);
  if (c.kind !== 'task') parts.push(c.kind === 'followup' ? 'this is a follow up on an earlier handoff' : 'checking whether they responded');
  if (c.generation > 0) parts.push(`rewritten ${c.generation} time${c.generation === 1 ? '' : 's'} to keep it alive`);
  if (c.moves) parts.push(`moved to a later day ${c.moves} time${c.moves === 1 ? '' : 's'}`);
  if (c.note) parts.push(`note: ${c.note}`);
  const earlier = cardHistory(c, lineage, settings.roster).slice(0, 3);
  if (earlier.length) parts.push(`earlier text, newest first: ${earlier.map((v) => JSON.stringify(clip(v.title))).join('; ')}`);
  return '- ' + parts.join(' | ');
}

/** The standing context sent with every Claude call: who he is, his people, his AIs, and what Claude has learned. */
export function describeContext(ctx: Ctx): string {
  const s = ctx.settings;
  const out: string[] = [];
  out.push(`Today is ${ctx.today}.`);
  out.push('', '## About the user (written by them)', s.aboutMe.trim() || '(nothing written yet)');
  out.push('', '## People they delegate to');
  out.push(s.roster.length ? s.roster.map((p) => `- ${p.name}: ${p.role || 'role unknown'}, reached by ${p.channel}`).join('\n') : '(roster is empty)');
  out.push('', '## Their Work AI (they paste prompts into it)', s.workAiNotes.trim() || '(no notes yet)');
  out.push('', '## Their Personal AI (they paste prompts into it)', s.personalAiNotes.trim() || '(no notes yet)');
  out.push('', '## What you have learned in earlier sessions');
  out.push(s.learnings.length ? s.learnings.map((l) => `- (${l.date}) ${l.text}`).join('\n') : '(nothing yet)');
  out.push('', describeBoard(ctx));
  return out.join('\n');
}

/** The part of the context that edits change: today's cards, the tray, and the plan. */
export function describeBoard(ctx: Ctx): string {
  const s = ctx.settings;
  const out: string[] = ["## Today's board"];
  out.push(ctx.board.length ? ctx.board.map((c) => describeCard(c, s, ctx.lineage)).join('\n') : '(empty)');
  if (ctx.tray.length) {
    out.push('', '## Expiring tray (left over from an earlier day; archived unless the user acts today)');
    out.push(ctx.tray.map((c) => describeCard(c, s, ctx.lineage)).join('\n'));
  }
  if (ctx.plan) {
    out.push('', '## Current plan, in order');
    out.push(`Summary: ${ctx.plan.summary}`);
    ctx.plan.steps.forEach((st, i) => {
      out.push(
        `${i + 1}. card ${st.cardId} | group ${st.group} | action ${st.actionType}` +
          (st.recipient ? ` to ${st.recipient}` : '') +
          (st.verdict ? ` | verdict ${st.verdict}` : '') +
          `\n   why: ${st.why}\n   action text: ${JSON.stringify(st.actionText)}`,
      );
    });
  }
  return out.join('\n');
}

export const PRODUCT = `Kickstart is a daily activation tool. Each morning the user lists things they do not want to do but should, places each on a matrix (aversion by importance), and answers how each could be delegated. Your job is to turn that into momentum: every task must end in a ready to fire first action.

The user's real problem is starting, not sorting. Be concrete and brief. Never moralize.

Ready actions by target:
- Person: a drafted message to that person, in the user's voice, ready to copy and send. Short, specific, with the ask and the deadline if one is known.
- Work AI: a complete, self contained prompt the user will paste into their work AI. Output ONLY the prompt text, nothing around it. Lean on what the Work AI notes say it can do. The work AI has not seen this board, so include the context it needs.
- Personal AI: same, for their personal AI.
- Can't delegate: one concrete first step small enough to do in 5 minutes (open the doc and write the three headings, not "work on the doc"). The app attaches a 5 minute timer.

You never send anything. The user copies and pastes.

Writing rules for every draft: plain natural language, the user's tone from "About the user", no em dashes, no filler.`;

export const MEMORY_RULES = `Memory: when the cards or conversation reveal something durable that would improve future drafts, record it as a learning. Good learnings: who a person is and how the user talks to them, what each AI is good at, recurring kinds of task and how the user handles them, corrections to tone or format. When the user's context on a card defines something lasting (an acronym, a process, a team, a tool, a person), save that definition; this is the main way the user teaches you. Never record today's tasks themselves, they are meant to expire. Do not repeat what is already in the learnings or in the user's own notes. Most days there is nothing new to learn; an empty list is normal.`;
