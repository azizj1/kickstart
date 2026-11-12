import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApp } from '../store/app';
import { locateSelection, makeChatRef, placePopover, truncateQuote, type Box } from '../lib/chatRef';
import type { ChatRef } from '../types';

/** Room reserved for the popover when placing it, with the quote showing. */
const SIZE = { width: 320, height: 124 };

interface Capture {
  ref: ChatRef;
  left: number;
  top: number;
}

/** The highlighted card text right now, or null when the selection is empty or outside a single card's text. */
function readSelection(pointer: { x: number; y: number } | null): Capture | null {
  let quote: string;
  let where: ReturnType<typeof locateSelection>;
  let anchor: Box;
  let side: 'below' | 'above' = 'below';

  const active = document.activeElement;
  if (active instanceof HTMLInputElement) return null;
  if (active instanceof HTMLTextAreaElement) {
    // Text in a textarea is outside window.getSelection(), so read the textarea's own range.
    quote = active.value.slice(active.selectionStart, active.selectionEnd);
    where = locateSelection({ start: active, end: active, endOffset: active.selectionEnd });
    const r = active.getBoundingClientRect();
    const inside = pointer && pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
    anchor = inside ? { left: pointer.x, top: pointer.y, bottom: pointer.y } : r;
    side = inside ? 'below' : 'above';
  } else {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    quote = sel.toString();
    where = locateSelection({ start: range.startContainer, end: range.endContainer, endOffset: range.endOffset });
    anchor = range.getBoundingClientRect();
  }

  quote = quote.trim();
  const card = where && useApp.getState().cards.find((c) => c.id === where.cardId);
  if (!quote || !where || !card) return null;
  return {
    ref: makeChatRef(card.id, card.title, quote, where.field),
    ...placePopover(anchor, SIZE, { width: window.innerWidth, height: window.innerHeight }, side),
  };
}

const sameRef = (a: ChatRef, b: ChatRef) => a.cardId === b.cardId && a.field === b.field && a.quote === b.quote;

/**
 * A small box beside highlighted card text that sends a chat message about it.
 * It appears without taking focus, so the selection stays and can still be copied.
 */
export function AskPopover() {
  const busy = useApp((s) => s.chatBusy);
  const send = useApp((s) => s.sendChat);
  const [cap, setCap] = useState<Capture | null>(null);
  const [text, setText] = useState('');
  const box = useRef<HTMLFormElement>(null);

  const close = () => {
    setCap(null);
    setText('');
  };

  useEffect(() => {
    let timer = 0;
    let mouseDown = false;
    let pointer: { x: number; y: number; at: number } | null = null;
    const inBox = (t: EventTarget | null) => t instanceof Node && !!box.current?.contains(t);
    const focused = () => inBox(document.activeElement);

    // The capture is frozen once focus is in the popover: typing there collapses the page selection.
    const read = () => {
      if (focused()) return;
      const next = readSelection(pointer && Date.now() - pointer.at < 600 ? pointer : null);
      setCap((prev) => (prev && next && sameRef(prev.ref, next.ref) ? prev : next));
    };
    const settle = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(read, ms);
    };

    const onDown = (e: MouseEvent) => {
      mouseDown = true;
      if (!inBox(e.target)) close();
    };
    const onUp = (e: MouseEvent) => {
      mouseDown = false;
      if (inBox(e.target)) return;
      pointer = { x: e.clientX, y: e.clientY, at: Date.now() };
      settle(10);
    };
    // Keyboard selections, and selections lost when the text under them changes.
    const onSelection = () => {
      if (!mouseDown) settle(200);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onScroll = () => {
      if (!focused()) close();
    };

    document.addEventListener('mousedown', onDown);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('select', onSelection);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('select', onSelection);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  if (!cap) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    void send(text.trim(), undefined, cap.ref);
    close();
  };

  return (
    <form
      ref={box}
      className="ask-pop"
      style={{ left: cap.left, top: cap.top }}
      data-ref-card={cap.ref.cardId}
      data-ref-field={cap.ref.field}
      onSubmit={submit}
      // Pressing anywhere but the input leaves focus and the selection where they are.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
    >
      <div className="ask-pop-row">
        <input
          className="ask-pop-input"
          placeholder="Ask chat about this"
          aria-label="Ask chat about the highlighted text"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn primary small ask-pop-send" disabled={busy || !text.trim()}>Send</button>
      </div>
      <p className="ask-pop-quote">{truncateQuote(cap.ref.quote)}</p>
    </form>
  );
}
