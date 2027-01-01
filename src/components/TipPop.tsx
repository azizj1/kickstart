import { useState } from 'react';
import { TIP_NAME } from '../ai/tip';
import { currentStep, offerHeld, useApp } from '../store/app';
import type { Tips } from '../types';

/** `_word_` in Claude's text is stress on that word. */
const stressed = (text: string) =>
  text.split(/_([^_\s][^_]*)_/g).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));

/**
 * The day's tips, floating in the bottom right corner while the card they are about is on the stage.
 * They step aside while the chat is open, so they never cover the chat box.
 */
export function TipPop({ hidden }: { hidden: boolean }) {
  const tips = useApp((s) => s.day.plan?.tips);
  const shownId = useApp((s) => s.peekId ?? currentStep(s)?.cardId);
  const open = useApp((s) => s.cards.some((c) => c.id === tips?.cardId && c.status === 'active'));
  const busy = useApp((s) => !!offerHeld(s) || !!s.continuing);
  if (!tips || tips.dismissed || hidden || busy || !open || shownId !== tips.cardId) return null;
  return <TipCard tips={tips} />;
}

function TipCard({ tips }: { tips: Tips }) {
  const dismiss = useApp((s) => s.dismissTips);
  const [at, setAt] = useState(0);
  const count = tips.items.length;
  const tip = tips.items[at % count];
  return (
    <section className="tip-pop" aria-label="Tips for this task">
      <div className="tip-head">
        <h2>{TIP_NAME[tip.kind]}</h2>
        <button className="tip-btn" aria-label="Dismiss tips" onClick={dismiss}>×</button>
      </div>
      <p aria-live="polite">{stressed(tip.text)}</p>
      {count > 1 && (
        // At the bottom, where the box is anchored, so the arrow stays put when the next tip is longer.
        <div className="tip-foot">
          <span>{(at % count) + 1} of {count}</span>
          <button className="tip-btn" aria-label="Next tip" onClick={() => setAt((n) => (n + 1) % count)}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
      )}
    </section>
  );
}
