import { expect, test, type Page } from '@playwright/test';
import { fresh, signedIn } from './helpers';

const COLLECTION = 'women-who-wrote-the-canon';
const TALL = 'amurru'; // overflows a 550px screen by 500px: room to scroll down, up and to its end
const shown = /tabbar--reader-visible/;
// Continue reading (#820): the place last read in each tab, finished or not; only × removes it. 'amurru' is poem 87201 (4 lines), 'qifa' is 1001 (2 lines).
// The seeded device is this browser's own, so Continue restores by scroll; a place from another device restores by verse.
const PLACE = { poemId: '87201', slug: 'amurru', line: 3, of: 4, y: 240, at: 1764547200000, device: 'dev-A' };
const QIFA = { poemId: '1001', slug: 'qifa', line: 2, of: 2, y: 120, at: 1764547200000, device: 'dev-A' };
type Tab = 'journey' | 'explore' | 'library';
const seeded = (slots: Partial<Record<Tab, object>> = { explore: PLACE }) => ({ 'continue.reading': JSON.stringify(slots), 'device.id': 'dev-A', ...signedIn });
/** A tab's place as stored, or null when it is empty or cleared. */
const slotOf = (page: Page, tab: Tab) => page.evaluate((t) => {
  const s = JSON.parse(localStorage.getItem('continue.reading') ?? '{}')[t];
  return s && !s.cleared ? s : null;
}, tab);
const mainTab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });
const strip = (page: Page) => page.getByRole('region', { name: 'Continue reading' });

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

  test('2.3 tapping the mark opens the unfolding dock and brings up the tab bar, with no overlap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto(`./p/${TALL}?journey=${COLLECTION}&step=1`);
    const tabs = page.getByTestId('tabbar');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(tabs).not.toHaveClass(shown);
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(tabs).toHaveClass(shown);
    const menu = page.getByRole('group', { name: 'Poem actions' });
    await expect(menu.getByRole('button', { name: 'Style', exact: true })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Listen' })).toHaveCount(0);
    await page.waitForTimeout(500); // the dock and the bar settle
    const bar = (await tabs.boundingBox())!;
    const items = menu.getByRole('button');
    const n = await items.count();
    expect(n).toBe(4);
    for (let i = 0; i < n; i++) {
      const b = (await items.nth(i).boundingBox())!;
      expect(b.y + b.height, `dock action ${i} sits above the tab bar`).toBeLessThanOrEqual(bar.y);
    }
    // The reader holds its place while the dock is open. Blank dock padding and the scrim dismiss it.
    await expect(tabs.getByRole('link', { name: 'Library' })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
    const scrollY = () => page.evaluate(() => window.scrollY);
    const heldAt = await scrollY();
    await page.mouse.move(100, 140);
    await page.mouse.wheel(0, 220);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await scrollY()).toBe(heldAt);
    const dockBox = (await menu.boundingBox())!;
    await page.touchscreen.tap(dockBox.x + dockBox.width / 2, dockBox.y + 3);
    await expect(menu).toHaveCount(0);
    const activeOverlay = () => page.evaluate(() => history.state?.sheet ?? null);
    await expect.poll(activeOverlay).toBe(null);
    await page.getByRole('button', { name: 'Actions', exact: true }).tap();
    await expect(menu).toBeVisible();
    await page.touchscreen.tap(100, 140);
    await expect(menu).toHaveCount(0);
    await expect.poll(activeOverlay).toBe(null);
    await expect(tabs).toHaveClass(shown);
    expect(await scrollY()).toBe(heldAt);
    await expect(page.locator('html')).not.toHaveCSS('overflow-y', 'hidden');
    await page.mouse.wheel(0, 20);
    await expect.poll(scrollY).toBeGreaterThan(heldAt);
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

  test('3.6 / 3.13 listening, switching tabs and coming back (by Continue) shows the player paused at that line; Resume plays', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 }); // short enough that the end of the poem is never in view
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 2 OF 4')).toBeVisible({ timeout: 8000 });
    await mainTab(page, 'Library').click();
    await expect(page).toHaveURL(/\/library/);
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/new\/explore$/); // a tab never lands mid-poem; the strip offers it
    await strip(page).getByRole('button', { name: /Continue reading I pass by the dwellings, line [2-4] of 4/ }).click();
    await expect(page).toHaveURL(/\/p\/amurru/);
    await expect(player).toBeVisible();
    await expect(player.getByText(/LINE [2-4] OF 4/)).toBeVisible();
    const line = await player.getByText(/LINE \d OF 4/).textContent();
    await page.waitForTimeout(1200);
    await expect(player.getByText(line!)).toBeVisible(); // paused: it does not advance
    await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible();
    await player.getByRole('button', { name: 'Resume' }).click();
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

  test('9.11 leaving a poem halfway offers it back on Journey; Continue reopens it at that line with Journey lit', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./journey');
    await page.getByRole('link', { name: 'Enter the poem' }).click();
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(page.getByTestId('tabbar')).not.toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, 100)); // a small step up brings the tab bar back; still past 80 px
    await expect(page.getByTestId('tabbar')).toHaveClass(shown);
    await page.waitForTimeout(500); // the bar settles
    await mainTab(page, 'Journey').click();
    await expect(page).toHaveURL(/\/new\/journey$/);
    const offer = strip(page);
    await expect(offer).toBeVisible();
    await expect(offer.getByText(/^CONTINUE · LINE [1-4] OF 4$/)).toBeVisible();
    const saved = (await slotOf(page, 'journey'))!;
    expect(saved).toMatchObject({ poemId: '87201', slug: 'amurru', of: 4 });
    expect(saved.y).toBeGreaterThan(80);
    expect(await slotOf(page, 'explore')).toBeNull(); // Tonight owned the visit
    // The strip sits clear of the tab bar.
    const bar = (await page.getByTestId('tabbar').boundingBox())!;
    const box = (await offer.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await offer.getByRole('button', { name: /^Continue reading I pass by the dwellings, line \d of 4$/ }).click();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    await expect(page.getByTestId('tabbar').locator('[aria-current]')).toHaveAttribute('aria-label', 'Journey');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(80);
    expect(await slotOf(page, 'journey')).toMatchObject({ poemId: '87201' }); // the offer stays while reading; leaving saves over it
  });

  test('9.11 Tonight fits with the strip: Enter clears "Why tonight" and the strip at 390×844 and 375×667', async ({ page }) => {
    for (const size of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
      await page.setViewportSize(size);
      await fresh(page, seeded({ journey: PLACE }));
      await page.goto('./journey');
      const offer = strip(page);
      await expect(offer).toBeVisible();
      const enter = (await page.getByRole('link', { name: 'Enter the poem' }).boundingBox())!;
      const reason = (await page.locator('.tonight__reason').boundingBox())!;
      const dock = (await offer.boundingBox())!;
      expect(enter.y, `Enter below the reason at ${size.height}`).toBeGreaterThanOrEqual(reason.y + reason.height);
      expect(enter.y + enter.height, `Enter above the strip at ${size.height}`).toBeLessThanOrEqual(dock.y);
    }
  });

  test('4.8 the strip shows on Explore; × dismisses it, and it stays gone after a reload', async ({ page }) => {
    await fresh(page, seeded());
    await page.goto('./explore');
    const offer = strip(page);
    await expect(offer).toBeVisible();
    await expect(offer.getByText('CONTINUE · LINE 3 OF 4')).toBeVisible();
    await expect(offer.getByText('I pass by the dwellings')).toBeVisible();
    await offer.getByRole('button', { name: 'Dismiss' }).click();
    await expect(offer).toHaveCount(0);
    expect(await slotOf(page, 'explore')).toBeNull();
    for (const path of ['./journey', './journey?tab=pathways', './library']) {
      await page.goto(path);
      await expect(page.getByTestId('tabbar')).toBeVisible();
      await expect(strip(page)).toHaveCount(0);
    }
    await page.reload();
    await expect(page.getByTestId('tabbar')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
  });

  test('8.16 the Library hub shows the strip; 8.17 Poems shows the hero card instead, and Start over opens the poem at the top and keeps the offer', async ({ page }) => {
    await fresh(page, seeded({ library: PLACE }));
    await page.goto('./library');
    await expect(strip(page)).toBeVisible();
    await expect(page.locator('.continue-strip')).toHaveCount(1);
    await page.getByRole('radio', { name: 'POEMS' }).click();
    await expect(page.locator('.continue-strip')).toHaveCount(0);
    const hero = page.locator('.continue-hero');
    await expect(hero).toBeVisible();
    await expect(hero.getByText('CONTINUE READING')).toBeVisible();
    await expect(hero.getByText('MAJNUN LAYLA')).toBeVisible();
    await expect(hero.getByText('You stopped at line 3 of 4')).toBeVisible();
    await expect(hero.getByRole('progressbar', { name: 'Poem progress' })).toHaveAttribute('aria-valuenow', '3');
    await hero.getByRole('button', { name: 'START OVER' }).click();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    await expect(page.getByTestId('tabbar').locator('[aria-current]')).toHaveAttribute('aria-label', 'Library');
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(0);
    expect(await slotOf(page, 'library')).toMatchObject({ poemId: '87201' }); // only × removes an offer
  });

  test('4.8 the gold round › on the strip continues too (a tap, not only the text)', async ({ page }) => {
    await fresh(page, seeded());
    await page.goto('./explore');
    await strip(page).locator('.continue-strip__go').click(); // by position: the disc is aria-hidden, so a role click would miss a dead target
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    await expect(page.getByTestId('tabbar').locator('[aria-current]')).toHaveAttribute('aria-label', 'Explore');
  });

  test('a poem tapped from a scrolled list opens at its title, and leaving it at once keeps the earlier strip', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page, { ...seeded({ library: PLACE }), 'mock.keeps': JSON.stringify(['87201', '1001', '1002', '1003', '1004', '1006']) });
    await page.goto('./library?tab=poems');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 150);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(150);
    await page.locator('main').getByText('Stop, let us weep').last().click();
    await expect(page).toHaveURL(/\/p\//);
    await expect(page.getByTestId('reader')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
    await mainTab(page, 'Journey').click();
    await expect(page).toHaveURL(/\/new\/journey$/);
    expect(await slotOf(page, 'library')).toMatchObject({ poemId: '87201' });
  });

  test('8.17 Continue on the hero reopens the poem', async ({ page }) => {
    await fresh(page, seeded({ library: PLACE }));
    await page.goto('./library?tab=poems');
    await page.locator('.continue-hero').getByRole('button', { name: /^Continue reading/ }).click();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    await expect(page.getByTestId('tabbar').locator('[aria-current]')).toHaveAttribute('aria-label', 'Library');
  });

  test('finishing a poem keeps it on offer, at its last line, in its own tab', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page, seeded({}));
    await page.goto('./explore');
    await page.goto('./p/amurru'); // a poem opened directly belongs to Explore
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 150);
    // Scroll to the true bottom: the end of the poem grows once its doors load, so wait until the page stops growing.
    let height = 0;
    await expect.poll(async () => {
      const before = height;
      height = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return document.documentElement.scrollHeight; });
      return height === before;
    }, { intervals: [400] }).toBe(true);
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/new\/explore$/);
    await expect(strip(page).getByText('CONTINUE · LINE 4 OF 4')).toBeVisible();
    expect(await slotOf(page, 'explore')).toMatchObject({ poemId: '87201', line: 4, of: 4 });
    await mainTab(page, 'Journey').click();
    await expect(strip(page)).toHaveCount(0); // it is Explore's, not every tab's
  });

  test('8.17 the card for a poem read to the end says so', async ({ page }) => {
    await fresh(page, seeded({ library: { ...PLACE, line: 4 } }));
    await page.goto('./library?tab=poems');
    await expect(page.locator('.continue-hero').getByText('You read to the end · 4 lines')).toBeVisible();
  });

  test('a short poem read without scrolling is offered back too', async ({ page }) => {
    await fresh(page, seeded({}));
    await page.goto('./explore');
    await page.goto('./p/qifa');
    await expect(page.getByTestId('reader')).toBeVisible();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300); // the end observer settles
    await mainTab(page, 'Journey').click();
    await mainTab(page, 'Explore').click();
    await expect(strip(page).getByText('Stop, let us weep')).toBeVisible();
  });

  test('opening a poem and leaving at the top keeps the earlier strip', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page, seeded({ explore: QIFA }));
    await page.goto('./p/amurru');
    await expect(page.getByTestId('reader')).toBeVisible();
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/new\/explore$/);
    await expect(strip(page).getByText('Stop, let us weep')).toBeVisible();
    expect(await slotOf(page, 'explore')).toMatchObject({ poemId: '1001' });
  });

  test('9.11 4.8 8.16 each tab offers only its own place; × on one keeps the others', async ({ page }) => {
    await fresh(page, seeded({ journey: PLACE, explore: QIFA }));
    await page.goto('./journey');
    await expect(strip(page).getByText('I pass by the dwellings')).toBeVisible();
    await expect(strip(page).getByText('Stop, let us weep')).toHaveCount(0);
    await mainTab(page, 'Explore').click();
    await expect(strip(page).getByText('Stop, let us weep')).toBeVisible();
    await expect(strip(page).getByText('I pass by the dwellings')).toHaveCount(0);
    await mainTab(page, 'Library').click();
    await expect(page).toHaveURL(/\/library/);
    await expect(page.getByTestId('tabbar')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
    await mainTab(page, 'Explore').click();
    await strip(page).getByRole('button', { name: 'Dismiss' }).click();
    await expect(strip(page)).toHaveCount(0);
    expect(await slotOf(page, 'journey')).toMatchObject({ poemId: '87201' });
    await mainTab(page, 'Journey').click();
    await expect(strip(page).getByText('I pass by the dwellings')).toBeVisible();
  });

  test('a poem sits in one tab: opened from Explore and left halfway, it moves out of Journey', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page, seeded({ journey: PLACE }));
    await page.goto('./p/amurru'); // direct entry belongs to Explore
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(page.getByTestId('tabbar')).not.toHaveClass(shown);
    await page.evaluate(() => window.scrollTo(0, 100)); // a small step up brings the tab bar back; still past 80 px
    await expect(page.getByTestId('tabbar')).toHaveClass(shown);
    await page.waitForTimeout(500);
    await mainTab(page, 'Journey').click();
    await expect(page).toHaveURL(/\/new\/journey$/);
    await expect(strip(page)).toHaveCount(0);
    expect(await slotOf(page, 'journey')).toBeNull();
    expect(await slotOf(page, 'explore')).toMatchObject({ poemId: '87201' });
    await mainTab(page, 'Explore').click();
    await expect(strip(page).getByText('I pass by the dwellings')).toBeVisible();
  });

  test('a place left on another device appears at start, and Continue puts its verse back where it was read', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    const other = { tab: 'explore', poemId: '87201', slug: 'amurru', line: 3, of: 4, y: 99999, at: 1764547200000, device: 'dev-B' };
    await fresh(page, { ...signedIn, 'device.id': 'dev-A', 'mock.readingPlace': JSON.stringify([other]) });
    await page.goto('./explore');
    const offer = strip(page);
    await expect(offer.getByText('CONTINUE · LINE 3 OF 4')).toBeVisible();
    await offer.getByRole('button', { name: /^Continue reading/ }).click();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    const verse = page.locator('.verse').nth(2);
    await expect(verse).toBeVisible();
    // Back where it was read, about halfway down (not at the top, which would skip the verses read above it).
    await expect.poll(async () => Math.round((await verse.boundingBox())?.y ?? -1)).toBeGreaterThan(550 * 0.5 - 30);
    expect((await verse.boundingBox())!.y).toBeLessThan(550 * 0.5 + 30);
    // Leaving again without scrolling keeps the same line.
    await page.mouse.wheel(0, -30);
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/new\/explore$/);
    await expect(strip(page).getByText('CONTINUE · LINE 3 OF 4')).toBeVisible();
  });

  test('a place saved on this device is also kept for the account', async ({ page }) => {
    await fresh(page, seeded({ explore: PLACE }));
    await page.goto('./explore');
    await expect(strip(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.readingPlace') ?? '[]'))).toMatchObject([{ tab: 'explore', poemId: '87201', device: 'dev-A' }]);
  });

  test('signing out takes the places off this device', async ({ page }) => {
    await fresh(page, seeded({ explore: PLACE }));
    await page.goto('./explore');
    await expect(strip(page)).toBeVisible();
    await mainTab(page, 'You').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await mainTab(page, 'Explore').click();
    await expect(page.getByTestId('tabbar')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
    expect(await slotOf(page, 'explore')).toBeNull();
  });

  test('9.5 Pathways shows the strip and "From your last poem" side by side, each from its own record', async ({ page }) => {
    await fresh(page, { ...seeded({ journey: PLACE }), 'mock.lastRead': JSON.stringify('1002') });
    await page.goto('./journey?tab=pathways');
    await expect(strip(page).getByText('I pass by the dwellings')).toBeVisible();
    await expect(page.getByRole('region', { name: 'From your last poem' }).locator('.door-card')).toHaveCount(3);
  });

  test('a tab tap never lands mid-poem; a remembered collection still reopens', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await expect(page.getByTestId('tabbar')).toHaveClass(shown);
    await mainTab(page, 'Library').click();
    await expect(page).toHaveURL(/\/library/);
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/new\/explore$/);
    await page.goto(`./collection/${COLLECTION}`);
    await mainTab(page, 'Library').click();
    await expect(page).toHaveURL(/\/library/);
    await mainTab(page, 'Explore').click();
    await expect(page).toHaveURL(new RegExp(`/collection/${COLLECTION}$`));
  });

  test('closing the page mid-poem records the place, and the strip shows it next time', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight > 300);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(page.getByRole('button', { name: 'Actions' })).toBeVisible();
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
    const saved = (await slotOf(page, 'explore'))!; // a direct entry belongs to Explore
    expect(saved).toMatchObject({ poemId: '87201', of: 4, y: 130 });
    expect(saved.line).toBeGreaterThanOrEqual(1);
    await page.goto('./explore');
    await expect(strip(page).getByText(`CONTINUE · LINE ${saved.line} OF 4`)).toBeVisible();
  });
});
