import { describe, expect, it } from 'vitest';
import { formatDuration, pause, tick } from './ritualClock';

describe('tick', () => {
  it('counts the time since the previous tick', () => {
    // given a running clock with 10 seconds counted, last ticked at 50000
    const clock = { activeMs: 10_000, lastTickAt: 50_000 };

    // when it ticks one second later
    const next = tick(clock, 51_000);

    // then the second is added and the tick time moves forward
    expect(next).toEqual({ activeMs: 11_000, lastTickAt: 51_000 });
  });

  it('counts nothing on the first tick after a pause', () => {
    // given a paused clock with 10 seconds counted
    const clock = { activeMs: 10_000, lastTickAt: null };

    // when it ticks after the page was hidden for a long time
    const next = tick(clock, 900_000);

    // then the hidden time is left out and the clock runs again from this tick
    expect(next).toEqual({ activeMs: 10_000, lastTickAt: 900_000 });
  });

  it('leaves out a gap far larger than the tick interval, as after laptop sleep', () => {
    // given a running clock that last ticked at 50000
    const clock = { activeMs: 10_000, lastTickAt: 50_000 };

    // when the next tick arrives 770 minutes later
    const next = tick(clock, 46_250_000);

    // then the gap is left out and the clock runs again from this tick
    expect(next).toEqual({ activeMs: 10_000, lastTickAt: 46_250_000 });
  });

  it('counts a late tick of up to 5 seconds', () => {
    // given a running clock that last ticked at 50000
    const clock = { activeMs: 10_000, lastTickAt: 50_000 };

    // when the next tick arrives 5 seconds later
    const next = tick(clock, 55_000);

    // then the 5 seconds are counted
    expect(next.activeMs).toBe(15_000);
  });

  it('counts nothing when the system time moved backwards', () => {
    // given a running clock that last ticked at 50000
    const clock = { activeMs: 10_000, lastTickAt: 50_000 };

    // when the next tick carries an earlier time
    const next = tick(clock, 40_000);

    // then the total is unchanged
    expect(next.activeMs).toBe(10_000);
  });

  it('adds up only the visible stretches across a hide and a return', () => {
    // given a clock that ran for 2 seconds and paused when the page was hidden
    let clock = tick({ activeMs: 0, lastTickAt: 1000 }, 2000);
    clock = pause(clock, 3000);

    // when the page returns an hour later and runs for 1 more second
    clock = tick(clock, 3_603_000);
    clock = tick(clock, 3_604_000);

    // then the total is the 3 visible seconds
    expect(clock.activeMs).toBe(3000);
  });
});

describe('pause', () => {
  it('counts the partial second up to the pause and stops the clock', () => {
    // given a running clock that last ticked at 50000
    const clock = { activeMs: 10_000, lastTickAt: 50_000 };

    // when it pauses 400 milliseconds later
    const next = pause(clock, 50_400);

    // then the 400 milliseconds are counted and the clock is paused
    expect(next).toEqual({ activeMs: 10_400, lastTickAt: null });
  });

  it('leaves a paused clock unchanged', () => {
    // given a paused clock with 10 seconds counted
    const clock = { activeMs: 10_000, lastTickAt: null };

    // when it pauses again later
    const next = pause(clock, 99_000);

    // then nothing is added
    expect(next).toEqual({ activeMs: 10_000, lastTickAt: null });
  });
});

describe('formatDuration', () => {
  it('shows seconds only under a minute', () => {
    // given 45 seconds in milliseconds
    const ms = 45_000;

    // when formatting it
    const text = formatDuration(ms);

    // then it reads as seconds
    expect(text).toBe('45s');
  });

  it('shows minutes and seconds from a minute up', () => {
    // given 5 minutes 30 seconds in milliseconds
    const ms = 330_000;

    // when formatting it
    const text = formatDuration(ms);

    // then it reads as minutes and seconds
    expect(text).toBe('5m 30s');
  });

  it('keeps the seconds part on a whole minute', () => {
    // given exactly 5 minutes in milliseconds
    const ms = 300_000;

    // when formatting it
    const text = formatDuration(ms);

    // then the seconds part shows zero
    expect(text).toBe('5m 0s');
  });

  it('rounds a partial second down', () => {
    // given 59.9 seconds in milliseconds
    const ms = 59_900;

    // when formatting it
    const text = formatDuration(ms);

    // then it stays at 59 seconds
    expect(text).toBe('59s');
  });

  it('shows zero at the start', () => {
    // given no time counted
    const ms = 0;

    // when formatting it
    const text = formatDuration(ms);

    // then it reads as zero seconds
    expect(text).toBe('0s');
  });
});
