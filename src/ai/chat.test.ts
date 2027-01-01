import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from './context';
import { emptySettings, type Card } from '../types';

const sent: { system: string; messages: { role: string; content: unknown }[] }[] = [];
const replies: unknown[] = [];
vi.mock('./client', () => ({
  claude: () => ({
    messages: {
      stream: (req: (typeof sent)[number]) => {
        sent.push(structuredClone({ system: req.system, messages: req.messages }));
        return { on: () => {}, finalMessage: async () => replies.shift() };
      },
    },
  }),
}));

const { runChatTurn } = await import('./chat');

describe('a chat turn with tool calls', () => {
  beforeEach(() => {
    sent.length = 0;
    replies.length = 0;
  });

  it('only adds to the request between rounds, and returns the edited board in the tool result', async () => {
    let title = 'Old title';
    const ctx = (): Ctx => ({
      today: '2027-01-01', settings: emptySettings(), tray: [], plan: null,
      board: [{ id: 'a', title, kind: 'task', status: 'active', boardDay: '2027-01-01', createdAt: 0, x: 0.5, y: 0.5, target: 'none', generation: 0 } as Card],
    });
    const call = (id: string, name: string) => ({ type: 'tool_use', id, name, input: {} });
    const first = [{ type: 'thinking', thinking: '', signature: 'sig' }, call('1', 'update_card'), call('2', 'update_step')];
    replies.push(
      { stop_reason: 'tool_use', content: first },
      { stop_reason: 'tool_use', content: [call('3', 'remember')] },
      { stop_reason: 'end_turn', content: [] },
    );
    await runChatTurn({ ctx, history: [], userText: 'Rename it', onText: () => {}, exec: () => { title = 'New title'; return 'ok'; } });

    expect(sent).toHaveLength(3);
    expect(sent[0].system).toContain('Old title');
    for (let i = 1; i < sent.length; i++) {
      expect(sent[i].system).toBe(sent[i - 1].system);
      expect(sent[i].messages.slice(0, sent[i - 1].messages.length)).toEqual(sent[i - 1].messages);
    }
    expect(sent[1].messages[1].content).toEqual(first);
    const results = sent[1].messages[2].content as { content: string }[];
    expect(results[0].content).toBe('ok');
    expect(results[1].content).toContain('New title');
  });
});
