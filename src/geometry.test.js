import { describe, expect, it } from 'vitest';
import { placeDocked } from './geometry';

const viewport = { width: 1200, height: 800 };
const size = { width: 320, height: 160 };
// The page body: below a 64px menu bar, centered, 1000 wide.
const main = { top: 64, left: 100, width: 1000, height: 2000 };

describe('placeDocked', () => {
  it('puts the card at the top right of the page body, below the menu bar', () => {
    expect(placeDocked(main, size, viewport, { top: 400, left: 150, width: 200, height: 40 }))
      .toEqual({ top: 76, left: 768, placement: 'dock' });
  });

  it('stays inside the window once the page has scrolled the body up', () => {
    expect(placeDocked({ ...main, top: -500 }, size, viewport, null).top).toBe(8);
  });

  it('gives way when the card would cover the target', () => {
    expect(placeDocked(main, size, viewport, { top: 90, left: 900, width: 120, height: 36 })).toBeNull();
  });

  it('needs a page body to dock to', () => {
    expect(placeDocked(null, size, viewport, null)).toBeNull();
  });
});
