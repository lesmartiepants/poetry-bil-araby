import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, mergePrefs, resolvePage } from './prefs';

describe('automatic page preference', () => {
  it('preserves the manual default and explicit pages', () => {
    const time = new Date(2026, 11, 12, 12);
    expect(resolvePage(DEFAULT_PREFS, time)).toBe('night');
    expect(resolvePage({ page: 'indigo', autoPage: false }, time)).toBe('indigo');
    expect(mergePrefs(DEFAULT_PREFS, { page: 'indigo', autoPage: true }).autoPage).toBe(true);
  });

  it('follows the local time boundaries', () => {
    const prefs = { page: 'indigo', autoPage: true } as const;
    const at = (hour: number, minute = 0) => new Date(2026, 11, 12, hour, minute);
    expect(resolvePage(prefs, at(5, 59))).toBe('night');
    expect(resolvePage(prefs, at(6))).toBe('parchment');
    expect(resolvePage(prefs, at(17, 59))).toBe('parchment');
    expect(resolvePage(prefs, at(18))).toBe('night');
  });
});
