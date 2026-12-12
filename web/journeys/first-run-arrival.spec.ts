import { expect, test } from '@playwright/test';

test('9.1 arrival settles after the sequence and tap fast-forwards without navigation', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveURL(/\/welcome$/);
  const arrival = page.locator('.welcome-arrival');
  const comeIn = page.getByRole('button', { name: /Come in/i });
  await expect(comeIn).toBeDisabled();
  await arrival.getByRole('heading').click();
  await expect(comeIn).toBeEnabled();
  await expect(page).toHaveURL(/\/welcome$/);
  await comeIn.click();
  await expect(page.locator('[data-welcome-step="1"]')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(comeIn).toBeEnabled({ timeout: 1800 });
  const outlines = arrival.locator('.first-run-mark__line');
  await expect.poll(() => outlines.evaluateAll(paths => [...new Set(paths.map(path => getComputedStyle(path).strokeDasharray))])).toEqual(['none']);
  const arabicLabel = comeIn.locator('[lang="ar"]');
  await expect(arabicLabel).toHaveCSS('letter-spacing', 'normal');
});

test('returning-reader sign-in dismisses safely and success goes to Tonight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  const signIn = page.getByRole('button', { name: /Been here before/i });
  await signIn.click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await expect(dialog.getByText('Welcome back')).toBeVisible();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(signIn).toBeFocused();
  await signIn.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await signIn.click();
  await dialog.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL(/\/journey$/);
  await page.goto('./');
  await expect(page).toHaveURL(/\/journey$/);
});
