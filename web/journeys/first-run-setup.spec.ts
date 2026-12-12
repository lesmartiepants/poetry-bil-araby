import { expect, test, type Page } from '@playwright/test';

const continueButton = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true });

async function openSetup(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => sessionStorage.setItem('splashed', '1'));
  await page.goto('./');
  await page.getByRole('button', { name: /Come in/i }).click();
}

test('O.1, O.2 and O.4 keep setup choices and preview them before saving', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date(2026, 11, 12, 10));
  await openSetup(page);
  const name = page.getByRole('textbox', { name: 'Your first name' });
  const greeting = page.locator('.welcome-setup__greeting');
  await expect(greeting.getByText('Good evening.')).toBeVisible();
  await name.fill('Talyn');
  await expect(greeting.getByText('تالين')).toBeVisible();
  await name.fill('نُور');
  await expect(greeting.locator('[lang="ar"] bdi')).toHaveText('نُور');
  await name.fill('Layla');
  await expect(greeting.getByText('ليلى')).toBeVisible();
  await expect(greeting.locator('p')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('O.1b-greeting.png') });
  await name.press('Enter');

  const lens = page.getByRole('radiogroup', { name: 'Reading lens' });
  const verse = page.locator('.welcome-setup__verse');
  const arabicPositions = () => verse.locator('p').evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().top));
  const positions = await arabicPositions();
  await lens.getByRole('radio', { name: /English/ }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(lens.getByRole('radio', { name: /^Arabic/i })).toBeChecked();
  await expect(verse.locator('.welcome-setup__layer > [aria-hidden="false"]')).toHaveCount(0);
  await lens.getByRole('radio', { name: /English/ }).tap();
  await expect(verse.locator('.welcome-setup__layer > [aria-hidden="false"]')).toHaveCount(2);
  await lens.getByRole('radio', { name: /Sounds/ }).tap();
  await expect(verse.locator('.welcome-setup__layer > [aria-hidden="false"]')).toHaveCount(4);
  await page.getByRole('switch', { name: 'Vowel marks' }).click();
  await expect(page.getByRole('switch', { name: 'Vowel marks' })).not.toBeChecked();
  await expect(verse.locator('p [data-visible="true"]').first()).toHaveText('وما حب الديار شغفن قلبي');
  expect(await arabicPositions()).toEqual(positions);
  await page.screenshot({ path: testInfo.outputPath('O.2d-sounds.png') });

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(name).toHaveValue('Layla');
  await continueButton(page).click();
  await expect(lens.getByRole('radio', { name: /Sounds/ })).toBeChecked();
  await continueButton(page).click();
  await continueButton(page).click();

  const theme = page.locator('[data-welcome-step="4"]');
  for (const [label, palette] of [['Parchment', 'parchment'], ['Indigo', 'indigo'], ['Night', 'night']] as const) {
    await page.getByRole('radio', { name: label, exact: true }).click();
    await expect(theme).toHaveAttribute('data-page', palette);
    await page.screenshot({ path: testInfo.outputPath(`O.4-${palette}.png`) });
  }
  await page.getByRole('switch', { name: 'Match my device' }).click();
  await expect(theme).toHaveAttribute('data-page', 'parchment');
  await page.clock.setFixedTime(new Date(2026, 11, 12, 18));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(theme).toHaveAttribute('data-page', 'night');
  await page.getByRole('radio', { name: 'Indigo', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Match my device' })).not.toBeChecked();
  await continueButton(page).click();
  await expect(page.locator('[data-welcome-step="5"]')).toHaveAttribute('data-page', 'indigo');

  await page.getByRole('button', { name: 'Skip the tour' }).click();
  await page.getByRole('button', { name: 'Read the first poem' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mock.prefs') ?? '{}'))).toMatchObject({
    displayName: 'Layla', under: 'sounds', vowelMarks: false, page: 'indigo', autoPage: false,
  });
});

test('O.3 previews the real voice clips, stops them, and recovers from a failed request', async ({ page }, testInfo) => {
  await openSetup(page);
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();

  const ring = page.locator('.welcome-setup__ring');
  const widad = page.getByRole('radio', { name: /Widad/i });
  const azzam = page.getByRole('radio', { name: /Azzam/i });
  await expect(azzam).toBeChecked();
  await expect(ring).toHaveAttribute('data-playing', 'false');
  const downloaded = page.waitForResponse((response) => response.url().endsWith('/voices/onboarding/Orus.m4a'));
  await ring.click();
  expect((await downloaded).ok()).toBeTruthy();
  await expect(page.locator('[data-word="current"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('O.3b-azzam.png') });

  await widad.tap();
  await expect(widad).toBeChecked();
  await expect(ring).toHaveAttribute('data-playing', 'true');
  await expect(page.locator('[data-word="current"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('O.3c-widad.png') });
  await page.getByRole('button', { name: 'Stop sample' }).click();
  await expect(page.locator('[data-word="current"]')).toHaveCount(0);

  await page.route('**/voices/onboarding/Orus.m4a', (route) => route.abort());
  await azzam.click();
  await expect(page.getByRole('alert')).toContainText('The sample couldn’t play.');
  await page.unroute('**/voices/onboarding/Orus.m4a');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(ring).toHaveAttribute('data-playing', 'true');
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(ring).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(ring).toHaveAttribute('data-playing', 'false');
});

test('reading layers visibly unfold under stationary Arabic and follow the sliding lens', async ({ page }) => {
  await openSetup(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const name = page.getByRole('textbox');
  for (const [latin, arabic] of [['Siraj', 'سراج'], ['Sean', 'شون'], ['Pine', 'باين'], ['Mace', 'ميس'], ['Blake-Rose', 'بليك-روز']]) {
    await name.fill(latin);
    await expect(page.locator('.welcome-setup__greeting [lang="ar"] bdi')).toHaveText(arabic);
    await expect(page.locator('.welcome-setup__greeting-en bdi')).toHaveText(latin);
  }
  await name.press('Enter');
  const lens = page.getByRole('radiogroup', { name: 'Reading lens' });
  const arabic = page.locator('.welcome-setup__hemistich p').first();
  const sound = page.locator('.welcome-setup__layer--sounds').first();
  const english = page.locator('.welcome-setup__layer:not(.welcome-setup__layer--sounds)').first();
  const thumb = lens.locator('.welcome-setup__lens-thumb');
  await expect(lens.getByRole('radio', { name: /English/ })).toBeChecked();
  const top = await arabic.evaluate((line) => line.getBoundingClientRect().top);
  await expect.poll(() => sound.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
  const englishTop = await english.evaluate((line) => line.getBoundingClientRect().top);
  await lens.getByRole('radio', { name: /Sounds/ }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
  const [folded, midway, opened] = await sound.evaluate((el) => {
    // During the browser's actual transition, measure the same layer at three times.
    const fold = el.getAnimations().find((animation) => animation instanceof CSSTransition &&
      animation.transitionProperty === 'grid-template-rows');
    if (!fold) throw new Error('The sounds layer has no height transition');
    fold.pause();
    return [0, 100, 300].map((time) => {
      fold.currentTime = time;
      return el.getBoundingClientRect().height;
    });
  });
  expect(folded).toBe(0);
  expect(midway).toBeGreaterThan(folded);
  expect(midway).toBeLessThan(opened);
  expect(await arabic.evaluate((line) => line.getBoundingClientRect().top)).toBe(top);
  expect(await english.evaluate((line) => line.getBoundingClientRect().top)).toBeGreaterThan(englishTop);
  await expect.poll(() => thumb.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(150);
});
