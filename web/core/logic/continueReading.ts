// Continue reading (#820): the pure rules. The record lives in the browser (src/components/continueReading.ts);
// nothing here touches the DOM, so the rules can be tested and reused.

/** The one unfinished place kept per device. `line` is 1-based for display. */
export interface ContinuePlace {
  poemId: string;
  slug: string;
  line: number;
  of: number;
  y: number;
  at: number;
}

/** Past this scroll depth a reader counts as having started the poem (the same point the dock folds). */
export const STARTED_AFTER = 80;
/** A verse counts as reached once its top is above this share of the viewport. */
export const REACHED_AT = 0.6;

/** The last verse whose top is above 60% of the viewport height (0-based; the first verse when none is). */
export function lineReached(verseTops: number[], viewportH: number): number {
  let reached = 0;
  for (let i = 0; i < verseTops.length; i++) if (verseTops[i] < viewportH * REACHED_AT) reached = i;
  return reached;
}

/** Leaving a poem leaves a place only when it was started (scrolled past 80 px, or listened to) and its end never came into view. */
export function shouldRecord({ y, listened, endSeen }: { y: number; listened: boolean; endSeen: boolean }): boolean {
  return !endSeen && (y > STARTED_AFTER || listened);
}

/** A stored value that is a usable place, or null. */
export function parsePlace(raw: unknown): ContinuePlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.poemId !== 'string' || !p.poemId || typeof p.slug !== 'string' || !p.slug) return null;
  const nums = [p.line, p.of, p.y, p.at];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const of = Math.max(1, Math.round(p.of as number));
  return { poemId: p.poemId, slug: p.slug, line: Math.min(of, Math.max(1, Math.round(p.line as number))), of, y: Math.max(0, p.y as number), at: p.at as number };
}
