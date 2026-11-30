import { expect, test } from '@playwright/test';
import { fresh } from './helpers';

test.describe('Area 3 · Listening', () => {
  test('3.1 Listen turns the dock into the player and the glow advances', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 1 OF 4')).toBeVisible();
    await expect(page.locator('.word--now')).toHaveCount(1, { timeout: 3000 });
    await expect(player.getByText('LINE 2 OF 4')).toBeVisible({ timeout: 6000 });
    // The whole Arabic line glows, not only the word being said, and it follows the line.
    await expect(page.locator('.verse--active')).toHaveCount(1);
    await expect(page.locator('.verse--active .verse__ar')).toHaveCSS('text-shadow', /rgba\(201, 168, 76, 0\.35\)/);
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '1');
    await expect(page.locator('.verse:not(.verse--active) .verse__ar').first()).toHaveCSS('text-shadow', 'none');
  });

  test('3.3 switching voice restarts the current line and becomes the default', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('button', { name: /ORUS/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Choose a voice' });
    await expect(sheet.getByRole('radiogroup', { name: 'Male voices', exact: true }).getByRole('radio')).toHaveText([/Orus/, /Enceladus/, /Iapetus/]);
    await expect(sheet.getByRole('radiogroup', { name: 'Female voices', exact: true }).getByRole('radio')).toHaveText([/Sulafat/, /Zephyr/, /Autonoe/]);
    // Male voices are listed before female ones.
    const groups = await sheet.getByRole('radiogroup').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((n) => n?.endsWith(' voices')));
    expect(groups).toEqual(['Male voices', 'Female voices']);
    await sheet.getByRole('radio', { name: /Enceladus/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /ENCELADUS/ })).toBeVisible();
    // Closing the sheet pops its own history entry; let that settle before leaving the page.
    await expect.poll(() => page.evaluate(() => (history.state as { sheet?: string } | null)?.sheet ?? null)).toBeNull();
    await page.goto('./you/reciter');
    await expect(page.getByRole('radio')).toHaveCount(6);
    await expect(page.getByRole('radio', { name: /Enceladus/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('3.7 tapping a verse while listening offers Play from here', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.locator("[data-line='3'] [data-word='0']").click();
    await page.getByRole('button', { name: 'Play from here' }).click();
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByText('LINE 4 OF 4')).toBeVisible();
  });

  test('3.10 without word timings the verse is highlighted instead of words', async ({ page }) => {
    await fresh(page, { 'mock.noTimings': '1' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.locator('.verse--active')).toHaveCount(1, { timeout: 3000 });
    await page.waitForTimeout(800);
    await expect(page.locator('.word--now')).toHaveCount(0);
  });

  test('3.11 a voice that fails keeps the current one and says so', async ({ page }) => {
    await fresh(page, { 'mock.failVoice': 'Autonoe' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('button', { name: /ORUS/ }).click();
    await page.getByRole('dialog', { name: 'Choose a voice' }).getByRole('radio', { name: /Autonoe/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Autonoe isn’t available now. Still reciting in Orus.' })).toBeVisible();
  });

  test('3.4–3.6 scrolling keeps the full player; the fan shows Pause and the recitation keeps going', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.locator('.word--now')).toHaveCount(1, { timeout: 3000 });
    await page.evaluate(() => window.scrollTo(0, 600));
    const player = page.getByRole('navigation', { name: 'Now playing' });
    // No collapsed pill: the voice picker, the segments and the notices stay at every scroll position.
    await expect(player.locator('.player__voice')).toBeVisible();
    await expect(player.locator('.player__segs')).toBeVisible();
    await expect(page.locator('.player--pill')).toHaveCount(0);
    await expect(player.getByRole('button', { name: 'Show the player' })).toHaveCount(0);
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    await player.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menu', { name: 'Actions' }).getByRole('menuitem', { name: 'Pause' })).toBeVisible();
    await page.getByRole('button', { name: 'Close actions' }).click();
    await expect(player.getByText(/LINE 2 OF 4/)).toBeVisible({ timeout: 6000 });
  });

  test('3.4 the page follows the voice line by line, and holds still after a manual scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 520 });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const inView = (line: number) => page.locator(`[data-line='${line}']`).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight - 100; // above the player bar
    });
    await expect.poll(() => inView(1), { timeout: 8000 }).toBe(true);
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '1');
    await expect.poll(() => inView(2), { timeout: 8000 }).toBe(true);
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '2');
    // A wheel by the reader holds the page for a few seconds: the next line advances without moving it.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.wheel(0, 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '3', { timeout: 8000 });
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5); // the wheel's own pixel, no follow-scroll
  });

  test('3.1 loading shows a spinner, then Pause once playing', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByRole('button', { name: 'Loading' })).toBeVisible();
    await expect(player.locator('.spinner')).toBeVisible();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(player.locator('.spinner')).toHaveCount(0);
  });

  test('3.1 tapping the spinner stops the load and brings the dock back', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('navigation', { name: 'Now playing' }).getByRole('button', { name: 'Loading' }).click();
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Now playing' })).toHaveCount(0);
  });

  test('3.8 the player button reads Try again and restarts the recitation', async ({ page }) => {
    await fresh(page, { 'mock.ttsFail': '1' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('button', { name: /The recitation won’t load/ })).toBeVisible();
    await player.getByRole('button', { name: 'Try again' }).click();
    await expect(player.getByRole('button', { name: 'Loading' })).toBeVisible();
  });

  test('3.7 while listening, tapping a word highlights it and Meaning opens that word', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const word = page.locator("[data-line='1'] [data-word='2']");
    const text = (await word.innerText()).trim();
    await word.click();
    await expect(page.locator('.word--selected')).toHaveCount(1);
    await expect(page.locator('.word--selected')).toHaveText(text);
    await page.getByRole('button', { name: 'Meaning' }).click();
    const sheet = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(sheet.locator('[lang=ar]').first()).toHaveText(text);
    await expect(page.locator('.word--selected')).toHaveText(text);
    await page.keyboard.press('Escape'); // the dev edge tab sits over the ×
    await expect(page.locator('.word--selected')).toHaveCount(0);
  });

  test('3.7 closing the verse menu clears the tapped word', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.locator("[data-line='1'] [data-word='1']").click();
    await expect(page.locator('.word--selected')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.word--selected')).toHaveCount(0);
  });

  test('2.6 the gloss leads with the translation; Hear this word pauses the recitation and closing stops it', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.locator("[data-line='1'] [data-word='2']").click();
    await page.getByRole('button', { name: 'Meaning' }).click();
    const sheet = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(sheet.getByRole('heading', { name: 'the wall' })).toBeVisible();
    await expect(sheet.getByText('THE WORD')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Hear this word' }).click();
    await expect(sheet.getByRole('button', { name: 'Loading' })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Play' })).toBeVisible(); // the recitation paused, and does not resume by itself
    await expect(sheet.getByRole('button', { name: 'Stop' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Stop' }).click();
    await expect(sheet.getByRole('button', { name: 'Hear this word' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Hear this word' }).click();
    await expect(sheet.getByRole('button', { name: 'Stop' })).toBeVisible();
    await page.keyboard.press('Escape'); // the dev edge tab sits over the ×
    await expect(sheet).toHaveCount(0);
    await expect(player.getByRole('button', { name: 'Play' })).toBeVisible();
  });

  test('2.6 a word that will not play says so quietly and the button returns to play', async ({ page }) => {
    await fresh(page, { 'mock.wordFail': '1' });
    await page.goto('./p/amurru');
    await page.locator("[data-line='1'] [data-word='2']").click();
    const sheet = page.getByRole('dialog', { name: 'Word meaning' });
    await sheet.getByRole('button', { name: 'Hear this word' }).click();
    await expect(sheet.getByText('Couldn’t play that word.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Hear this word' })).toBeVisible();
  });

  test('3.9 a recitation that stalls says where it stopped and resumes from there', async ({ page }) => {
    await fresh(page, { 'mock.stall': '1' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const notice = page.getByRole('alert').filter({ hasText: 'The recitation stopped. Resume from line 2.' });
    await expect(notice).toBeVisible({ timeout: 6000 });
    await notice.getByRole('button', { name: 'RESUME' }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByText('LINE 3 OF 4')).toBeVisible({ timeout: 6000 });
  });

  test('3.8 a recitation that won’t load offers Try again', async ({ page }) => {
    await fresh(page, { 'mock.ttsFail': '1' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.getByRole('button', { name: /The recitation won’t load/ })).toBeVisible();
  });
});
