import { expect, test } from '@playwright/test';
import { fresh, openAa } from './helpers';

test.describe('Area 2 · Reading', () => {
  test('2.1 a poem opens with its title, poet and verses', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await expect(page.getByRole('heading', { name: 'أمرُّ على الديار' })).toBeVisible();
    await expect(page.getByText("I pass by the dwellings, Layla's dwellings,")).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
  });

  test('2.4 Aa: font, size, page and vowel marks apply live and survive a reload', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await openAa(page);
    const aa = page.getByRole('dialog', { name: 'Aa', exact: true });
    await aa.getByRole('radio', { name: /NASKH/ }).click();
    await aa.getByRole('radio', { name: /PARCHMENT/ }).click();
    await aa.getByRole('switch', { name: 'Vowel marks' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-page', 'parchment');
    await expect(page.getByText('امر علي الديار').or(page.getByText('أمر على الديار ديار ليلى'))).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-page', 'parchment');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--reading-font'))).toContain('Naskh');
  });

  test('2.4 show under the Arabic: Sounds adds transliteration above the English', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await openAa(page);
    const lens = page.getByRole('radiogroup', { name: 'Show under the Arabic' });
    await lens.getByRole('radio', { name: /^Arabic/ }).click();
    await lens.getByRole('radio', { name: /\+ Sounds/ }).click();
    await expect(lens.getByRole('radio', { name: /\+ Sounds/ })).toBeChecked();
    await expect(lens.locator('[data-selection-ink]').filter({ hasText: '+ English' })).toHaveCSS('visibility', 'hidden');
    const under = page.locator('.verse').first().locator('.verse__en');
    await expect(under).toHaveCount(2);
    await expect(under.first()).toContainText('diyari');
    await expect(under.last()).toHaveText("I pass by the dwellings, Layla's dwellings,");
    await lens.getByRole('radio', { name: /\+ English/ }).click();
    await expect(under).toHaveText(["I pass by the dwellings, Layla's dwellings,"]);
    await lens.getByRole('radio', { name: /^Arabic/ }).click();
    await expect(under).toHaveCount(0);
  });

  test('2.5 Insights opens over the poem with The meaning and The poet', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.getByRole('button', { name: 'Insights' }).click();
    const s = page.getByRole('dialog', { name: 'Insights' });
    await expect(s).toBeFocused();
    await expect(s).toHaveCSS('outline-style', 'none');
    await expect(s.getByText(/kisses the walls/)).toBeVisible();
    await s.getByRole('radio', { name: 'THE POET' }).click();
    await expect(s.getByText(/Qays ibn al-Mulawwah/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'أمرُّ على الديار' })).toBeVisible();
  });

  test('2.17 bilingual end actions open the requested Insights tab and return to the same place', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    const index = page.getByRole('region', { name: 'Poem insights' });
    const sheet = page.getByRole('dialog', { name: 'Insights' });
    const meaning = index.getByRole('button', { name: 'Meaning of the poem معنى القصيدة' });
    const poet = index.getByRole('button', { name: 'About the poet عن الشاعر' });
    await expect(meaning).not.toBeInViewport();
    await index.scrollIntoViewIfNeeded();
    await expect(meaning).toBeInViewport();
    await expect(poet).toBeInViewport();
    const scrollY = await page.evaluate(() => window.scrollY);

    await poet.getByText('عن الشاعر').tap();
    await expect(sheet).toBeFocused();
    await expect(sheet).toHaveCSS('outline-style', 'none');
    await expect(sheet.getByRole('radio', { name: 'THE POET' })).toHaveAttribute('aria-checked', 'true');
    await expect(sheet.getByText(/Qays ibn al-Mulawwah/)).toBeVisible();
    await sheet.getByRole('button', { name: 'Done' }).tap();
    await expect(poet).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

    await meaning.press('Enter');
    await expect(sheet).toBeFocused();
    await expect(sheet).toHaveCSS('outline-style', 'none');
    await expect(sheet.getByRole('radio', { name: 'THE MEANING' })).toHaveAttribute('aria-checked', 'true');
    await expect(sheet.getByText(/kisses the walls/)).toBeVisible();
    await page.keyboard.press('Tab');
    const done = sheet.getByRole('button', { name: 'Done' });
    await expect(done).toBeFocused();
    await expect(done).toHaveCSS('outline-style', 'solid');
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(meaning).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });

  test('2.5 the first-use Insights hint opens the sheet and stays dismissed on later poems', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 560 });
    await fresh(page);
    await page.goto('./journey');
    const enter = page.getByRole('link', { name: 'Enter the poem' });
    await enter.scrollIntoViewIfNeeded();
    await enter.tap();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const hint = page.getByRole('button', { name: 'See what the poem means and learn about who wrote it.' });
    await expect(hint).toBeInViewport({ ratio: 1 });
    await hint.tap();
    const sheet = page.getByRole('dialog', { name: 'Insights' });
    await expect(sheet.getByText(/kisses the walls/)).toBeVisible();
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: /^insights$/i })).toBeFocused();
    await page.goto('./p/qifa');
    await expect(page.getByRole('button', { name: /^insights$/i })).toBeVisible();
    await expect(hint).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('reader.insightsHintEngaged.v1'))).toBe('true');
  });

  test('2.5 an outside tap clears the Insights hint until the next reader visit', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 570 });
    await fresh(page, { 'reader.insightsHint.v1': 'true' });
    await page.goto('./p/amurru');
    const hint = page.getByRole('button', { name: 'See what the poem means and learn about who wrote it.' });
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.getByRole('heading', { name: 'أمرُّ على الديار' }).tap();
    await expect(hint).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^insights$/i })).toBeVisible();

    await page.goto('./p/qifa');
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: /^insights$/i }).tap();
    await expect(page.getByRole('dialog', { name: 'Insights' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('reader.insightsHintEngaged.v1'))).toBe('true');
  });

  test('2.5 scrolling dismisses the first-use hint and it stays hidden when the dock returns', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    const hint = page.getByRole('button', { name: 'See what the poem means and learn about who wrote it.' });
    await expect(hint).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(hint).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole('button', { name: /^insights$/i })).toBeVisible();
    await expect(hint).toHaveCount(0);
  });

  test('2.6 tap a word shows its translation and its meaning in this line, with the grammar folded', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.locator("[data-line='1'] [data-word='2']").click();
    const s = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(s.getByText(/the walls of Layla/)).toBeVisible();
    await expect(s.getByRole('button', { name: /Explore the Root/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.word--selected')).toHaveCount(1);
  });

  test('2.17 the end of the poem offers three different doors, and the guide’s settings change them', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    const end = page.getByRole('region', { name: 'Where the guide would take you next' });
    await expect(end.getByText('WHERE THE GUIDE WOULD TAKE YOU NEXT')).toBeVisible();
    const doors = end.locator('.door-card');
    await expect(doors).toHaveCount(3);
    await expect(doors.nth(0).locator('.door-card__title')).toHaveText('Stop, let us weep');
    await expect(doors.nth(0).locator('.door-card__connection')).toHaveText('Longing, in another poet’s voice');
    await expect(doors.nth(1).locator('.door-card__connection')).toHaveText('A new voice from the Abbasid era');
    await expect(doors.nth(2).locator('.door-card__connection')).toHaveText('A new voice from the Modern era');
    // Leaning modern (12.5) brings the modern poem to the first door.
    await page.evaluate(() => localStorage.setItem('mock.prefs', JSON.stringify({ classicalModern: 1 })));
    await page.reload();
    await expect(doors.first().locator('.door-card__title')).toHaveText('Rain Song');
    await expect(doors.first().locator('.door-card__connection')).toHaveText('Longing, in another poet’s voice');
    await doors.first().click();
    await expect(page).toHaveURL(/unshudat-al-matar/);
  });

  test('2.17 a shared image connects poems with different feelings', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/qadhan');
    const end = page.getByRole('region', { name: 'Where the guide would take you next' });
    const image = end.getByRole('link', { name: 'Dry-eyed, I see Tears, from grief to love Abu Firas' });
    await expect(image.locator('.door-card__text > span')).toHaveText([
      'Dry-eyed, I see',
      'Tears, from grief to love',
      'Abu Firas',
    ]);
    await image.focus();
    await image.press('Enter');
    await expect(page).toHaveURL(/\/p\/araka\?voice=Orus&source=auto$/);
  });

  test('the standard reader tabs are in view at the start of the Guide and return to Journey', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await fresh(page);
    await page.goto('./');
    await expect(page).toHaveURL(/\/journey$/);
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const tabLinks = () => tabs.getByRole('link').evaluateAll((links) =>
      links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')])
    );
    const standardLinks = await tabLinks();
    await page.getByRole('link', { name: 'Explore', exact: true }).click();
    await page.getByRole('link', { name: /Longing/ }).first().click();
    await page.locator('a[href$="/p/amurru"]').first().click();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
    const guide = page.getByRole('region', { name: 'Where the guide would take you next' });
    const scrollTop = () => page.evaluate(() => window.scrollY);
    const toBottom = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(tabs).toBeVisible(); // the tab bar is there when a poem opens

    await expect(guide.getByRole('link')).toHaveCount(3);
    await guide.evaluate((section) => {
      window.scrollBy(0, section.getBoundingClientRect().top - (window.innerHeight - 220));
    });
    await expect(tabs.getByRole('link', { name: 'Journey' })).toBeInViewport();
    await expect(guide.getByRole('link').last()).not.toBeInViewport();
    expect(await tabLinks()).toEqual(standardLinks);
    await expect(tabs.getByRole('link', { name: 'Explore' })).toHaveAttribute('aria-current', 'location');
    await expect(tabs.locator('[aria-current]')).toHaveCount(1);

    for (let step = 0; step < 2; step++) {
      const doors = guide.getByRole('link');
      await expect(doors).toHaveCount(3);
      await toBottom();
      await expect(tabs.getByRole('link', { name: 'Journey' })).toBeInViewport();
      const next = doors.nth(step);
      const href = await next.getAttribute('href');
      await next.click();
      // The door opens its poem; the address then gains the voice and source (3.12).
      await expect(page).toHaveURL(`${new URL(href!, page.url()).href}?voice=Orus&source=auto`);
      await expect.poll(scrollTop).toBe(0);
      await expect(tabs).toBeVisible();
    }

    await expect(guide.getByRole('link')).toHaveCount(3);
    await toBottom();
    await tabs.getByRole('link', { name: 'Journey' }).click();
    await expect(page).toHaveURL(/\/journey$/);
    await expect.poll(scrollTop).toBe(0);
    await expect(page.getByRole('link', { name: 'Enter the poem' })).toBeVisible();
  });

  test('2.2–2.3 the folded mark glides up to open the unfolding dock and bottom tabs', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./p/amurru');
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Where the guide would take you next' }).getByRole('link')).toHaveCount(3);
    await page.evaluate(() => window.scrollTo(0, 130));
    const mark = page.getByRole('button', { name: 'Actions', exact: true });
    const close = page.getByRole('button', { name: 'Close actions' });
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const journey = tabs.getByRole('link', { name: 'Journey' });
    await expect(mark).toBeInViewport({ ratio: 1 });
    await expect(tabs).toHaveCount(0);
    const anchor = (await mark.boundingBox())!;
    expect(anchor.y + anchor.height).toBe(550 - 46);

    await mark.tap();
    await expect(page.getByRole('group', { name: 'Poem actions' }).getByRole('button', { name: 'Insights' })).toBeVisible();
    await expect(journey).toBeInViewport();
    await expect.poll(async () => (await close.boundingBox())?.y).toBe(anchor.y - 50);
    expect((await close.boundingBox())?.x).toBe(anchor.x);
    const nav = (await tabs.boundingBox())!;
    expect(anchor.y - 50 + anchor.height).toBeLessThan(nav.y);
    await close.tap();
    // The bar the mark brought up stays, with the mark riding above it, until the next scroll down.
    await expect(tabs).toHaveCount(1);
    await expect.poll(async () => (await mark.boundingBox())?.y).toBe(anchor.y - 50);

    await mark.tap();
    await journey.tap();
    await expect(page).toHaveURL(/\/journey$/);
  });

  test('2.3 the mark hint returns on the next fold until Actions opens', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./p/amurru');
    const dock = page.getByRole('navigation', { name: 'Poem actions' });
    const mark = page.getByRole('button', { name: 'Actions', exact: true });
    const hint = page.getByRole('button', { name: 'Save, share, and more' });
    await expect(dock).toBeVisible();
    await expect(hint).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.touchscreen.tap(10, 200);
    await expect(hint).toHaveCount(0);
    await expect(mark).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(dock).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(hint).toBeInViewport({ ratio: 1 });
    await hint.tap();
    await expect(page.getByRole('group', { name: 'Poem actions' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('reader.markHintEngaged.v1'))).toBe('true');

    await page.goto('./p/qifa');
    await expect(dock).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(mark).toBeVisible();
    await expect(hint).toHaveCount(0);
  });

  test('2.2 scrolling up restores the action bar and brings the bottom tabs back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 550 });
    await fresh(page);
    await page.goto('./p/amurru');
    const actions = page.getByRole('navigation', { name: 'Poem actions' });
    const mark = page.getByRole('button', { name: 'Actions', exact: true });
    const tabs = page.getByRole('navigation', { name: 'Main' });
    await expect(actions).toBeVisible();
    const guide = page.getByRole('region', { name: 'Where the guide would take you next' });
    await expect(guide.getByRole('link')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 130));
    await expect(mark).toBeVisible();
    await expect(tabs).toHaveCount(0);
    await expect(actions).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 100));
    await expect(actions.getByRole('button', { name: /Insights/i })).toBeVisible();
    await expect(tabs).toHaveCount(1);
    await expect(mark).toHaveCount(0);

    const toEnd = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await toEnd();
    await expect(tabs.getByRole('link', { name: 'Explore' })).toBeInViewport();
    await expect(actions).toHaveCount(0);
    await page.evaluate(() => window.scrollBy(0, -24));
    await expect(actions.getByRole('button', { name: /Listen/i })).toBeInViewport();
    await expect(actions.getByRole('button', { name: /Insights/i })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Keep', exact: true })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
    await expect(tabs).toHaveCount(1);
    await expect(mark).toHaveCount(0);
    await toEnd();
    await expect(tabs.getByRole('link', { name: 'Journey' })).toBeInViewport();
    await expect(actions).toHaveCount(0);
  });

  test('2.2 a poem lights the tab that opened it; a tab tap leaves the reader and never lands back mid-poem', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await fresh(page);
    await page.goto('./journey');
    await page.getByRole('link', { name: 'Enter the poem' }).tap();
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const journey = tabs.getByRole('link', { name: 'Journey', exact: true });
    const explore = tabs.getByRole('link', { name: 'Explore', exact: true });
    const revealTabs = async () => {
      await expect(page.getByTestId('reader')).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(journey).toBeInViewport();
    };
    await revealTabs();
    await expect(journey).toHaveAttribute('aria-current', 'location');
    await explore.tap();
    await expect(page).toHaveURL(/\/explore$/);
    await journey.tap();
    await expect(page).toHaveURL(/\/journey$/); // the Journey tab's top screen, not the poem it remembered
    await page.getByRole('link', { name: 'Enter the poem' }).tap();
    await revealTabs();
    await expect(journey).toHaveAttribute('aria-current', 'location');
    await journey.tap();
    await expect(page).toHaveURL(/\/journey$/);
  });

  test('2.2 a remembered copy of the current poem still lets the reader switch tabs', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await fresh(page);
    await page.goto('./p/amurru');
    await expect(page.getByTestId('reader')).toBeVisible();
    await page.evaluate(() => {
      sessionStorage.setItem('nav.tab.journey', JSON.stringify({ loc: '/p/amurru?from=tonight', y: 300 }));
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const tabs = page.getByRole('navigation', { name: 'Main' });
    await expect(tabs.getByRole('link', { name: 'Explore', exact: true })).toHaveAttribute('aria-current', 'location');
    await tabs.getByRole('link', { name: 'Journey', exact: true }).tap();
    await expect(page).toHaveURL(/\/journey$/);
  });

  test('2.1 the back caret stays tappable after scrolling and returns to the previous poem', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await fresh(page);
    await page.goto('./p/amurru');
    const guide = page.getByRole('region', { name: 'Where the guide would take you next' });
    await guide.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/p\/qifa\?voice=Orus&source=auto$/);
    await expect(guide.getByRole('link')).toHaveCount(3);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await expect(back).toBeInViewport({ ratio: 1 });
    await back.tap();
    await expect(page).toHaveURL(/\/p\/amurru\?voice=Orus&source=auto$/);
  });

  test('2.2 scrolling down folds the dock; a small scroll up brings it back, jitter does not', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    const dock = page.getByRole('navigation', { name: 'Poem actions' });
    await expect(dock).toBeVisible();
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    expect(max).toBeGreaterThan(150);
    const to = (y: number) => page.evaluate((v) => window.scrollTo(0, v), y);
    await to(max);
    await expect(dock).toHaveCount(0);
    await to(max - 5); // a few pixels of jitter
    await page.waitForTimeout(150);
    await expect(dock).toHaveCount(0);
    await to(max - 30); // a deliberate step up
    await expect(dock).toBeVisible();
    await to(max);
    await expect(dock).toHaveCount(0);
    await to(40); // near the top
    await expect(dock).toBeVisible();
  });

  test('2.6 the word sheet leads with its English translation', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.locator("[data-line='1'] [data-word='2']").click();
    const s = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(s.getByRole('heading', { name: 'the wall' })).toBeVisible();
    await expect(s.getByText('THE WORD')).toHaveCount(0);
    await expect(s.getByRole('button', { name: 'Hear this word' })).toBeVisible();
  });

  test('2.6 Explore the Root unfolds the family and keeps other senses visible', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/amurru');
    await page.locator("[data-line='1'] [data-word='2']").click();
    const s = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(s.getByText('THE ROOT')).toHaveCount(0);
    await expect(s.getByText('OTHER SENSES')).toBeVisible();
    const fold = s.getByRole('button', { name: /Explore the Root/ });
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(s.getByText('THE ROOT · BEING SOLID')).toBeVisible();
    await expect(s.locator('.gloss__tile')).toHaveCount(3);
    await expect(s.locator('.gloss__tile[data-here]')).toHaveCount(1);
    await expect(s.getByText(/^Here with al-/)).toBeVisible();
    await expect(s.getByText('OTHER SENSES')).toBeVisible();
    await expect(page.getByText('Written by the guide')).toHaveCount(0);
    await fold.click();
    await expect(s.getByText('OTHER SENSES')).toBeVisible();
  });

  test('2.6 the sheet fits a 390px screen with the longest word, folded and unfolded, and Hear this word is a real button', async ({ page }) => {
    await fresh(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('./p/amurru');
    await page.locator("[data-line='2'] [data-word='0']").click();
    const s = page.getByRole('dialog', { name: 'Word meaning' });
    await expect(s.getByRole('heading', { name: 'to the night caller' })).toBeVisible();
    await expect(s.getByText('lil-mustanbiḥi')).toBeVisible();
    const box = await s.getByRole('button', { name: 'Hear this word' }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
    const fits = () => s.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const wide = [...el.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > r.right + 1);
      return { scroll: el.scrollWidth <= el.clientWidth, wide: wide.length };
    });
    expect(await fits()).toEqual({ scroll: true, wide: 0 });
    await s.getByRole('button', { name: /Explore the Root/ }).click();
    await expect(s.getByText('OTHER SENSES')).toBeVisible();
    expect(await fits()).toEqual({ scroll: true, wide: 0 });
  });

  test('2.6 Hear this word only plays a take matching the selected word', async ({ page }) => {
    await fresh(page, { 'mock.wordTranscript': JSON.stringify('الجدار ثم البيت') });
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        document.documentElement.dataset.heardWord = 'true';
        return start.apply(this, args);
      };
    });
    await page.goto('./p/amurru');
    await page.locator("[data-line='1'] [data-word='2']").click();
    const gloss = page.getByRole('dialog', { name: 'Word meaning' });
    const hear = gloss.getByRole('button', { name: 'Hear this word' });
    await hear.tap();
    await expect(gloss.getByText('Couldn’t play that word.')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-heard-word');
    await page.evaluate(() => localStorage.removeItem('mock.wordTranscript'));
    await hear.tap();
    await expect(page.locator('html')).toHaveAttribute('data-heard-word', 'true');
    await expect(hear).toBeVisible();
  });


  test('2.11 a broken link says so and offers Explore', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/no-such-poem');
    await expect(page.getByRole('alert')).toContainText('This link leads nowhere');
    await page.getByRole('button', { name: 'Go to Explore' }).click();
    await expect(page.getByText('POET OF THE WEEK')).toBeVisible();
  });
});
