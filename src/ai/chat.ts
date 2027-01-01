import type Anthropic from '@anthropic-ai/sdk';
import { claude } from './client';
import { describeBoard, describeContext, MEMORY_RULES, PRODUCT, type Ctx } from './context';
import { withReference } from '../lib/chatRef';
import type { ChatMessage, ChatRef } from '../types';

const SYSTEM = `${PRODUCT}

You are the chat agent inside Kickstart. The user has a plan for today and is talking to you to change it. You are an editor, not an advisor: when they ask for a change, make it with your tools right away and then say what you did in a sentence or two. Do not ask for confirmation for edits; they have an undo button. Ask a question only when you truly cannot act without the answer.

Things you can do: reorder the plan, rewrite any drafted message or prompt, change who a card goes to, shrink a card by retitling it, split a card by retitling it and adding a new one, add cards, mark cards done or dropped, continue a finished card with its next step, and save durable learnings.

When the user says a card is done and names what comes next on the same task, use continue_card (one call) instead of set_status plus add_card: it links the next step to the finished card.

When a card is added after the plan exists, slot it in where the ordering rule puts it (handoffs first, then one hard start, then momentum, then low importance) without disturbing finished steps.

When you change a card's target, also update its step so the ready action matches the new target.

A user message may open with a card_reference block: the user highlighted that exact text on that card before writing. Treat the message as being about that card and act on it by its card id. When they ask for a change, change only the highlighted part and keep the rest of that field word for word. A reference on an earlier turn shows the text as it was then; the current state is what counts. The state below is from the start of this turn; after you use tools, their result carries the newer board and plan, which replace it.

Keep replies short. Plain text, no markdown headings.

${MEMORY_RULES} If the user corrects your tone or a fact about a person twice, save it.`;

const str = { type: 'string' as const };
const num01 = { type: 'number' as const, minimum: 0, maximum: 1 };
const stepProps = {
  group: { type: 'string' as const, enum: ['handoff', 'hard_start', 'momentum', 'low_importance'] },
  action_type: { type: 'string' as const, enum: ['message', 'prompt', 'timer', 'none'] },
  action_text: { ...str, description: 'Drafted message, full prompt, or the 5 minute first step' },
  recipient: { ...str, description: 'Person name, "Work AI", or "Personal AI"' },
  why: str,
  verdict: { type: 'string' as const, enum: ['delegate', 'defer', 'drop'] },
};
const cardProps = {
  title: str,
  target: { type: 'string' as const, enum: ['person', 'workAi', 'personalAi', 'none'] },
  person_name: { ...str, description: 'Roster name when target is person' },
  how: str,
  context: { ...str, description: 'Background the user gave about this task, kept out of the title' },
  confidence: { type: 'string' as const, enum: ['low', 'medium', 'high'] },
  aversion: num01,
  importance: num01,
};

export const CHAT_TOOLS: Anthropic.Messages.Tool[] = [
  {
    name: 'set_plan_order',
    description: 'Reorder the plan. Pass card ids in the new order. Steps you leave out keep their relative order after the ones you list.',
    input_schema: { type: 'object', properties: { card_ids: { type: 'array', items: str } }, required: ['card_ids'] },
  },
  {
    name: 'update_step',
    description: "Change a card's step in the plan: its ready action text, action type, recipient, group, reason, or verdict.",
    input_schema: { type: 'object', properties: { card_id: str, ...stepProps }, required: ['card_id'] },
  },
  {
    name: 'update_card',
    description: 'Change a card: title (to shrink or reword it), delegation target, person, how, confidence, or matrix position.',
    input_schema: { type: 'object', properties: { card_id: str, ...cardProps }, required: ['card_id'] },
  },
  {
    name: 'add_card',
    description: "Add a new card to today's board and slot its step into the plan. Use insert_before_card_id to place it; omit to put it at the end.",
    input_schema: {
      type: 'object',
      properties: { ...cardProps, ...stepProps, insert_before_card_id: str },
      required: ['title', 'aversion', 'importance', 'target', 'group', 'action_type', 'action_text', 'why'],
    },
  },
  {
    name: 'continue_card',
    description: "Mark a card done and add the next small step toward the same bigger task, linked to it. By default the new card takes the finished card's place in the plan as the user's own 5 minute step; pass target, action_type, action_text, and recipient to make it a handoff. when later_today puts it at the end of the plan. wake_day (YYYY-MM-DD, after today) saves it for that day instead: it leaves today's plan and comes back in the tray then.",
    input_schema: {
      type: 'object',
      properties: { card_id: str, ...cardProps, ...stepProps, when: { type: 'string', enum: ['now', 'later_today'] }, wake_day: str },
      required: ['card_id', 'title'],
    },
  },
  {
    name: 'set_status',
    description: 'Mark a card done, dropped, or put it back to active.',
    input_schema: { type: 'object', properties: { card_id: str, status: { type: 'string', enum: ['done', 'dropped', 'active'] } }, required: ['card_id', 'status'] },
  },
  {
    name: 'remember',
    description: 'Save one durable learning to memory for future sessions.',
    input_schema: { type: 'object', properties: { text: str }, required: ['text'] },
  },
  {
    name: 'add_person',
    description: 'Add a person to the roster.',
    input_schema: { type: 'object', properties: { name: str, role: str, channel: { type: 'string', enum: ['chat', 'email'] } }, required: ['name'] },
  },
];

export interface ChatTurn {
  ctx: () => Ctx; // read fresh each round, since tools change the board
  history: ChatMessage[];
  userText: string;
  ref?: ChatRef; // card text the user highlighted for this turn
  onText: (soFar: string) => void;
  /** Applies one tool call to the app. Returns a short result for Claude; throw to report a failure. */
  exec: (name: string, input: Record<string, unknown>) => string;
}

/** The day's chat as Claude reads it. Every user turn carries its card reference. */
export function chatMessages(history: ChatMessage[], userText: string, ref?: ChatRef): Anthropic.Messages.MessageParam[] {
  return [
    ...history.map((m): Anthropic.Messages.MessageParam => ({ role: m.role, content: withReference(m.text, m.ref) || '(no text)' })),
    { role: 'user', content: withReference(userText, ref) },
  ];
}

/** One user turn: stream Claude's reply, applying tool calls to the board as they come. */
export async function runChatTurn(turn: ChatTurn): Promise<string> {
  const settings = turn.ctx().settings;
  const client = claude(settings);
  const messages = chatMessages(turn.history, turn.userText, turn.ref);
  // Claude's thinking is tied to everything sent before it, so within a turn the request may only grow.
  // Rebuilding this prompt after a tool call makes the API reject the next round.
  const system = `${SYSTEM}\n\n# Current state\n${describeContext(turn.ctx())}`;

  let text = '';
  for (let round = 0; round < 8; round++) {
    const base = text ? text + '\n\n' : '';
    const stream = client.messages.stream({
      model: settings.model,
      max_tokens: 4000,
      system,
      messages,
      tools: CHAT_TOOLS,
    });
    let roundText = '';
    stream.on('text', (delta) => {
      roundText += delta;
      turn.onText(base + roundText);
    });
    const msg = await stream.finalMessage();
    if (roundText.trim()) text = base + roundText.trim();

    const calls = msg.content.filter((b) => b.type === 'tool_use');
    if (msg.stop_reason !== 'tool_use' || calls.length === 0) break;

    const results: Anthropic.Messages.ToolResultBlockParam[] = [];
    for (const call of calls) {
      if (call.type !== 'tool_use') continue;
      try {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: turn.exec(call.name, call.input as Record<string, unknown>) });
      } catch (e) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: e instanceof Error ? e.message : 'failed', is_error: true });
      }
    }
    // The edited board goes in the last tool result, since the system prompt still shows the old one.
    const last = results[results.length - 1];
    last.content = `${last.content}\n\n# State after these calls\n${describeBoard(turn.ctx())}`;
    messages.push({ role: 'assistant', content: msg.content as Anthropic.Messages.ContentBlockParam[] }, { role: 'user', content: results });
  }
  return text;
}
