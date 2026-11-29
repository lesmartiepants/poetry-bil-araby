import { expect, test } from '@playwright/test';
import { fresh } from './helpers';

test.describe('Areas 9–12 · First run, journeys, collections, search, You', () => {
  test('9.1–9.4 a new reader goes from Welcome to how they read, then Tonight greets them, then the poem', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.setItem('splashed', '1'); });
    await page.goto('./');
    await expect(page).toHaveURL(/welcome/);
    await page.getByRole('textbox', { name: 'Your name' }).fill('Siraj');
    await page.getByRole('button', { name: 'Continue' }).click();
    // 9.2: the guide uses the name, and each way of reading shows a sample
    await expect(page.getByText('SIRAJ, HOW WOULD YOU LIKE TO READ?')).toBeVisible();
    await page.getByRole('radio', { name: /With sounds/ }).click();
    await expect(page.getByRole('radio', { name: /With sounds/ })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'BEGIN WITH TONIGHT’S POEM' }).click();
    // 9.3: Tonight greets the new reader, then opens their first poem
    await expect(page.getByText('WELCOME, SIRAJ · YOUR FIRST POEM')).toBeVisible();
    await page.getByRole('link', { name: 'Enter the poem' }).click();
    await expect(page.getByRole('heading', { name: 'أمرُّ على الديار' })).toBeVisible();
    // Afterwards Tonight is the ordinary daily pick again
    await page.goto('./journey');
    await expect(page.getByText(/HEAVEN 3 OF YOUR FIRST SEVEN/)).toBeVisible();
  });

  test('9.8 reading the last step completes the journey and offers the next one', async ({ page }) => {
    await fresh(page, { 'mock.progress': JSON.stringify([{ slug: 'your-first-seven', position: 6, saved: true }]) });
    await page.goto('./journey/your-first-seven');
    await expect(page.getByText('JOURNEY · 6 OF 7 READ')).toBeVisible();
    await page.getByRole('link', { name: /HEAVEN 7/ }).last().click();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await page.getByRole('link', { name: 'Heaven 7 complete' }).click();
    await expect(page.getByRole('heading', { name: 'All seven, complete.' })).toBeVisible();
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
    await page.getByRole('link', { name: 'Heaven 3 complete' }).click();
    await expect(page.getByText(/Heaven three, grief\./)).toBeVisible();
    await expect(page.getByText('THE NEXT HEAVEN')).toBeVisible();
    await page.goto('./journey/your-first-seven');
    await expect(page.getByText('JOURNEY · 3 OF 7 READ')).toBeVisible();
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

  test('9.7 the end-of-step button is a centred pill, not a bare link', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey/your-first-seven');
    await page.getByRole('link', { name: /HEAVEN 3/ }).last().click();
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    const button = page.getByRole('link', { name: 'Heaven 3 complete' });
    await expect(button).toBeVisible();
    await expect(button).toHaveCSS('height', '52px');
    await expect(button).toHaveCSS('justify-content', 'center');
    await expect(button).toHaveCSS('align-items', 'center');
    await expect(button).toHaveCSS('text-decoration-line', 'none');
    // The label sits in the middle of the pill, not in its top-left corner.
    const box = (await button.boundingBox())!;
    const label = await button.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
    });
    expect(Math.abs(label.cx - (box.x + box.width / 2))).toBeLessThan(4);
    expect(Math.abs(label.cy - (box.y + box.height / 2))).toBeLessThan(6);
  });

  test('2.18 Tonight’s poem ends like any poem, in three doors with reasons', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/qadhan?from=tonight');
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    // No detour through a separate screen: the doors are right under the last verse.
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
    await expect(page.getByRole('radio', { name: /Enceladus/ })).toBeChecked();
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
