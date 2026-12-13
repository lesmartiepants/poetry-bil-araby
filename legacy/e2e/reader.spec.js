import { expect, test } from '@playwright/test';

test('the legacy landing page renders a poem from the bundled seed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hasSeenOnboarding', 'true'));
  await page.route('**/api/**', (route) => route.abort());

  await page.goto('./');
  const firstVerse = page.getByTestId('verse-unit-0').first();
  await expect(firstVerse).toBeVisible();
  await expect(firstVerse).toContainText(/\p{Script=Arabic}/u);
});
