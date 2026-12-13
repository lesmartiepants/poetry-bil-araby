import type { Page } from '@playwright/test';

/** A fresh reader: no saved state, splash already seen, first run done. */
export async function fresh(page: Page, local: Record<string, string> = {}) {
  await page.goto('./');
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.setItem('splashed', '1');
    localStorage.setItem('welcomed', 'true');
    for (const [k, v] of Object.entries(l)) localStorage.setItem(k, v);
  }, local);
}
export const signedIn = { 'mock.account': JSON.stringify({ signedIn: true, provider: 'apple' }) };

/**
 * The Library's POEMS tab. The hub re-renders as keeps and lists arrive (empty state → content),
 * which detaches a tab clicked too early; wait for the loaded hub first.
 */
export async function openYourPoems(page: Page) {
  await page.getByText('RECENTLY KEPT').waitFor();
  await page.getByRole('radio', { name: 'POEMS' }).click();
}

/** Open the Unfolding Dock from the mark, then choose Text to open Aa. */
export async function openAa(page: Page) {
  await page.getByRole('navigation', { name: 'Poem actions' }).waitFor();
  await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
}

/** Open the reciter from the player's voice caret (the readerHeart flag moves it into the mark's menu). */
export async function openVoice(page: Page, voice: string, how: 'click' | 'Enter' = 'click') {
  const item = page.getByRole('navigation', { name: 'Now playing' }).getByRole('button', { name: `Voice, ${voice}`, exact: true });
  if (how === 'Enter') await item.press('Enter'); else await item.click();
}

/**
 * Wait for a closed sheet to finish popping its history entry. Closing a sheet unmounts it, and the unmount then
 * calls history.back() on a timer (design-system/dismissable.ts), so the traversal lands after the sheet is gone.
 * A page.goto issued in that window is aborted (net::ERR_ABORTED) or leaves the page where it was.
 */
export async function sheetSettled(page: Page) {
  await page.waitForFunction(() => !(history.state as { sheet?: string } | null)?.sheet);
}
