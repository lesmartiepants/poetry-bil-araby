import { expect, test, type Page } from '@playwright/test';

async function threshold(page: Page) {
  await page.addInitScript(() => sessionStorage.setItem('splashed', '1'));
  await page.goto('./');
  await page.getByRole('button', { name: /Come in/i }).click();
  for (let index = 0; index < 4; index += 1) {
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
  }
  await page.getByRole('button', { name: /Skip the tour/i }).click();
  await expect(page.getByRole('heading', { name: 'Welcome.' })).toBeVisible();
}

test.describe('First run · threshold, landing and replay', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

  test('9.3 · O.8 edits return directly to the threshold, then O.9 opens the editorial first poem', async ({ page }, testInfo) => {
    await threshold(page);
    await page.getByRole('button', { name: /Name.*Not set/i }).click();
    await page.getByRole('textbox').fill('Layla');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome, Layla.' })).toBeVisible();
    await expect(page.getByText('أهلاً يا ليلى')).toBeVisible();
    await expect(page.getByRole('button', { name: /Reading.*With English/i })).toBeVisible();
    for (const [tile, step] of [['Reading', 2], ['Reciter', 3], ['Page', 4]] as const) {
      await page.getByRole('button', { name: new RegExp(tile, 'i') }).click();
      await expect(page.locator('[data-welcome-step]')).toHaveAttribute('data-welcome-step', String(step));
      await page.getByRole('button', { name: 'Skip', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Welcome, Layla.' })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath('O.8-threshold.png') });

    await page.getByRole('button', { name: 'Read the first poem' }).click();
    await expect(page.getByRole('heading', { name: 'Good evening, Layla.' })).toBeVisible();
    await expect(page.getByText('What makes life worth living?')).toBeVisible();
    await expect(page.getByText('Palestine: What Deserves Life')).toBeVisible();
    await expect(page.getByText(/the scent of bread at dawn/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('O.9-first-poem.png') });

    await page.getByRole('link', { name: 'Enter' }).click();
    await expect(page).toHaveURL(/\/p\/palestine-what-deserves-life\?journey=twelve-poems-centuries-of-arabic-verse&step=1/);
    await page.getByTestId('read-sentinel').scrollIntoViewIfNeeded();
    await expect(page.getByRole('link', { name: /Question 2 of 2/i })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Good evening, Layla.' })).toBeVisible();
    await page.getByRole('link', { name: /Other paths/i }).click();
    await expect(page).toHaveURL(/\/journey\?tab=pathways$/);
    await page.goBack();
    await page.getByRole('link', { name: /Look around/i }).click();
    await expect(page).toHaveURL(/\/explore$/);
  });

  test('O.11 cancels and replays without clearing settings or journey progress', async ({ page }, testInfo) => {
    await page.addInitScript(() => sessionStorage.setItem('splashed', '1'));
    await page.goto('./you');
    const progress = [{ slug: 'your-first-seven', position: 3, saved: true }];
    await page.evaluate((progress) => {
      localStorage.setItem('welcomed', 'true');
      localStorage.setItem('mock.prefs', JSON.stringify({ displayName: 'Layla' }));
      localStorage.setItem('mock.progress', JSON.stringify(progress));
    }, progress);
    await page.reload();
    const guide = page.locator('.you-label').filter({ hasText: /^YOUR GUIDE$/ }).locator('+ .card');
    await expect(guide.locator('.group-row').first()).toContainText('Restart Onboarding');
    await expect(guide.getByText('First time setup and app tour', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Restart Onboarding/i }).click();
    const confirmation = page.getByRole('dialog', { name: 'App tour and core settings' });
    await page.screenshot({ path: testInfo.outputPath('O.11b-replay.png') });
    await confirmation.getByRole('button', { name: 'Not now' }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(page).toHaveURL(/\/you$/);
    await expect(page.getByRole('button', { name: /Restart Onboarding/i })).toBeFocused();

    await page.getByRole('button', { name: /Restart Onboarding/i }).click();
    await confirmation.getByRole('button', { name: 'Start setup and tour', exact: true }).click();
    await page.getByRole('button', { name: /Come in/i }).click();
    await expect(page.getByRole('textbox')).toHaveValue('Layla');
    await page.goBack();
    await expect(page).toHaveURL(/\/you$/);
    await expect(page.getByRole('button', { name: /Restart Onboarding/i })).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.progress') ?? '[]'))).toEqual(progress);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.prefs') ?? '{}').displayName)).toBe('Layla');

    await page.getByRole('button', { name: /Restart Onboarding/i }).click();
    await confirmation.getByRole('button', { name: 'Start setup and tour', exact: true }).click();
    await page.getByRole('button', { name: /Come in/i }).click();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('radio', { name: /^Arabic/i }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('button', { name: /Skip the tour/i }).click();
    await page.getByRole('button', { name: 'Read the first poem' }).click();
    await expect(page.getByRole('heading', { name: 'Good evening, Layla.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Enter' })).toBeVisible();
    await expect(page.locator('.welcome-landing__translation')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.prefs') ?? '{}'))).toMatchObject({
      displayName: 'Layla', under: 'nothing', voice: 'Orus', page: 'night', vowelMarks: true,
    });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.progress') ?? '[]'))).toEqual(progress);
  });
});
