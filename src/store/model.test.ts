import { describe, expect, it } from 'vitest';
import { useApp } from './app';
import type { Backend } from './storage';
import { today } from '../lib/dates';
import { DEFAULT_MODEL, emptyDay, emptySettings } from '../types';

const open = async (model: string) => {
  const backend: Backend = {
    mode: 'local', load: async () => ({ settings: { ...emptySettings(), model }, cards: [], day: emptyDay(today()) }),
    saveSettings: async () => {}, saveCards: async () => {}, saveDay: async () => {}, loadArchived: async () => [], loadCards: async () => [],
  };
  await useApp.getState().init(backend, null);
  return useApp.getState().settings.model;
};

describe('the saved model when the app opens', () => {
  it('moves to the default when the menu no longer offers it', async () => {
    expect(await open('claude-sonnet-5-5')).toBe(DEFAULT_MODEL);
  });

  it('stays as he picked it when the menu offers it', async () => {
    expect(await open('claude-sonnet-5-6')).toBe('claude-sonnet-5-6');
  });
});
