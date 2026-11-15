import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { addDays, toDay } from '../lib/dates';
import type { Day } from '../types';

interface Props {
  /** The chosen day, or '' when none is chosen yet. */
  value: Day | '';
  /** The earliest day that can be picked. */
  min: Day;
  today: Day;
  onChange: (day: Day) => void;
  /** What the trigger button shows. */
  label: ReactNode;
  ariaLabel: string;
  /** Class for the trigger button. Defaults to a field look. */
  className?: string;
  /** Show the calendar icon in the trigger. */
  icon?: boolean;
}

const parse = (d: Day) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
};
const monthKey = (d: Day) => d.slice(0, 7);
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

/** A few one tap days, all on or after `min`. */
function shortcuts(today: Day, min: Day): { label: string; day: Day }[] {
  const t = parse(today);
  const toMonday = ((8 - t.getDay()) % 7) || 7;
  const list = [
    { label: 'Today', day: today },
    { label: 'Tomorrow', day: addDays(today, 1) },
    { label: 'Monday', day: addDays(today, toMonday) },
    { label: 'In a week', day: addDays(today, 7) },
  ];
  const seen = new Set<Day>();
  return list.filter((s) => s.day >= min && !seen.has(s.day) && seen.add(s.day)).slice(0, 3);
}

/**
 * A themed date picker: a trigger button and a calendar popover in the app's own style,
 * in place of the browser's native date input. Keyboard: arrows move by day and week,
 * Page Up and Page Down by month, Enter picks, Escape closes.
 */
export function DatePicker({ value, min, today, onChange, label, ariaLabel, className = 'dp-field', icon = true }: Props) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<Day>(value && value >= min ? value : min);
  const [place, setPlace] = useState('');
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const view = parse(focus);
  const year = view.getFullYear();
  const month = view.getMonth();

  const show = () => {
    setFocus(value && value >= min ? value : min);
    const r = trigger.current?.getBoundingClientRect();
    if (r) {
      const end = r.left + 300 > window.innerWidth - 8 ? ' end' : '';
      const up = r.bottom + 370 > window.innerHeight && r.top > 370 ? ' up' : '';
      setPlace(end + up);
    }
    moved.current = true;
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const pick = (d: Day) => {
    if (d < min) return;
    onChange(d);
    close(true);
  };

  // Keep keyboard focus on the focused day as it moves.
  useLayoutEffect(() => {
    if (!open || !moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [open, focus]);

  // Close on a click outside.
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [open]);

  const go = (d: Day) => {
    moved.current = true;
    setFocus(d < min ? min : d);
  };
  const shiftMonth = (n: number) => {
    const d = new Date(year, month + n, 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return toDay(new Date(d.getFullYear(), d.getMonth(), Math.min(view.getDate(), last)));
  };

  const onKey = (e: KeyboardEvent) => {
    const moves: Record<string, () => Day> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => shiftMonth(-1),
      PageDown: () => shiftMonth(1),
      Home: () => addDays(focus, -view.getDay()),
      End: () => addDays(focus, 6 - view.getDay()),
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (moves[e.key]) {
      e.preventDefault();
      go(moves[e.key]());
    }
  };

  const lead = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => toDay(new Date(year, month, i + 1)));
  const canBack = monthKey(min) < monthKey(focus);
  const quick = shortcuts(today, min);
  const monthName = view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <span className="dp" ref={wrap} onKeyDown={open ? onKey : undefined}>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close(false) : show())}
      >
        {label}
        {icon && <CalendarIcon />}
      </button>
      {open && (
        <div className={'dp-pop' + place} role="dialog" aria-label={ariaLabel}>
          {quick.length > 0 && (
            <div className="dp-quick">
              {quick.map((q) => (
                <button key={q.day} type="button" className={q.day === value ? 'on' : ''} onClick={() => pick(q.day)}>
                  {q.label}
                </button>
              ))}
            </div>
          )}
          <div className="dp-head">
            <button type="button" className="dp-nav" aria-label="Previous month" disabled={!canBack} onClick={() => go(shiftMonth(-1))}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <span className="dp-month" aria-live="polite">{monthName}</span>
            <button type="button" className="dp-nav" aria-label="Next month" onClick={() => go(shiftMonth(1))}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </div>
          <div className="dp-grid" ref={grid}>
            {WEEKDAYS.map((w, i) => <abbr key={i} className="dp-wd" title={WEEKDAY_NAMES[i]}>{w}</abbr>)}
            {Array.from({ length: lead }, (_, i) => <span key={'b' + i} />)}
            {days.map((d) => {
              const n = Number(d.slice(8));
              const cls = ['dp-day', d === today ? 'today' : '', d === value ? 'on' : ''].filter(Boolean).join(' ');
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  className={cls}
                  disabled={d < min}
                  tabIndex={d === focus ? 0 : -1}
                  aria-pressed={d === value}
                  aria-label={parse(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) + (d === today ? ', today' : '')}
                  onClick={() => pick(d)}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </span>
  );
}
