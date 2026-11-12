import type { CardField, ChatRef } from '../types';

/** What each card field is to the chat agent, and the tool input that changes it. */
const FIELD_LABEL: Record<CardField, string> = {
  title: 'card title (changed with update_card title)',
  action: 'step action text (changed with update_step action_text)',
  why: 'step reason (changed with update_step why)',
};

const isField = (v: string | null | undefined): v is CardField => !!v && v in FIELD_LABEL;

/** The part of a DOM node this module reads. Real nodes satisfy it. */
export interface NodeLike {
  parentNode: NodeLike | null;
  getAttribute?: (name: string) => string | null;
}

export interface CardSpot {
  cardId: string;
  field: CardField;
}

/**
 * The card and field a node sits in: the nearest ancestor with `data-card-field`,
 * inside the nearest ancestor with `data-card-id`. Null when either is missing.
 */
export function locate(node: NodeLike | null): CardSpot | null {
  let field: CardField | null = null;
  for (let n = node; n; n = n.parentNode) {
    const f = n.getAttribute?.('data-card-field');
    if (!field && isField(f)) field = f;
    const cardId = n.getAttribute?.('data-card-id');
    if (cardId) return field ? { cardId, field } : null;
  }
  return null;
}

/**
 * The card a selection belongs to. Both ends must sit in a field of the same card.
 * The field is set when both ends share it. An end at offset 0 holds no selected text
 * (a triple click ends at the start of the next block), so the start stands in for it.
 */
export function locateSelection(range: { start: NodeLike | null; end: NodeLike | null; endOffset: number }): { cardId: string; field?: CardField } | null {
  const a = locate(range.start);
  if (!a) return null;
  const b = range.endOffset === 0 && range.end !== range.start ? a : locate(range.end);
  if (!b || b.cardId !== a.cardId) return null;
  return a.field === b.field ? a : { cardId: a.cardId };
}

/** The reference stored on a chat message. Optional parts are left off when unknown. */
export function makeChatRef(cardId: string, title: string, quote: string, field?: CardField): ChatRef {
  return field ? { cardId, title, field, quote } : { cardId, title, quote };
}

/** One line version of a highlight for display. */
export function truncateQuote(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : flat.slice(0, max - 1).trimEnd() + '…';
}

/** The user turn as Claude reads it: the reference block, then the message. */
export function withReference(text: string, ref?: ChatRef): string {
  if (!ref) return text;
  const lines = ['<card_reference>', `card id: ${ref.cardId}`, `card title: ${ref.title}`];
  if (ref.field) lines.push(`field: ${FIELD_LABEL[ref.field]}`);
  lines.push('<highlighted>', ref.quote, '</highlighted>', '</card_reference>', '', text);
  return lines.join('\n');
}

export interface Box {
  left: number;
  top: number;
  bottom: number;
}

/**
 * Fixed position for a popover beside an anchor box. It goes on the preferred side,
 * flips when that side lacks room, and stays `gap` pixels inside the viewport.
 */
export function placePopover(
  anchor: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  side: 'below' | 'above' = 'below',
  gap = 8,
): { left: number; top: number } {
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - size.height;
  const fitsBelow = below + size.height <= viewport.height - gap;
  const fitsAbove = above >= gap;
  const top = side === 'below' ? (fitsBelow || !fitsAbove ? below : above) : fitsAbove || !fitsBelow ? above : below;
  const clamp = (v: number, max: number) => Math.max(gap, Math.min(v, max));
  return {
    left: clamp(anchor.left, viewport.width - size.width - gap),
    top: clamp(top, viewport.height - size.height - gap),
  };
}
