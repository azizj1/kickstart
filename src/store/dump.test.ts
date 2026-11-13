import { describe, expect, it } from 'vitest';
import { boardCards, buildCtx, useApp } from './app';
import type { Backend } from './storage';
import { describeContext } from '../ai/context';
import { emptyDay, emptySettings } from '../types';

/** A backend that starts with an empty board on the dump step. */
const emptyBackend = (): Backend => ({
  mode: 'local',
  load: async () => ({ settings: emptySettings(), cards: [], day: emptyDay('2026-11-12') }),
  saveSettings: async () => {},
  saveCards: async () => {},
  saveDay: async () => {},
  loadArchived: async () => [],
  loadCards: async () => [],
});

describe('dumping tasks with context for Claude', () => {
  it('keeps the parenthetical out of the title and hands it to Claude', async () => {
    // given an empty board on the dump step
    await useApp.getState().init(emptyBackend(), null);

    // when the user dumps a task that ends with background in parentheses
    useApp.getState().addCards(['Check if everyone filed their GRAD (GRAD is our performance calibration process)']);

    // then the card title is short, the background is the card's context, and Claude sees both
    const [card] = boardCards(useApp.getState());
    expect(card.title).toBe('Check if everyone filed their GRAD');
    expect(card.context).toBe('GRAD is our performance calibration process');
    expect(describeContext(buildCtx(useApp.getState()))).toContain(
      '"Check if everyone filed their GRAD" | aversion unplaced | importance unplaced | delegation not answered | context from the user: GRAD is our performance calibration process',
    );
  });

  it('leaves a task without a trailing parenthetical untouched', async () => {
    // given an empty board on the dump step
    await useApp.getState().init(emptyBackend(), null);

    // when the user dumps a plain task
    useApp.getState().addCards(['Reply to the reorg thread']);

    // then the card has the full title and no context
    const [card] = boardCards(useApp.getState());
    expect(card.title).toBe('Reply to the reorg thread');
    expect(card.context).toBeUndefined();
  });
});
