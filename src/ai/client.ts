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
  opts: {
    system: string;
    user: string;
    tool: Anthropic.Messages.Tool;
    maxTokens?: number;
    model?: string; // overrides the model chosen in settings, for small calls that run often
    effort?: 'low' | 'medium' | 'high';
    signal?: AbortSignal; // aborts the request, as for a timeout
  },
): Promise<T> {
  // Forced tool choice ("tool" or "any") is rejected by some models, so the tool is offered with
  // automatic choice and the instructions require it. If Claude answers in text anyway, ask once more.
  const client = claude(settings);
  const system = `${opts.system}\n\nRespond ONLY by calling the ${opts.tool.name} tool, exactly once. Do not write a text answer.`;
  const messages: Anthropic.Messages.MessageParam[] = [{ role: 'user', content: opts.user }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await client.messages.create({
      model: opts.model ?? settings.model,
      max_tokens: opts.maxTokens ?? 4000,
      system,
      messages,
      tools: [opts.tool],
      ...(opts.effort ? { output_config: { effort: opts.effort } } : {}),
    }, opts.signal ? { signal: opts.signal } : undefined);
    const block = res.content.find((b) => b.type === 'tool_use');
    if (block && block.type === 'tool_use') return block.input as T;
    if (res.stop_reason === 'max_tokens') break;
    messages.push(
      { role: 'assistant', content: res.content as Anthropic.Messages.ContentBlockParam[] },
      { role: 'user', content: `Call the ${opts.tool.name} tool now with your answer.` },
    );
  }
  throw new Error('Claude did not return a usable result. Try again.');
}

export function explain(err: unknown): string {
  if (err instanceof MissingKeyError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return 'Claude rejected the API key. Check it in Settings.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude is rate limiting this key. Wait a moment and try again.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Check your connection and try again.';
  if (err instanceof Anthropic.APIError) {
    // The SDK's message is the status and raw JSON; the sentence inside is the useful part.
    const inner = (err.error as { error?: { message?: string } } | undefined)?.error?.message;
    return inner ?? err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong talking to Claude.';
}
