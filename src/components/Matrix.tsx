import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Card } from '../types';

interface Props {
  cards: Card[];
  /** When given, cards can be dragged and this is called on drop. */
  onPlace?: (id: string, x: number, y: number) => void;
  highlightId?: string | null;
  flash?: Record<string, number>;
  /** Unplaced cards wait in a dock beside the field (only shown when draggable). */
  showDock?: boolean;
  /** Cards Claude is still summarizing; they show a working label until their short title lands. */
  busyIds?: string[];
}

const clamp = (n: number) => Math.min(0.96, Math.max(0.04, n));

/**
 * The field is drawn with the important, hated corner larger, because most cards land there.
 * Stored positions are unchanged: 0.5 is still the middle of each axis, and the plan reads the
 * same numbers. Only the drawing stretches: 0..0.5 takes the first 40% and 0.5..1 the other 60%.
 */
export const SPLIT = 0.4;
const toView = (v: number) => (v < 0.5 ? v * (SPLIT / 0.5) : SPLIT + (v - 0.5) * ((1 - SPLIT) / 0.5));
const fromView = (p: number) => (p < SPLIT ? p * (0.5 / SPLIT) : 0.5 + (p - SPLIT) * (0.5 / (1 - SPLIT)));

/** Which region a placed card sits in, for its color dot. */
const region = (c: Card) => (c.x === null || c.y === null ? '' : `k-${c.x >= 0.5 ? 'hate' : 'easy'}-${c.y >= 0.5 ? 'hi' : 'lo'}`);

export function Matrix({ cards, onPlace, highlightId, flash, showDock, busyIds }: Props) {
  const field = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; cx: number; cy: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  useEffect(() => {
    if (!drag || !onPlace) return;
    const move = (e: PointerEvent) => setDrag((d) => (d ? { ...d, cx: e.clientX, cy: e.clientY } : d));
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      const r = field.current?.getBoundingClientRect();
      if (d && r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        onPlace(d.id, clamp(fromView((e.clientX - r.left) / r.width)), clamp(fromView(1 - (e.clientY - r.top) / r.height)));
      }
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [drag?.id, onPlace]); // eslint-disable-line react-hooks/exhaustive-deps

  // A placed chip is centered on its point, the spot it was dropped on. A chip that would spill past
  // the field's edge is nudged inside by just that much.
  const fit = () => {
    const f = field.current;
    if (!f) return;
    const fr = f.getBoundingClientRect();
    for (const el of f.querySelectorAll<HTMLElement>('.chip')) {
      el.style.translate = '';
      const r = el.getBoundingClientRect();
      const dx = r.left < fr.left ? fr.left - r.left : r.right > fr.right ? fr.right - r.right : 0;
      const dy = r.top < fr.top ? fr.top - r.top : r.bottom > fr.bottom ? fr.bottom - r.bottom : 0;
      if (dx || dy) el.style.translate = `${dx}px ${dy}px`;
    }
  };
  useLayoutEffect(fit);
  useEffect(() => {
    const ro = new ResizeObserver(fit);
    if (field.current) ro.observe(field.current);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (e: RPointerEvent, id: string) => {
    if (!onPlace) return;
    e.preventDefault();
    setDrag({ id, cx: e.clientX, cy: e.clientY });
  };

  const nudge = (e: React.KeyboardEvent, c: Card) => {
    if (!onPlace) return;
    const step = 0.05;
    const x = c.x ?? 0.5;
    const y = c.y ?? 0.5;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [x - step, y], ArrowRight: [x + step, y], ArrowUp: [x, y + step], ArrowDown: [x, y - step], Enter: [x, y],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onPlace(c.id, clamp(m[0]), clamp(m[1]));
  };

  const chip = (c: Card, placed: boolean) => {
    const cls = ['chip', placed ? region(c) : '', c.status !== 'active' ? 'settled' : '', highlightId === c.id ? 'lit' : '', drag?.id === c.id ? 'lifting' : '', busyIds?.includes(c.id) ? 'tidying' : '']
      .filter(Boolean).join(' ');
    const vx = placed ? toView(c.x!) : 0;
    const vy = placed ? 1 - toView(c.y!) : 0;
    return (
      <div
        key={c.id + (flash?.[c.id] ?? '')}
        className={cls + (flash?.[c.id] ? ' flash' : '')}
        style={placed ? { left: `${vx * 100}%`, top: `${vy * 100}%`, transform: 'translate(-50%, -50%)' } : undefined}
        onPointerDown={(e) => start(e, c.id)}
        onKeyDown={(e) => nudge(e, c)}
        tabIndex={onPlace ? 0 : -1}
        title={c.title}
      >
        <i aria-hidden="true" />
        <span>{busyIds?.includes(c.id) ? 'Claude is summarizing this card' : c.title}</span>
      </div>
    );
  };

  const placed = cards.filter((c) => c.x !== null && c.y !== null);
  const waiting = cards.filter((c) => c.x === null || c.y === null);
  const dragged = drag && cards.find((c) => c.id === drag.id);

  return (
    <div className={'matrix-wrap' + (showDock ? ' with-dock' : '')}>
      {showDock && (
        <div className="dock">
          <p className="dock-title">{waiting.length ? `To place (${waiting.length})` : 'All placed'}</p>
          {waiting.map((c) => chip(c, false))}
          {waiting.length === 0 && <p className="hint">Drag any card again to move it.</p>}
        </div>
      )}
      <div className="matrix-frame">
        <div className="axis-y">
          <span><b aria-hidden="true">↑ </b>Important</span>
          <span>Less important<b aria-hidden="true"> ↓</b></span>
        </div>
        <div className="matrix" ref={field} style={{ '--split-x': `${SPLIT * 100}%`, '--split-y': `${(1 - SPLIT) * 100}%` } as React.CSSProperties}>
          <div className="qa qa-tl"><span className="q">Important, and I don't mind doing it</span></div>
          <div className="qa qa-tr"><span className="q">Important, and I hate doing it</span></div>
          <div className="qa qa-bl"><span className="q">Less important, and I don't mind doing it</span></div>
          <div className="qa qa-br"><span className="q">Less important, and I hate doing it</span></div>
          {placed.map((c) => chip(c, true))}
        </div>
        <div className="axis-x">
          <span><span aria-hidden="true">← </span>Don't mind doing it</span>
          <i aria-hidden="true" />
          <span>Hate doing it<span aria-hidden="true"> →</span></span>
        </div>
      </div>
      {dragged && drag && (
        <div className={'chip ghost ' + region(dragged)} style={{ left: drag.cx, top: drag.cy }}><i aria-hidden="true" /><span>{dragged.title}</span></div>
      )}
    </div>
  );
}
