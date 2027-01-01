import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import '../styles.css';
import { Focus } from './Focus';
import { useApp } from '../store/app';
import type { Backend } from '../store/storage';
import { today } from '../lib/dates';
import { emptyDay, emptySettings, type Card, type PlanStep } from '../types';

const card = (id: string, title: string): Card => ({
  id, title, kind: 'task', status: 'active', boardDay: today(), createdAt: 0, x: 0.9, y: 0.9, target: 'none', generation: 0,
});
const step = (cardId: string, group: PlanStep['group']): PlanStep => ({
  cardId, group, actionType: 'timer', actionText: 'List the three alerts you wish you had last month.', why: 'The most important thing only you can do.',
});

const start = async () => {
  const backend: Backend = {
    mode: 'local',
    load: async () => ({
      settings: emptySettings(),
      cards: [card('a', 'Automate the trading alerts'), card('b', 'Book the dentist')],
      day: {
        ...emptyDay(today()),
        plan: {
          summary: 'One hard thing, then an easy one.', challenges: [], generatedAt: 0,
          steps: [step('a', 'hard_start'), step('b', 'momentum')],
          tips: {
            cardId: 'a',
            items: [
              { kind: 'getTo', text: "It's not that you _have_ to automate the alerts. You _get_ to build a system that trades the way you would. Most people never trade at all, let alone write down their rules, let alone teach a machine to follow them." },
              { kind: 'regret', text: 'Worst case if you do this: you lose an afternoon. Which one could you live with?' },
            ],
          },
        },
      },
    }),
    saveSettings: async () => {}, saveCards: async () => {}, saveDay: async () => {}, loadArchived: async () => [], loadCards: async () => [],
  };
  await useApp.getState().init(backend, null);
};

describe('the tip in the corner', () => {
  afterEach(() => useApp.setState({ timer: null, peekId: null }));

  it('floats in the bottom right, stresses the marked words, and goes away when dismissed', async () => {
    await page.viewport(1280, 800);
    await start();
    const { container } = await render(<Focus />);
    const tip = container.querySelector('.tip-pop')!;
    await Promise.all(tip.getAnimations().map((a) => a.finished));
    const box = tip.getBoundingClientRect();
    expect(window.innerHeight - box.bottom).toBeCloseTo(24, 0);
    expect(document.documentElement.clientWidth - box.right).toBeCloseTo(24, 0);
    expect([...tip.querySelectorAll('em')].map((e) => e.textContent)).toEqual(['have', 'get']);
    expect(tip.textContent).not.toContain('_');

    await page.getByRole('button', { name: 'Dismiss tips' }).click();
    expect(container.querySelector('.tip-pop')).toBeNull();
    expect(useApp.getState().day.plan!.tips!.dismissed).toBe(true);
  });

  it('floats over the page on a phone, stays put on scroll, and steps aside while he types', async () => {
    await page.viewport(390, 760);
    await start();
    const { container } = await render(<Focus />);
    const tip = container.querySelector('.tip-pop')!;
    await Promise.all(tip.getAnimations().map((a) => a.finished));
    const fromBottom = () => window.innerHeight - tip.getBoundingClientRect().bottom;
    expect(getComputedStyle(tip).position).toBe('fixed');
    expect(fromBottom()).toBeCloseTo(12, 0);
    expect(tip.getBoundingClientRect().left).toBeCloseTo(12, 0);

    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(window.scrollY).toBeGreaterThan(0);
    expect(fromBottom()).toBeCloseTo(12, 0);
    // The end of the page clears the tip.
    expect(container.querySelector('.side')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(tip.getBoundingClientRect().top);

    container.querySelector<HTMLInputElement>('.quick-add input')!.focus();
    expect(getComputedStyle(tip).display).toBe('none');
  });

  it('flips to the next tip and back around, with the arrow staying put', async () => {
    await page.viewport(1280, 800);
    await start();
    const { container } = await render(<Focus />);
    const tip = container.querySelector('.tip-pop')!;
    await Promise.all(tip.getAnimations().map((a) => a.finished));
    const next = page.getByRole('button', { name: 'Next tip' });
    const top = next.element().getBoundingClientRect().top;

    await next.click();
    expect(tip.textContent).toContain('Worst case if you do this');
    expect(tip.textContent).toContain('2 of 2');
    expect(next.element().getBoundingClientRect().top).toBeCloseTo(top, 0);

    await next.click();
    expect(tip.textContent).toContain('1 of 2');
  });

  it('shows only beside its own card, and not over the chat', async () => {
    await page.viewport(1280, 800);
    await start();
    const { container } = await render(<Focus />);
    await page.getByRole('tab', { name: 'Chat' }).click();
    expect(container.querySelector('.tip-pop')).toBeNull();
    await page.getByRole('tab', { name: 'Plan' }).click();
    expect(container.querySelector('.tip-pop')).not.toBeNull();
    useApp.getState().setPeek('b');
    await expect.poll(() => container.querySelector('.tip-pop')).toBeNull();
  });
});
