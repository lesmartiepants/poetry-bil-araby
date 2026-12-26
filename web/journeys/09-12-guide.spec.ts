import { expect, test } from '@playwright/test';
import { fresh } from './helpers';

test.describe('Areas 9–12 · First run, journeys, collections, search, You', () => {
  test('first run saves setup choices and hands off to the editorial journey reader', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./');
    await expect(page).toHaveURL(/welcome$/);
    await page.getByRole('button', { name: /Come in/i }).click();
    await page.getByRole('textbox').fill('Layla');
    await expect(page.getByText('مساء الخير يا ليلى')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio', { name: /sounds/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.reload();
    await expect(page.locator('[data-welcome-step="3"]')).toBeVisible();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('button', { name: 'Skip the tour' }).click();
    await page.getByRole('button', { name: 'Read the first poem' }).click();
    await expect(page).toHaveURL(/welcome\/first-poem$/);
    await expect(page.getByText(/Good evening, Layla/)).toBeVisible();
    await page.getByRole('link', { name: 'Enter', exact: true }).click();
    await expect(page).toHaveURL(/journey=twelve-poems-centuries-of-arabic-verse&step=1/);
    // Sounds chosen in setup: each line reads Arabic, how it sounds, then what it means.
    const firstLine = page.locator('.verse').first();
    await expect(firstLine.locator('.verse__en--sounds')).toHaveText(/[a-z]/);
    await expect(firstLine.locator('.verse__en:not(.verse__en--sounds)')).toHaveText(/[a-z]/);
    await page.goBack();
    await expect(page).toHaveURL(/welcome\/first-poem$/);
    await page.goto('./');
    await expect(page).toHaveURL(/journey$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mock.prefs') ?? '{}'))).toMatchObject({
      displayName: 'Layla',
      under: 'sounds',
    });
  });

  test('9.8 reading the last step completes the journey and offers the next one', async ({ page }) => {
    await fresh(page, { 'mock.progress': JSON.stringify([{ slug: 'your-first-seven', position: 6, saved: true }]) });
    await page.goto('./journey/your-first-seven');
    await expect(page.getByText('JOURNEY · 6 OF 7 READ')).toBeVisible();
    await page.getByRole('link', { name: /HEAVEN 7/ }).last().click();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await expect(page.getByRole('heading', { name: 'All seven, complete.' })).toBeVisible();
    await expect(page).toHaveURL(/\/p\/[^?]+\?journey=your-first-seven&step=7&voice=Orus&source=auto$/);
    await expect(page.getByText('YOUR NEXT JOURNEY')).toBeVisible();
    await page.getByRole('link', { name: /Home/ }).click();
    await expect(page).toHaveURL(/journey\/home/);
  });

  test('9.6–9.7 reading a journey step to its end completes it and shows the next', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey/your-first-seven');
    await expect(page.getByText('JOURNEY · 2 OF 7 READ')).toBeVisible();
    await page.getByRole('link', { name: /HEAVEN 3/ }).last().click();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    const index = page.getByRole('region', { name: 'Poem insights' });
    await expect(index.getByRole('button', { name: /Meaning of the poem/ })).toHaveCount(1);
    const footer = page.getByRole('region', { name: 'Your first seven progress' });
    await expect(footer.getByRole('img', { name: /of 7 read/ })).toHaveCount(0);
    await expect(footer.getByRole('heading', { name: 'NEXT IN THIS JOURNEY' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'See all seven' })).toHaveAttribute('href', /\/journey\/your-first-seven$/);
    await expect(footer.getByRole('link', { name: 'Enough for Tonight' })).toHaveCount(0);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('mock.progress') ?? '[]')
      .some((p: { slug: string; position: number }) => p.slug === 'your-first-seven' && p.position === 3));
    await footer.getByRole('link', { name: /HEAVEN 4 OF 7/ }).click();
    await expect(page).toHaveURL(/\/p\/[^?]+\?journey=your-first-seven&step=4&voice=Orus&source=auto$/);
    await expect(page.getByTestId('reader').getByRole('heading', { level: 1 })).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('9.5 Pathways shows the doors of the last poem finished, and none before the first', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey');
    await expect(page.getByText(/A poem about loving a place/)).toBeVisible(); // Tonight settled: an earlier click hits a detached tab
    await page.getByRole('radio', { name: 'PATHWAYS' }).click();
    await expect(page.getByRole('link', { name: /Your first seven/ })).toBeVisible();
    // The editorial subtitle sits under the journey title (it replaced the derived first-to-last-poet span).
    await expect(page.locator('.journey-row', { hasText: 'Home' })).toContainText('The desert camp to Palestine');
    await expect(page.getByText(/FROM YOUR LAST POEM/)).toHaveCount(0);
    await page.goto('./p/qadhan');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await expect(page.locator('.door-card')).toHaveCount(3);
    await page.goto('./journey');
    await expect(page.getByText(/A poem about loving a place/)).toBeVisible(); // Tonight settled: an earlier click hits a detached tab
    await page.getByRole('radio', { name: 'PATHWAYS' }).click();
    const last = page.getByRole('region', { name: 'From your last poem' });
    await expect(last.getByText('FROM YOUR LAST POEM · A MOTE IN YOUR EYE')).toBeVisible();
    await expect(last.locator('.door-card')).toHaveCount(3);
    await expect(last.getByRole('link', { name: /Dry-eyed, I see Tears, from grief to love/ })).toBeVisible();
  });

  test('9.5 and 2.18 the doors on Pathways and at the end of Tonight’s poem follow the guide’s settings', async ({ page }) => {
    await fresh(page, { 'mock.lastRead': JSON.stringify('1002') });
    await page.goto('./journey');
    await expect(page.getByText(/A poem about loving a place/)).toBeVisible();
    await page.getByRole('radio', { name: 'PATHWAYS' }).click();
    const doors = page.getByRole('region', { name: 'From your last poem' }).locator('.door-card');
    await expect(doors).toHaveCount(3);
    const before = await doors.allTextContents();
    await page.evaluate(() => localStorage.setItem('mock.prefs', JSON.stringify({ classicalModern: 1 })));
    await page.reload();
    await page.getByRole('radio', { name: 'PATHWAYS' }).click();
    await expect(doors).toHaveCount(3);
    await expect.poll(async () => (await doors.allTextContents()).join('|')).not.toBe(before.join('|'));
    // The end of Tonight's poem asks the same guide, with the same settings.
    const finished = async () => {
      await page.goto('./p/qadhan?from=tonight');
      await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
      const end = page.getByRole('region', { name: 'Where the guide would take you next' }).locator('.door-card');
      await expect(end).toHaveCount(3);
      return (await end.allTextContents()).join('|');
    };
    const modern = await finished();
    await page.evaluate(() => localStorage.setItem('mock.prefs', JSON.stringify({ classicalModern: 0 })));
    expect(await finished()).not.toBe(modern);
  });

  test('9.7 an existing step completion link still opens the next step', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey/your-first-seven/done/3');
    const footer = page.getByRole('region', { name: 'Your first seven progress' });
    await expect(footer.getByRole('heading', { name: 'NEXT IN THIS JOURNEY' })).toBeVisible();
    await footer.getByRole('link', { name: /HEAVEN 4 OF 7/ }).click();
    await expect(page).toHaveURL(/\/p\/[^?]+\?journey=your-first-seven&step=4&voice=Orus&source=auto$/);
  });

  test('2.18 Tonight’s poem ends like any poem, in three doors with reasons', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/qadhan?from=tonight');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await expect(page.getByRole('region', { name: 'Poem insights' }).getByRole('button', { name: /About the poet/ })).toHaveCount(1);
    // The next-read doors follow the Insights actions on the same screen.
    await expect(page.getByRole('link', { name: 'Tonight’s poem, finished' })).toHaveCount(0);
    const doors = page.getByRole('region', { name: 'Where the guide would take you next' }).locator('.door-card');
    await expect(doors).toHaveCount(3);
    const image = doors.filter({ hasText: 'Tears, from grief to love' });
    await expect(image.locator('.door-card__text > span')).toHaveText([
      'Dry-eyed, I see',
      'Tears, from grief to love',
      'Abu Firas',
    ]);
    // Nothing extra under the doors: the tab bar is the way out.
    await expect(page.getByRole('link', { name: /enough for tonight/i })).toHaveCount(0);
  });

  test('10.2 a collection can be saved and continued', async ({ page }) => {
    await fresh(page);
    await page.goto('./collection/women-who-wrote-the-canon');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    await page.getByRole('link', { name: /POEM 01/ }).click();
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
  });

  test('11.2 a half-remembered line finds its poem; 11.3 nothing found shows the closest', async ({ page }) => {
    await fresh(page);
    await page.goto('./search');
    await page.getByRole('textbox', { name: /Search/ }).fill('الديار');
    await expect(page.locator('.search-section', { hasText: 'LINES' })).toBeVisible();
    await page.getByRole('textbox', { name: /Search/ }).fill('zzzz');
    await expect(page.getByText('CLOSEST MATCHES:')).toBeVisible();
  });

  test('12.5 the guide’s difficulty uses the same bands as Explore', async ({ page }) => {
    await fresh(page);
    await page.goto('./you/guide');
    await page.getByRole('radio', { name: 'GENTLE' }).click();
    await page.goto('./you');
    await expect(page.getByText(/gentle/)).toBeVisible();
  });

  test('12.6 each reciter has a sample, and picking one sets the voice', async ({ page }) => {
    // Headless Chromium has no AAC decoder, so the clip itself is stubbed; what matters is which file is asked for, and when.
    await page.addInitScript(() => {
      const played: string[] = [];
      (window as unknown as { __played: string[] }).__played = played;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { played.push(this.src); return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = function () {};
    });
    const clips: string[] = [];
    page.on('request', (r) => { if (r.url().endsWith('.m4a')) clips.push(r.url()); });
    await fresh(page);
    await page.goto('./you/reciter');
    await expect(page.getByRole('radio', { name: /Orus/ })).toBeChecked();
    expect(clips).toEqual([]); // nothing is fetched until you tap
    const play = page.getByRole('button', { name: 'Play a sample of Sulafat' });
    await play.click();
    await expect(page.getByRole('button', { name: 'Stop the Sulafat sample' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __played: string[] }).__played)).toEqual([expect.stringMatching(/\/voices\/Sulafat\.m4a$/)]);
    // Starting another clip stops this one.
    await page.getByRole('button', { name: 'Play a sample of Orus' }).click();
    await expect(page.getByRole('button', { name: 'Stop the Orus sample' })).toBeVisible();
    await expect(play).toBeVisible();
    await page.getByRole('button', { name: 'Stop the Orus sample' }).click();
    await expect(page.getByRole('button', { name: 'Play a sample of Orus' })).toBeVisible();
    await page.getByRole('radio', { name: /Sulafat/ }).click();
    await expect(page.getByRole('radio', { name: /Sulafat/ })).toBeChecked();
    await page.goto('./you');
    await expect(page.getByText('Sulafat', { exact: true })).toBeVisible();
  });

  test('12.7 the translation choice is previewed on a real line', async ({ page }) => {
    await fresh(page);
    await page.goto('./you/translation');
    const preview = page.getByLabel('Preview');
    await expect(preview).toContainText('I pass by the dwellings');
    await page.getByRole('radio', { name: 'SOUNDS' }).click();
    await expect(preview).toContainText('amurru');
    await page.getByRole('radio', { name: 'NOTHING' }).click();
    await expect(preview).not.toContainText('I pass by the dwellings');
    await expect(preview).not.toContainText('amurru');
    // Faithful / Poetic and the Sounds style are Later: not offered.
    await expect(page.getByText(/FAITHFUL|POETIC|SCHOLARLY/)).toHaveCount(0);
  });

  test('12.8 account only offers supported actions', async ({ page }) => {
    await fresh(page, { 'mock.account': JSON.stringify({ signedIn: true, provider: 'apple' }) });
    await page.goto('./you');
    await expect(page.getByText('Signed in with Apple')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });
});
