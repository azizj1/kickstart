import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import '../styles.css';
import { Matrix } from './Matrix';
import type { Card } from '../types';

const LONG =
  'Think about the awkward conversation I need to have with the daycare about how I currently pay $90/mo for 2 of my kids [when it should be $120/mo/kid] because of the sibling discount';

const card = (over: Partial<Card>): Card => ({
  id: 'c1', title: LONG, kind: 'task', status: 'active', boardDay: '2026-11-14',
  createdAt: 0, x: null, y: null, target: 'none', generation: 0, ...over,
});

const box = (el: Element) => el.getBoundingClientRect();

describe('Matrix layout with a long card title', () => {
  for (const [label, width] of [['desktop', 1280], ['phone', 390]] as const) {
    it(`keeps a waiting card inside the dock on ${label}`, async () => {
      // given a ${label} viewport and an unplaced card with a very long title
      await page.viewport(width, 900);
      const { container } = await render(<Matrix cards={[card({})]} onPlace={() => {}} showDock />);

      // when the dock lays out the card
      const dock = container.querySelector('.dock')!;
      const chip = dock.querySelector('.chip')!;
      const text = chip.querySelector('span')!;

      // then the card stays within the dock and its text is clamped instead of overflowing
      expect(box(chip).right).toBeLessThanOrEqual(box(dock).right + 0.5);
      expect(box(chip).left).toBeGreaterThanOrEqual(box(dock).left - 0.5);
      expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
    });
  }

  it('keeps a placed card inside the field', async () => {
    // given a desktop viewport and a placed card with a very long title near the right edge
    await page.viewport(1280, 900);
    const { container } = await render(<Matrix cards={[card({ x: 0.96, y: 0.9 })]} onPlace={() => {}} showDock />);

    // when the field lays out the card
    const field = container.querySelector('.matrix')!;
    const chip = field.querySelector('.chip')!;

    // then the card stays within the field
    expect(box(chip).right).toBeLessThanOrEqual(box(field).right + 0.5);
    expect(box(chip).left).toBeGreaterThanOrEqual(box(field).left - 0.5);
  });
});
