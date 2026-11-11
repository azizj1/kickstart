import Anthropic from '@anthropic-ai/sdk';
import type { Settings } from '../types';

export class MissingKeyError extends Error {
  constructor() {
    super('Add your Claude API key in Settings first.');
  }
}

/**
 * Claude is called straight from the browser with the user's own key (plan.md section 6).
 * The key lives in the user's Firestore document, readable only by them.
 */
export function claude(settings: Settings): Anthropic {
  if (!settings.apiKey.trim()) throw new MissingKeyError();
  return new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true });
}

/** Ask Claude for one structured answer by forcing a single tool call. */
export async function structured<T>(
  settings: Settings,
  opts: { system: string; user: string; tool: Anthropic.Messages.Tool; maxTokens?: number },
): Promise<T> {
  const res = await claude(settings).messages.create({
    model: settings.model,
    max_tokens: opts.maxTokens ?? 4000,
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
    tools: [opts.tool],
    tool_choice: { type: 'tool', name: opts.tool.name },
  });
  const block = res.content.find((b) => b.type === 'tool_use');
  if (!block || block.type !== 'tool_use') throw new Error('Claude did not return a result. Try again.');
  return block.input as T;
}

export function explain(err: unknown): string {
  if (err instanceof MissingKeyError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return 'Claude rejected the API key. Check it in Settings.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude is rate limiting this key. Wait a moment and try again.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Check your connection and try again.';
  if (err instanceof Error) return err.message;
  return 'Something went wrong talking to Claude.';
}
