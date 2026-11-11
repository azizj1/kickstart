import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Card } from '../types';

interface Props {
  cards: Card[];
  /** When given, cards can be dragged and this is called on drop. */
  onPlace?: (id: string, x: number, y: number) => void;
  highlightId?: string | null;
  flash?: Record<string, number>;
  /** Unplaced cards wait in a dock beside the field (only shown when draggable). */
  showDock?: boolean;
}

const clamp = (n: number) => Math.min(0.96, Math.max(0.04, n));

/**
 * The one matrix: X is aversion (left: don't mind, right: dread it), Y is importance (top: high).
 * Positions are continuous, stored as 0..1 on each axis.
 */
export function Matrix({ cards, onPlace, highlightId, flash, showDock }: Props) {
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
        onPlace(d.id, clamp((e.clientX - r.left) / r.width), clamp(1 - (e.clientY - r.top) / r.height));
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
    const cls = ['chip', c.status !== 'active' ? 'settled' : '', highlightId === c.id ? 'lit' : '', drag?.id === c.id ? 'lifting' : '']
      .filter(Boolean).join(' ');
    return (
      <div
        key={c.id + (flash?.[c.id] ?? '')}
        className={cls + (flash?.[c.id] ? ' flash' : '')}
        style={placed ? { left: `${c.x! * 100}%`, top: `${(1 - c.y!) * 100}%` } : undefined}
        onPointerDown={(e) => start(e, c.id)}
        onKeyDown={(e) => nudge(e, c)}
        tabIndex={onPlace ? 0 : -1}
        title={c.title}
      >
        {c.title}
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
        <span className="axis y-hi">Important</span>
        <span className="axis y-lo">Not important</span>
        <div className="matrix" ref={field}>
          <span className="q q-tl">Important and easy to face</span>
          <span className="q q-tr">Important and dreaded</span>
          <span className="q q-bl">Minor and easy</span>
          <span className="q q-br">Minor and dreaded</span>
          {placed.map((c) => chip(c, true))}
        </div>
        <div className="axis-x">
          <span>Don't mind doing it</span>
          <span>Dread it</span>
        </div>
      </div>
      {dragged && drag && (
        <div className="chip ghost" style={{ left: drag.cx, top: drag.cy }}>{dragged.title}</div>
      )}
    </div>
  );
}
