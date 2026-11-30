import { describe, expect, it } from 'vitest';
import { initialFold, nextFold } from './scroll';

const run = (ys: number[], from = initialFold(0)) => ys.reduce((s, y) => nextFold(s, y), from);

describe('nextFold', () => {
  it('stays open until scrolling past 80px', () => {
    expect(run([20, 60, 80]).folded).toBe(false);
    expect(run([20, 100]).folded).toBe(true);
  });
  it('ignores jitter of a few pixels', () => {
    expect(run([200, 205, 202, 206, 203]).folded).toBe(true);
  });
  it('restores on a deliberate upward scroll, summed across events', () => {
    expect(run([300, 295, 290, 286]).folded).toBe(false);
  });
  it('restores near the top and resets the up counter on a downward move', () => {
    expect(run([300, 60]).folded).toBe(false);
    expect(run([300, 295, 305, 300, 296]).folded).toBe(true);
  });
  it('starts folded when loaded part-way down', () => {
    expect(initialFold(500).folded).toBe(true);
  });
});
