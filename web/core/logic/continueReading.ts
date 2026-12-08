// Continue reading (#820): the pure rules. The record lives in the browser (src/components/continueReading.ts);
// nothing here touches the DOM, so the rules can be tested and reused.

/** The place a poem was left at. `line` is 1-based for display. */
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
/** On another device the saved verse goes back to about where it was read, a little above the 60 % mark, not to the top
 *  of the screen (that would put the reader several verses past where they were). */
export const RESTORE_AT = 0.5;

/** The last verse whose top is above 60% of the viewport height (0-based; the first verse when none is). */
export function lineReached(verseTops: number[], viewportH: number): number {
  let reached = 0;
  for (let i = 0; i < verseTops.length; i++) if (verseTops[i] < viewportH * REACHED_AT) reached = i;
  return reached;
}

/** Leaving a poem leaves a place when it was read at all: scrolled past 80 px, listened to, or read to its end.
 *  A finished poem stays on offer too, so a tab always leads back to what was last read there; only × removes it.
 *  A peek (opened and left at the title) changes nothing, so it never pushes out a poem read halfway. */
export function shouldRecord({ y, listened, endSeen }: { y: number; listened: boolean; endSeen: boolean }): boolean {
  return y > STARTED_AFTER || listened || endSeen;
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

// ---- One place per tab ----------------------------------------------------------------------------

export type Tab = 'journey' | 'explore' | 'library';
export const TABS: readonly Tab[] = ['journey', 'explore', 'library'];

/** A tab's place, and the device that left it. A cleared slot keeps its time so it can win a merge against an older place. */
export interface Slot extends ContinuePlace {
  device: string;
  cleared?: boolean;
}
export type Slots = Partial<Record<Tab, Slot>>;
/** A slot as the account stores it. */
export interface SyncedPlace extends Slot {
  tab: Tab;
}

export const clearedAt = (at: number): Slot => ({ poemId: '', slug: '', line: 1, of: 1, y: 0, at, device: '', cleared: true });

/** A stored slot: a usable place, or a cleared record that still has its time. Anything else is null. */
export function parseSlot(raw: unknown): Slot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.cleared === true) return typeof r.at === 'number' && Number.isFinite(r.at) ? clearedAt(r.at) : null;
  const place = parsePlace(raw);
  return place ? { ...place, device: typeof r.device === 'string' ? r.device : '' } : null;
}

/** The stored slots. An old single-place value (no tabs) or junk is empty. */
export function parseSlots(raw: unknown): Slots {
  const out: Slots = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const tab of TABS) {
    const slot = parseSlot((raw as Record<string, unknown>)[tab]);
    if (slot) out[tab] = slot;
  }
  return out;
}

/** A poem sits in one slot: the newest place keeps it (a tie goes to the earlier tab), the others become cleared records. */
export function onePerPoem(slots: Slots): Slots {
  const out: Slots = { ...slots };
  for (const a of TABS) {
    for (const b of TABS) {
      const x = out[a];
      const y = out[b];
      if (a >= b || !x || !y || x.cleared || y.cleared || x.poemId !== y.poemId) continue;
      if (x.at >= y.at) out[b] = clearedAt(x.at);
      else out[a] = clearedAt(y.at);
    }
  }
  return out;
}

/** Saves a place under a tab. The poem leaves any other tab it was in. */
export function putPlace(slots: Slots, tab: Tab, place: Slot): Slots {
  const next: Slot = { ...place };
  delete next.cleared;
  const out: Slots = { ...slots, [tab]: next };
  for (const other of TABS) {
    const s = out[other];
    if (other !== tab && s && !s.cleared && s.poemId === place.poemId) out[other] = clearedAt(place.at);
  }
  return out;
}

/** Dismisses a tab's place. */
export function clearTab(slots: Slots, tab: Tab, at: number): Slots {
  return { ...slots, [tab]: clearedAt(at) };
}

/** Newest time wins per slot (a cleared record counts); equal keeps local. `push` lists the tabs where this device is ahead. */
export function mergeSlots(local: Slots, remote: Slots): { slots: Slots; push: Tab[] } {
  const merged: Slots = {};
  const push = new Set<Tab>();
  for (const tab of TABS) {
    const l = local[tab];
    const r = remote[tab];
    if (l && (!r || l.at >= r.at)) {
      merged[tab] = l;
      if (!r || l.at > r.at) push.add(tab);
    } else if (r) merged[tab] = r;
  }
  const slots = onePerPoem(merged);
  for (const tab of TABS) if (slots[tab] !== merged[tab]) push.add(tab);
  return { slots, push: TABS.filter((t) => push.has(t)) };
}

/** Same device: put the page back at its scroll. Another device: its layout differs, so go to the verse. */
export function restoreBy(slot: Pick<Slot, 'device'>, device: string): 'y' | 'line' {
  return slot.device === device ? 'y' : 'line';
}
