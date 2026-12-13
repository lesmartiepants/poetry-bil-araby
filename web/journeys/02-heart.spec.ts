import { expect, test, type Locator, type Page } from '@playwright/test';
import { fresh, signedIn } from './helpers';

const TALL = 'amurru'; // overflows a 550px screen: scrolling folds the dock into the mark

async function fold(page: Page) {
  await page.setViewportSize({ width: 390, height: 550 });
  await page.goto(`./p/${TALL}?flags=readerHeart`);
  await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
  await page.evaluate(() => window.scrollTo(0, 130));
}
const centre = async (l: Locator) => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const topAt = (page: Page, [x, y]: readonly [number, number]) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className ?? '', [x, y]);

test.describe('2.2 the heart beside the mark', () => {
  test('2.2 folded, the heart mirrors Play and Play has no voice caret', async ({ page }) => {
    await fresh(page, signedIn);
    await fold(page);
    const heart = page.getByRole('button', { name: 'Keep', exact: true });
    const play = page.getByRole('navigation', { name: 'Now playing' }).getByRole('button', { name: 'Play', exact: true });
    await expect(heart).toBeVisible();
    await expect(play).toBeVisible();
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(400); // the fold settles
    const h = (await heart.boundingBox())!;
    const p = (await play.boundingBox())!;
    expect(h.width).toBe(p.width);
    expect(h.height).toBe(p.height);
    expect(Math.abs(h.y - p.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(h.x - (390 - (p.x + p.width)))).toBeLessThanOrEqual(1); // same inset from each edge
    expect(h.width).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByRole('button')).toHaveCount(1);
  });

  test('2.2 one tap on the heart keeps the poem; a second tap removes it', async ({ page }) => {
    await fresh(page, signedIn);
    await fold(page);
    await page.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Kept in Favorites' })).toBeVisible();
    const kept = page.getByRole('button', { name: 'Kept. Tap to remove', exact: true });
    await expect(kept).toHaveAttribute('aria-pressed', 'true');
    await kept.click();
    await expect(page.getByRole('button', { name: 'Keep', exact: true })).toHaveAttribute('aria-pressed', 'false');
  });

  test('2.3 the mark menu holds Insights, Voice, Share and Style; heart and Play dim under it', async ({ page }) => {
    await fresh(page, signedIn);
    await fold(page);
    await page.getByRole('button', { name: 'Actions' }).click();
    const menu = page.getByRole('group', { name: 'Poem actions' });
    await expect(menu.locator('button > span:last-child')).toHaveText(['Insights', 'Voice', 'Share', 'Style']);
    await page.waitForTimeout(500); // the dock and the tab bar settle
    const heart = page.getByRole('button', { name: 'Keep', exact: true });
    const play = page.getByRole('navigation', { name: 'Now playing' }).getByRole('button', { name: 'Play', exact: true });
    expect(await topAt(page, await centre(heart))).toContain('reader-actions-scrim');
    expect(await topAt(page, await centre(play))).toContain('reader-actions-scrim');
    // Voice opens the reciter, as the caret beside Play used to.
    await menu.getByRole('button', { name: 'Voice, Orus', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Choose a voice' })).toBeVisible();
    await expect(menu).toHaveCount(0);
  });
});
