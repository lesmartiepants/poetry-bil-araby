// Pure rules for the reader's scroll behaviour, kept apart from the DOM so they can be unit tested.

/** Past this scroll depth the dock may fold into the mark. */
export const FOLD_AFTER = 80;
/** How far a person must scroll back up (cumulatively) before the dock returns. Smaller moves are jitter. */
export const UNFOLD_UP_DELTA = 12;
/** After the last wheel, touch or key, the page does not follow the voice for this long. */
export const MANUAL_QUIET_MS = 4000;

export interface FoldState { folded: boolean; lastY: number; up: number }
export const initialFold = (y = 0): FoldState => ({ folded: y > FOLD_AFTER, lastY: y, up: 0 });

/** Folds when scrolling down past 80px; unfolds near the top or after a deliberate upward scroll. */
export function nextFold(s: FoldState, y: number): FoldState {
  if (y <= FOLD_AFTER) return { folded: false, lastY: y, up: 0 };
  const delta = y - s.lastY;
  if (delta > 0) return { folded: true, lastY: y, up: 0 };
  if (delta < 0) {
    const up = s.up + -delta;
    return { folded: up >= UNFOLD_UP_DELTA ? false : s.folded, lastY: y, up };
  }
  return s;
}

/** The page follows the voice unless the reader scrolled by hand a moment ago. */
export const shouldFollow = (now: number, lastManualAt: number | null) => lastManualAt === null || now - lastManualAt >= MANUAL_QUIET_MS;

/**
 * Where to scroll so the active verse sits comfortably above the player bar, or null when it already does.
 * `top`/`bottom` are the verse's viewport rect; `barTop` is where the player begins.
 */
export function followTarget(top: number, bottom: number, vh: number, scrollY: number, barTop = vh - 170): number | null {
  const mid = (top + bottom) / 2;
  if (top >= vh * 0.12 && bottom <= barTop - 24 && mid <= vh * 0.6) return null;
  return Math.max(0, Math.round(scrollY + mid - vh * 0.4));
}
