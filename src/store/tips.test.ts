import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useApp } from './app';
import type { Backend } from './storage';
import { today } from '../lib/dates';
import { emptyDay, emptySettings, type Card, type Plan, type Tips } from '../types';

const generatePlan = vi.hoisted(() => vi.fn());
const writeTips = vi.hoisted(() => vi.fn());
vi.mock('../ai/plan', () => ({ generatePlan }));
vi.mock('../ai/tip', async (real) => ({ ...(await real<typeof import('../ai/tip')>()), writeTips }));

const card: Card = {
  id: 'a', title: 'Call the bank', kind: 'task', status: 'active', boardDay: today(), createdAt: 0, x: 0.9, y: 0.9, target: 'none', generation: 0,
};
const plan = (generatedAt: number): Plan => ({
  summary: '', challenges: [], generatedAt, steps: [{ cardId: 'a', group: 'hard_start', actionType: 'timer', actionText: 'x', why: 'y' }],
});
const tips = (text: string): Tips => ({ cardId: 'a', items: [{ kind: 'regret', text }] });
const build = (p: Plan) => {
  generatePlan.mockResolvedValueOnce({ plan: p, learnings: [], newPeople: [] });
  return useApp.getState().buildPlan();
};

describe('writing tips after the plan', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    const backend: Backend = {
      mode: 'local', load: async () => ({ settings: emptySettings(), cards: [card], day: emptyDay(today()) }),
      saveSettings: async () => {}, saveCards: async () => {}, saveDay: async () => {}, loadArchived: async () => [], loadCards: async () => [],
    };
    await useApp.getState().init(backend, null);
  });

  it('shows the plan without waiting, then adds the tips', async () => {
    let answer!: (t: Tips) => void;
    writeTips.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    await build(plan(1));
    expect(useApp.getState().planning).toBe(false);
    expect(useApp.getState().day.plan!.tips).toBeUndefined();

    answer(tips('hi'));
    await vi.waitFor(() => expect(useApp.getState().day.plan!.tips).toEqual(tips('hi')));
    expect(useApp.getState().settings.lastTip).toBe('regret');
  });

  it('drops tips that arrive after the plan was built again', async () => {
    let late!: (t: Tips) => void;
    writeTips.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce(tips('new'));
    await build(plan(1));
    await build(plan(2));
    late(tips('old'));
    await new Promise((r) => setTimeout(r));
    expect(useApp.getState().day.plan!.tips).toEqual(tips('new'));
  });

  it('keeps the plan and shows no error when the tips fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    writeTips.mockRejectedValueOnce(new Error('down'));
    await build(plan(1));
    await new Promise((r) => setTimeout(r));
    expect(useApp.getState().day.plan!.steps).toHaveLength(1);
    expect(useApp.getState().error).toBeNull();
  });
});
