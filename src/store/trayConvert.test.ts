import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardCards, trayCards, useApp } from './app';
import type { Backend } from './storage';
import { emptyDay, emptySettings, type Card, type DayDoc } from '../types';

/** A backend that serves the given cards and day, and records what the store saves. */
const memoryBackend = (cards: Card[], day: DayDoc) => {
  const saved = new Map<string, Card>();
  const backend: Backend = {
    mode: 'local',
    load: async () => ({ settings: emptySettings(), cards, day }),
    saveSettings: async () => {},
    saveCards: async (changed) => changed.forEach((c) => saved.set(c.id, c)),
    saveDay: async () => {},
    loadArchived: async () => [],
    loadCards: async () => [],
  };
  return { backend, saved };
};

const trayCard = (over: Partial<Card>): Card => ({
  id: 'old', title: 't', kind: 'task', status: 'expiring', boardDay: '2026-11-11', createdAt: 0,
  x: 0.5, y: 0.5, target: 'none', generation: 0, expiringSince: '2026-11-12', expiringFrom: 'fired', ...over,
});

describe('turning a tray card into a new task', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("puts a fresh task on today's board that descends from the old card", async () => {
    // given a card handed to a person yesterday, placed on the matrix, now in the tray
    const old = trayCard({
      title: 'Ask Priya for the Q4 numbers', x: 0.8, y: 0.9,
      target: 'person', personId: 'p1', how: 'She owns the sheet', confidence: 'high', firedAt: 1,
    });
    const { backend } = memoryBackend([old], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns it into a new task
    useApp.getState().trayConvert('old', '  Review the Q4 numbers Priya sent  ');

    // then today's board holds one unplaced, undelegated task linked to the old card
    const board = boardCards(useApp.getState());
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({
      title: 'Review the Q4 numbers Priya sent', kind: 'task', status: 'active', boardDay: '2026-11-12',
      x: null, y: null, target: null, parentId: 'old', generation: 0,
    });
    expect(board[0].personId).toBeUndefined();
    expect(board[0].how).toBeUndefined();
    expect(board[0].note).toBeUndefined();
  });

  it('marks the old card done with its text and delegation details intact', async () => {
    // given a card handed to a person yesterday, now in the tray
    const old = trayCard({
      title: 'Ask Priya for the Q4 numbers', target: 'person', personId: 'p1', how: 'She owns the sheet', confidence: 'high', firedAt: 1,
    });
    const { backend, saved } = memoryBackend([old], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns it into a new task
    useApp.getState().trayConvert('old', 'Review the Q4 numbers Priya sent');

    // then the old card is saved as done and the tray is empty
    expect(saved.get('old')).toMatchObject({
      status: 'done', completedAt: new Date(2026, 10, 12, 9, 0).getTime(), endedAs: 'Done, turned into a new task', title: 'Ask Priya for the Q4 numbers',
      target: 'person', personId: 'p1', how: 'She owns the sheet', confidence: 'high', firedAt: 1,
    });
    expect(trayCards(useApp.getState())).toEqual([]);
  });

  it('carries the rewrite count over unchanged', async () => {
    // given a handed off tray card that was rewritten smaller twice before it was handed off
    const old = trayCard({ generation: 2 });
    const { backend } = memoryBackend([old], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns it into a new task
    useApp.getState().trayConvert('old', 'Send the summary');

    // then the new task has the same rewrite count
    expect(boardCards(useApp.getState())[0].generation).toBe(2);
  });

  it('converts a due "did they respond?" card the same way', async () => {
    // given a response check that woke from sleep into the tray
    const old = trayCard({ kind: 'responseCheck', note: 'Ask Priya for the Q4 numbers', expiringFrom: 'sleeping', wakeDay: '2026-11-12' });
    const { backend, saved } = memoryBackend([old], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns it into a new task
    useApp.getState().trayConvert('old', 'Review the Q4 numbers');

    // then a plain task is on the board and the check is done
    expect(boardCards(useApp.getState())[0]).toMatchObject({ title: 'Review the Q4 numbers', kind: 'task', parentId: 'old' });
    expect(saved.get('old')).toMatchObject({ status: 'done', kind: 'responseCheck', endedAs: 'Done, turned into a new task' });
  });

  it('converts a task he never handed off the same way', async () => {
    // given an unfinished task from yesterday that was never handed off
    const old = trayCard({ title: 'Call the plumber 555 0100', expiringFrom: 'active' });
    const { backend, saved } = memoryBackend([old], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns it into a new task
    useApp.getState().trayConvert('old', 'Book the plumber visit');

    // then the new task descends from it and the old one is done
    expect(boardCards(useApp.getState())[0]).toMatchObject({ title: 'Book the plumber visit', parentId: 'old', generation: 0 });
    expect(saved.get('old')).toMatchObject({ status: 'done', title: 'Call the plumber 555 0100' });
  });

  it('starts the ritual clock', async () => {
    // given a handed off tray card and a morning with nothing done yet
    const { backend } = memoryBackend([trayCard({})], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he turns the card into a new task
    useApp.getState().trayConvert('old', 'Send the summary');

    // then the clock is running from that moment
    expect(useApp.getState().day.ritualStartedAt).toBe(new Date(2026, 10, 12, 9, 0).getTime());
  });

  it('does nothing when the new title is blank', async () => {
    // given a handed off tray card
    const { backend } = memoryBackend([trayCard({})], { ...emptyDay('2026-11-12'), ritualStep: 'tray' });
    await useApp.getState().init(backend, null);

    // when he confirms with only spaces typed
    useApp.getState().trayConvert('old', '   ');

    // then the card is still in the tray and the board is empty
    expect(trayCards(useApp.getState()).map((c) => c.id)).toEqual(['old']);
    expect(boardCards(useApp.getState())).toEqual([]);
  });
});
