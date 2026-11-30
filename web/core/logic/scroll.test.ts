import { describe, expect, it } from 'vitest';
import { followTarget, initialFold, nextFold, shouldFollow } from './scroll';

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

describe('shouldFollow', () => {
  it('follows with no manual scroll, and after four quiet seconds', () => {
    expect(shouldFollow(1000, null)).toBe(true);
    expect(shouldFollow(5000, 1000)).toBe(true);
  });
  it('holds back within four seconds of a manual scroll', () => {
    expect(shouldFollow(4999, 1000)).toBe(false);
  });
});

describe('followTarget', () => {
  it('leaves a verse that is already comfortably placed', () => {
    expect(followTarget(200, 300, 800, 1000)).toBeNull();
  });
  it('centres a verse below the player bar', () => {
    expect(followTarget(700, 780, 800, 1000)).toBe(1000 + 740 - 320);
  });
  it('never scrolls above the top', () => {
    expect(followTarget(-300, -200, 800, 100)).toBe(0);
  });
});
