import { useEffect, useState } from 'react';
import { useApp, type TimerState } from '../store/app';

export const fmt = (secs: number) => {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Seconds to show: remaining while counting down (the ready count or the 5 minutes), elapsed past the bell while counting up. */
export function timerValue(t: TimerState, now: number): number {
  const elapsed = (now - t.startedAt) / 1000;
  return t.mode === 'up' ? elapsed - t.seconds : Math.max(0, t.seconds - elapsed);
}

export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const at = ctx.currentTime + i * 0.22;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.12, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 1);
    });
    setTimeout(() => void ctx.close(), 2000);
  } catch {
    /* no audio available: the screen still changes */
  }
}

/** Keeps the browser tab title in step with the timer and rings at zero. Mounted once. */
export function TimerDriver() {
  const timer = useApp((s) => s.timer);
  const rang = useApp((s) => s.timerRang);
  const start = useApp((s) => s.startTimer);
  const now = useNow(!!timer);

  useEffect(() => {
    if (!timer) {
      document.title = 'Kickstart';
      return;
    }
    const v = timerValue(timer, now);
    if (timer.mode === 'ready') {
      if (v <= 0) start(timer.cardId);
      else document.title = `Starting in ${Math.ceil(v)} | Kickstart`;
      return;
    }
    if (timer.mode === 'down' && v <= 0) {
      rang();
      chime();
      return;
    }
    document.title =
      timer.mode === 'rang' ? 'Time is up | Kickstart' : `${timer.mode === 'up' ? '+' : ''}${fmt(v)} | Kickstart`;
  }, [timer, now, rang, start]);

  return null;
}
