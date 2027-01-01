import { TIP_NAME } from '../ai/tip';
import { currentStep, useApp } from '../store/app';

/** `_word_` in Claude's text is stress on that word. */
const stressed = (text: string) =>
  text.split(/_([^_\s][^_]*)_/g).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));

/**
 * Today's tip, floating in the bottom right corner while the card it is about is on the stage.
 * It steps aside while the chat is open, so it never covers the chat box.
 */
export function TipPop({ hidden }: { hidden: boolean }) {
  const tip = useApp((s) => s.day.plan?.tip);
  const shownId = useApp((s) => s.peekId ?? currentStep(s)?.cardId);
  const open = useApp((s) => s.cards.some((c) => c.id === tip?.cardId && c.status === 'active'));
  const busy = useApp((s) => !!s.offering || !!s.continuing);
  const dismiss = useApp((s) => s.dismissTip);
  if (!tip || tip.dismissed || hidden || busy || !open || shownId !== tip.cardId) return null;
  return (
    <section className="tip-pop" aria-label="Tip for this task">
      <div className="tip-head">
        <h2>{TIP_NAME[tip.kind]}</h2>
        <button className="tip-close" aria-label="Dismiss tip" onClick={dismiss}>×</button>
      </div>
      <p>{stressed(tip.text)}</p>
    </section>
  );
}
