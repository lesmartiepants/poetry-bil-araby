import { expect, test, type Locator } from '@playwright/test';
import { fresh } from './helpers';

test.describe('Area 3 · Listening', () => {
  test('3.1 Listen turns the dock into the player and the glow advances', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const gapAboveTabs = async (bar: Locator) => {
      const [barBox, tabBox] = await Promise.all([bar.boundingBox(), tabs.boundingBox()]);
      if (barBox && tabBox) return tabBox.y - (barBox.y + barBox.height);
    };
    const dock = page.getByRole('navigation', { name: 'Poem actions' });
    await expect.poll(() => gapAboveTabs(dock)).toBe(8);
    await dock.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect.poll(() => gapAboveTabs(player)).toBeGreaterThan(8);
    await expect(player.getByText('LINE 1 OF 4')).toBeVisible();
    await expect(page.locator('.word--now')).toHaveCount(1, { timeout: 3000 });
    await expect(player.getByText('LINE 2 OF 4')).toBeVisible({ timeout: 6000 });
    // The whole Arabic line glows, not only the word being said, and it follows the line.
    await expect(page.locator('.verse--active')).toHaveCount(1);
    await expect(page.locator('.verse--active .verse__ar')).toHaveCSS('text-shadow', /rgba\(201, 168, 76, 0\.35\)/);
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '1');
    await expect(page.locator('.verse:not(.verse--active) .verse__ar').first()).toHaveCSS('text-shadow', 'none');
    await expect(page.locator('.verse[data-line="0"] .word--past').first()).toHaveCSS('text-shadow', 'none');
    await expect(page.locator('.verse[data-line="2"] .word--past')).toHaveCount(0);
  });

  test('3.3 switching voice restarts the current line and becomes the default', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('button', { name: 'Voice, Orus', exact: true }).press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Choose a voice' });
    await expect(sheet).toBeFocused();
    await expect(sheet).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Tab');
    const firstVoice = sheet.getByRole('radio', { name: /Sulafat/ });
    await expect(firstVoice).toBeFocused();
    await expect(firstVoice).toHaveCSS('outline-style', 'solid');
    await expect(sheet.getByRole('radiogroup', { name: / voices$/ }).getByRole('radio')).toHaveCount(2);
    await expect(sheet.locator('.reciter-popover__group').first()).toHaveCSS('border-top-width', '0px');
    await sheet.getByRole('button', { name: 'All voices' }).click();
    await expect(sheet.getByRole('radiogroup', { name: 'Male voices', exact: true }).getByRole('radio')).toHaveText([/Orus/, /Enceladus/, /Iapetus/]);
    await expect(sheet.getByRole('radiogroup', { name: 'Female voices', exact: true }).getByRole('radio')).toHaveText([/Sulafat/, /Zephyr/, /Autonoe/]);
    // The pair keeps its column order when the catalogue expands.
    const groups = await sheet.getByRole('radiogroup').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((n) => n?.endsWith(' voices')));
    expect(groups).toEqual(['Female voices', 'Male voices']);
    await sheet.getByRole('radio', { name: /Enceladus/ }).click();
    await expect(page.getByRole('button', { name: 'Voice, Enceladus', exact: true })).toBeVisible();
    // Closing the sheet pops its own history entry; let that settle before leaving the page.
    await expect.poll(() => page.evaluate(() => (history.state as { sheet?: string } | null)?.sheet ?? null)).toBeNull();
    await page.goto('./you/reciter');
    await expect(page.getByRole('radio')).toHaveCount(6);
    await expect(page.getByRole('radio', { name: /Enceladus/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('3.12 the address carries the voice and source; a link with a voice plays it for that visit only', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    // Copying the address shares the recitation as heard.
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    // A friend's link: their voice plays here, whatever the case of its name.
    await page.goto('./p/amurru?voice=sulafat&source=auto');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.getByRole('button', { name: 'Voice, Sulafat', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/voice=Sulafat&source=auto$/);
    // Picking a voice yourself replaces the link's, and the address follows.
    await page.getByRole('button', { name: 'Voice, Sulafat', exact: true }).click();
    await page.getByRole('button', { name: 'All voices' }).click();
    await page.getByRole('dialog', { name: 'Choose a voice' }).getByRole('radio', { name: /Iapetus/ }).click();
    await expect(page.getByRole('button', { name: 'Voice, Iapetus', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/voice=Iapetus&source=auto$/);
    await expect.poll(() => page.evaluate(() => (history.state as { sheet?: string } | null)?.sheet ?? null)).toBeNull();
    // Opening a link never changed your saved voice: only your own pick did.
    await page.goto('./p/amurru?voice=Zephyr');
    await page.goto('./you/reciter');
    await expect(page.getByRole('radio', { name: /Iapetus/ })).toHaveAttribute('aria-checked', 'true');
    // Leaving the poem drops the parameters.
    await expect(page).toHaveURL(/\/you\/reciter$/);
  });

  test('3.7 tapping a verse while listening offers Play from here', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.locator("[data-line='3'] [data-word='0']").click();
    await page.getByRole('button', { name: 'Play from here' }).click();
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByText('LINE 4 OF 4')).toBeVisible();
  });

  test('3.10 without word timings the whole active line glows like a word and read lines grey', async ({ page }) => {
    await fresh(page, { 'mock.noTimings': '1' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.locator('.verse--active')).toHaveCount(1, { timeout: 3000 });
    const active = page.locator('.verse--active .word');
    const count = await active.count();
    await expect(page.locator('.word--now')).toHaveCount(count);
    await expect(page.locator('.verse--active .word--now')).toHaveCount(count);
    await expect(page.locator('.verse--active .verse__en .word')).toHaveCount(0); // English is unchanged
    await expect(page.locator('.verse--active')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByText('LINE 2 OF 4')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('.verse[data-line="0"] .word--past').first()).toBeVisible();
    await expect(page.locator('.verse[data-line="0"] .word--now')).toHaveCount(0);
  });

  test('3.11 a voice that fails keeps the current one and says so', async ({ page }) => {
    await fresh(page, { 'mock.failVoice': 'Autonoe' });
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('button', { name: 'Voice, Orus', exact: true }).click();
    await page.getByRole('button', { name: 'All voices' }).click();
    await page.getByRole('dialog', { name: 'Choose a voice' }).getByRole('radio', { name: /Autonoe/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Autonoe isn’t available now. Still reciting in Orus.' })).toBeVisible();
  });

  test('3.4–3.6 scrolling keeps the compact player and the recitation keeps going', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 620 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.locator('.word--now')).toHaveCount(1, { timeout: 3000 });
    const player = page.getByRole('navigation', { name: 'Now playing' });
    const voice = player.locator('.player__voice');
    const width = await player.evaluate((bar) => bar.getBoundingClientRect().width);
    const tabs = page.getByRole('navigation', { name: 'Main' });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(tabs).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(voice).toBeVisible();
    expect(await player.evaluate((bar) => bar.getBoundingClientRect().width)).toBe(width);
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();

    // The mark's menu still holds the place while the recitation runs.
    await page.getByRole('button', { name: 'Actions', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Poem actions' })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    const heldAt = await page.evaluate(() => window.scrollY);
    await expect(player.getByText(/LINE [2-4] OF 4/)).toBeVisible({ timeout: 6000 });
    expect(await page.evaluate(() => window.scrollY)).toBe(heldAt);
    await page.getByRole('button', { name: 'Close actions' }).click();

    // A deliberate scroll up brings the dock back in place of the player; its first button follows the recitation.
    await player.getByRole('button', { name: 'Pause' }).click(); // hold still so the labels are deterministic
    await page.mouse.move(195, 300);
    await page.mouse.wheel(0, -60); // a reader's own scroll, not one the app makes
    await expect(tabs).toBeVisible(); // the tab bar follows the scroll
    const dock = page.getByRole('navigation', { name: 'Poem actions' });
    await expect(dock).toBeVisible();
    await expect(player).toBeHidden();
    await dock.getByRole('button', { name: /RESUME/ }).click();
    await expect(dock.getByRole('button', { name: /PAUSE/ })).toBeVisible();
    await dock.getByRole('button', { name: /PAUSE/ }).click();
    await expect(dock.getByRole('button', { name: /RESUME/ })).toBeVisible();
  });

  test('3.4 the player shows the mark hint when scrolling hides navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /^listen$/i }).tap();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    const hint = page.getByRole('button', { name: 'Save, share, and more' });
    await expect(player).toBeVisible();
    await expect(hint).toHaveCount(0);
    await page.mouse.move(180, 200);
    await page.mouse.wheel(0, 130);
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
    await expect.poll(() => player.evaluate((bar) => window.innerHeight - bar.getBoundingClientRect().bottom)).toBe(50);
    await expect(hint).toBeInViewport({ ratio: 1 });
    await hint.tap();
    await expect(page.getByRole('group', { name: 'Poem actions' })).toBeVisible();
    await expect(hint).toHaveCount(0);
  });

  test('3.4 read-along follows verses and stops at the poem end', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 620 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();

    const player = page.getByRole('navigation', { name: 'Now playing' });
    const scrollY = () => page.evaluate(() => window.scrollY);
    await expect(player.getByText('LINE 2 OF 4')).toBeVisible();
    await expect.poll(scrollY).toBeGreaterThan(20);

    await page.mouse.move(100, 280);
    await page.mouse.wheel(0, -800);
    await expect.poll(scrollY).toBe(0);
    // The next verse starts after the scroll grace period, even though playback kept running.
    await expect(player.getByText('LINE 3 OF 4')).toBeVisible();
    await expect.poll(scrollY).toBeGreaterThan(20);
    const lastVerse = page.locator('[data-line="3"]');
    await expect.poll(() => lastVerse.evaluate((verse) =>
      document.querySelector('.player')!.getBoundingClientRect().top - verse.getBoundingClientRect().bottom,
    )).toBeGreaterThanOrEqual(15);
    const endScroll = await scrollY();
    await expect(lastVerse.locator('.word--now[data-word="4"]')).toBeVisible();
    await expect.poll(scrollY).toBe(endScroll);
  });

  test('3.1 loading shows Gold Arc, then Pause once playing', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByRole('button', { name: 'Loading' })).toBeVisible();
    await expect(player.locator('.player__loading')).toBeVisible();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(player.locator('.player__loading')).toHaveCount(0);
  });

  test('3.1 tapping Gold Arc stops the load and brings the dock back', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await page.getByRole('navigation', { name: 'Now playing' }).getByRole('button', { name: 'Loading' }).click();
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Now playing' })).toHaveCount(0);
  });

  test('3.14 finishing fills the ring and Replay starts at the first verse', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /^listen$/i }).click();
    const player = page.getByRole('navigation', { name: 'Now playing' });
    const replay = player.getByRole('button', { name: 'Replay' });
    await expect(replay).toBeVisible({ timeout: 20_000 });
    await expect(player.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    await expect(page.locator('.verse--active')).toHaveCount(0);
    await replay.click();
    await expect(player.getByText('LINE 1 OF 4')).toBeVisible();
    await expect(page.locator('.verse--active')).toHaveAttribute('data-line', '0');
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
    await page.getByRole('dialog', { name: 'This verse' }).getByRole('button', { name: 'Meaning', exact: true }).click();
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
    await page.getByRole('dialog', { name: 'This verse' }).getByRole('button', { name: 'Meaning', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(sheet.getByRole('heading', { name: 'the wall' })).toBeVisible();
    await expect(sheet.getByText('THE WORD')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Hear this word' }).click();
    await expect(sheet.getByRole('button', { name: 'Loading' })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible(); // the recitation paused, and does not resume by itself
    await expect(sheet.getByRole('button', { name: 'Stop' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Stop' }).click();
    await expect(sheet.getByRole('button', { name: 'Hear this word' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Hear this word' }).click();
    await expect(sheet.getByRole('button', { name: 'Stop' })).toBeVisible();
    await page.keyboard.press('Escape'); // the dev edge tab sits over the ×
    await expect(sheet).toHaveCount(0);
    await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible();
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


  test('3.4 read-along waits for the scroll key to be released', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 620 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.locator('.word--now')).toHaveCount(1);

    const scrollY = () => page.evaluate(() => window.scrollY);
    await page.keyboard.down('End');
    const atEnd = await page.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      return window.scrollY;
    });
    expect(atEnd).toBeGreaterThan(300);
    await page.waitForTimeout(1700);
    expect(await scrollY()).toBe(atEnd);
    await page.keyboard.up('End');
    await page.waitForTimeout(450);
    expect(await scrollY()).toBe(atEnd);
    await expect.poll(scrollY).toBeLessThan(atEnd - 100);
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
