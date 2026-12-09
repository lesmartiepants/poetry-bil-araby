import { expect, test } from '@playwright/test';
import { fresh } from './helpers';

const COLLECTION = 'women-who-wrote-the-canon';
const TALL = 'amurru'; // overflows a 550px screen by 500px: room to scroll down, up and to its end
const shown = /tabbar--reader-visible/;

test.describe('Navigation model · the tab bar follows the scroll, the mark is the way out, paths end inline', () => {
  test('2.2 a poem opened from a collection shows the tab bar; down hides it, a small scroll up and the end show it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto(`./p/${TALL}?journey=${COLLECTION}&step=1`);
    const tabs = page.getByTestId('tabbar');
    await expect(tabs).toHaveClass(shown);
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    // Short mock poem: scroll just past the fold point, where the end is not yet above the controls.
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(page.getByRole('button', { name: 'Actions' })).toBeVisible();
    await expect(tabs).not.toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, 100)); // a small, deliberate step up
    await expect(tabs).toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(tabs).not.toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(tabs).toHaveClass(shown); // the end of the poem always shows it
  });

  test('2.3 tapping the mark opens the fan and brings up the tab bar, with no overlap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto(`./p/${TALL}?journey=${COLLECTION}&step=1`);
    const tabs = page.getByTestId('tabbar');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(tabs).not.toHaveClass(shown);
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(tabs).toHaveClass(shown);
    const menu = page.getByRole('menu', { name: 'Actions' });
    await expect(menu.getByRole('menuitem', { name: 'Aa', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Text' })).toHaveCount(0);
    await page.waitForTimeout(500); // the fan and the bar settle
    const bar = (await tabs.boundingBox())!;
    const items = menu.locator('.fan__item, .fan__close');
    const n = await items.count();
    expect(n).toBe(5); // the folded mark is itself the fan's centre
    for (let i = 0; i < n; i++) {
      const b = (await items.nth(i).boundingBox())!;
      expect(b.y + b.height, `fan item ${i} sits above the tab bar`).toBeLessThanOrEqual(bar.y);
    }
    // The bar stays the way out while the fan is open, and after it closes, until the next scroll down.
    await expect(tabs.getByRole('link', { name: 'Library' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(tabs).toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, 150));
    await expect(tabs).not.toHaveClass(shown);
  });

  test('10.2 a collection poem ends inline with the next poem and See all, and the step is recorded', async ({ page }) => {
    await fresh(page);
    await page.goto(`./collection/${COLLECTION}`);
    await page.getByRole('link', { name: /POEM 01/ }).click();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await expect(page.getByRole('link', { name: 'Poem 1 complete' })).toHaveCount(0); // no big button: it ends inline
    const footer = page.getByRole('region', { name: 'Women who wrote the canon progress' });
    await expect(footer.getByRole('link', { name: /POEM 2 OF 3/ })).toBeVisible();
    await expect(footer.locator('.next-step .next-step__read')).toHaveText(/READ/);
    await page.waitForFunction((slug) => (JSON.parse(localStorage.getItem('mock.progress') ?? '[]') as { slug: string; position: number }[])
      .some((p) => p.slug === slug && p.position === 1), COLLECTION);
    await footer.getByRole('link', { name: 'See all three' }).click();
    await expect(page).toHaveURL(new RegExp(`/collection/${COLLECTION}$`));
  });

  test('9.7 an old /journey/:slug/done/:n link redirects to that step’s poem', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey/your-first-seven/done/2');
    await expect(page).toHaveURL(/\/p\/[^?]+\?journey=your-first-seven&step=2&voice=Orus&source=auto$/);
    await expect(page.getByTestId('reader')).toBeVisible();
  });

  test('10.2 the lit tab stays Explore through Explore → collection → poem → end → next poem → See all', async ({ page }) => {
    await fresh(page);
    await page.goto('./explore/collections');
    const lit = page.getByRole('navigation', { name: 'Main' }).locator('[aria-current]');
    await expect(lit).toHaveAttribute('aria-label', 'Explore');
    await page.getByRole('link', { name: /Women who wrote the canon/ }).first().click();
    await expect(lit).toHaveAttribute('aria-label', 'Explore');
    await page.getByRole('link', { name: /POEM 01/ }).click();
    await expect(lit).toHaveAttribute('aria-label', 'Explore');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await page.locator('.next-step').click();
    await expect(page).toHaveURL(/step=2/);
    await expect(lit).toHaveAttribute('aria-label', 'Explore');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await page.getByRole('link', { name: /See all three/ }).click();
    await expect(page).toHaveURL(/\/collection\//);
    await expect(lit).toHaveAttribute('aria-label', 'Explore');
  });

  test('9.7 the lit tab stays Journey through Pathways → journey → step → end → next step', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey?tab=pathways');
    const lit = page.getByRole('navigation', { name: 'Main' }).locator('[aria-current]');
    await page.getByRole('link', { name: /Your first seven/ }).click();
    await expect(lit).toHaveAttribute('aria-label', 'Journey');
    await page.getByRole('link', { name: /HEAVEN 3/ }).last().click();
    await expect(lit).toHaveAttribute('aria-label', 'Journey');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await page.locator('.next-step').click();
    await expect(page).toHaveURL(/step=4/);
    await expect(lit).toHaveAttribute('aria-label', 'Journey');
  });

  test('3.6 listening, switching tabs and coming back shows the player paused at that line; Resume plays', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 2 OF 4')).toBeVisible({ timeout: 8000 });
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Library' }).click();
    await expect(page).toHaveURL(/\/library/);
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Explore' }).click();
    await expect(page).toHaveURL(/\/p\/amurru/);
    await expect(player).toBeVisible();
    await expect(player.getByText(/LINE [2-4] OF 4/)).toBeVisible();
    const line = await player.getByText(/LINE \d OF 4/).textContent();
    await page.waitForTimeout(1200);
    await expect(player.getByText(line!)).toBeVisible(); // paused: it does not advance
    await expect(player.getByRole('button', { name: 'Play' })).toBeVisible();
    await player.getByRole('button', { name: 'Play' }).click();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 5000 });
    // Opening a different poem forgets it.
    await page.goto('./p/araka');
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
  });

  test('2.2 a reload mid-poem keeps the scroll position', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 150);
    await page.evaluate(() => window.scrollTo(0, 120));
    await page.waitForFunction(() => sessionStorage.getItem('reader.y.amurru') === '120');
    await page.reload();
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(120);
  });
});
