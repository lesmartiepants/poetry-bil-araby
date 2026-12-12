import { expect, test, type Locator, type Page } from '@playwright/test';

async function enterTour(page: Page) {
  await page.goto('./');
  const reveal = page.getByRole('button', { name: 'Show welcome actions' });
  if (await reveal.isVisible()) await reveal.click();
  await page.getByRole('button', { name: /^Come in/ }).click();
  for (let step = 1; step <= 4; step++) await page.getByRole('button', { name: 'Skip', exact: true }).click();
  const tour = page.getByRole('region', { name: 'Tour 1 of 3' });
  await expect(tour.getByRole('heading')).toBeFocused();
  return tour;
}

async function swipe(page: Page, arch: Locator, direction: 'left' | 'right') {
  const bounds = await arch.boundingBox();
  if (!bounds) throw new Error('Tour arch must be visible before swiping');
  const start = bounds.x + bounds.width * (direction === 'left' ? 0.75 : 0.25);
  const end = bounds.x + bounds.width * (direction === 'left' ? 0.25 : 0.75);
  const y = bounds.y + bounds.height * 0.55;
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(end, y, { steps: 4 });
  await page.mouse.up();
}

test.describe('First Run tour', () => {
  test('each of the three cards runs its storyboard sequence and resets', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    const tour = await enterTour(page);
    const arch = page.locator('.welcome-tour__arch');
    const readLibraryState = () => page.evaluate(() => ['mock.keeps', 'mock.progress', 'mock.readingPlace']
      .map((key) => localStorage.getItem(key)));
    const libraryBeforeTour = await readLibraryState();
    await expect(arch).toHaveAttribute('data-beat', 'ready');
    await page.clock.runFor(950);
    await expect(arch.locator('[data-word-state="current"]')).toHaveCount(1);
    await page.clock.runFor(3700);
    await expect(arch.locator('[data-translation="true"]')).toBeVisible();
    await page.clock.runFor(2100);
    await expect(arch.locator('[data-panel="word"]')).toBeVisible();
    await page.clock.runFor(2300);
    await expect(arch.locator('[data-panel="poem"]')).toBeVisible();
    await page.clock.runFor(2400);
    await expect(arch.locator('[data-panel="poet"]')).toBeVisible();
    await page.clock.runFor(2750);
    await expect(arch).toHaveAttribute('data-beat', /ready|listen-tap/);

    await tour.getByRole('button', { name: 'Next' }).click();
    await expect(arch).toHaveAttribute('data-beat', 'tonight');
    await page.clock.runFor(2700);
    await expect(arch.locator('[data-filled="true"]')).toHaveCount(0);
    await page.clock.runFor(1900);
    await expect(arch.locator('[data-filled="true"]')).toHaveCount(3);
    await page.clock.runFor(900);
    await expect(arch.locator('[data-fanned="false"]')).toHaveCount(1);
    await page.clock.runFor(500);
    await expect(arch.locator('[data-fanned="true"]')).toHaveCount(1);
    await page.clock.runFor(2100);
    await expect(arch).toHaveAttribute('data-beat', 'tonight');

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(arch).toHaveAttribute('data-beat', 'explore');
    await page.clock.runFor(2700);
    await expect(arch).toHaveAttribute('data-beat', 'diwan');
    await expect(arch.locator('.welcome-tour__kept')).toHaveCount(2);
    await expect(arch.locator('[data-stamped="true"]')).toHaveCount(1);
    await page.clock.runFor(650);
    await expect(arch.locator('[data-stamped="true"]')).toHaveCount(2);
    await page.clock.runFor(1800);
    await expect(arch).toHaveAttribute('data-beat', 'resume');
    await expect(arch.locator('.welcome-tour__resume-strip')).toHaveAttribute('data-visible', 'false');
    await page.clock.runFor(700);
    await expect(arch.locator('.welcome-tour__resume-strip')).toHaveAttribute('data-visible', 'true');
    await expect(arch.locator('.welcome-tour__resume-strip')).toContainText('Line 3 of 9');
    await page.clock.runFor(2200);
    await expect(arch).toHaveAttribute('data-beat', 'explore');
    await expect(page).toHaveURL(/\/welcome$/);
    expect(await readLibraryState()).toEqual(libraryBeforeTour);

    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(arch).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Read the first poem' })).toBeVisible();
  });

  test('reduced motion keeps the settled scenes, and swipe, back and skip still work', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await enterTour(page);
    const arch = page.locator('.welcome-tour__arch');
    await page.clock.runFor(18000);
    await expect(arch).toHaveAttribute('data-beat', 'ready');
    await swipe(page, arch, 'right');
    await expect(page.locator('[data-welcome-step="4"]')).toBeVisible();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await swipe(page, arch, 'left');
    await page.clock.runFor(12000);
    await expect(arch).toHaveAttribute('data-beat', 'tonight');
    await swipe(page, arch, 'left');
    await page.clock.runFor(12000);
    await expect(arch).toHaveAttribute('data-beat', 'explore');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(arch).toHaveAttribute('data-beat', 'tonight');
    await page.getByRole('button', { name: 'Skip the tour' }).click();
    await expect(arch).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Read the first poem' })).toBeVisible();
  });
});

test('interactive tour rows select their own demo in motion and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await enterTour(page);
  const arch = page.locator('.welcome-tour__arch');
  const preview = (name: string) => page.getByRole('button', { name: `Preview ${name}`, exact: true });
  await preview('Read').click();
  await expect(arch).toHaveAttribute('data-beat', 'read');
  await page.clock.runFor(1900);
  await expect(preview('Understand')).toHaveAttribute('aria-pressed', 'true');
  await preview('Understand').click();
  await page.clock.runFor(400);
  await expect(arch.locator('[data-panel="word"]')).toBeVisible();
  await page.clock.runFor(3900);
  await expect(arch.locator('[data-panel="poem"]')).toBeVisible();
  await page.clock.runFor(3900);
  await expect(preview('Listen')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await preview('Collections').focus();
  await page.keyboard.press('Enter');
  await expect(arch).toHaveAttribute('data-beat', 'fan');
  await preview('Journeys').click();
  await expect(arch.locator('[data-filled="true"]')).toHaveCount(3);

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await preview('Your diwan').click();
  await expect(arch).toHaveAttribute('data-beat', 'heart');
  await preview('Continue').click();
  await expect(arch).toHaveAttribute('data-beat', 'strip');
  await expect(page).toHaveURL(/\/welcome$/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await preview('Explore').click();
  await expect(arch).toHaveAttribute('data-beat', 'explore');
  expect(await arch.evaluate((element) => {
    const movement = (selector: string) => {
      const animation = element.querySelector(selector)?.getAnimations()[0];
      if (!animation) throw new Error('Expected marquee animation');
      const frames = (animation.effect as KeyframeEffect).getKeyframes();
      return frames.map((frame) => frame.transform ?? 'none');
    };
    return [movement('.welcome-tour__eras'), movement('.welcome-tour__feelings > div')];
  })).toEqual([['none', 'translateX(-50%)'], ['translateX(-50%)', 'translateX(0px)']]);
});

test('the tour arch fits the navigation button on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterTour(page);
  const arch = page.locator('.welcome-tour__arch');
  expect((await arch.boundingBox())!.height).toBeLessThan(318);
  for (const label of ['Next', 'Next', 'Continue']) {
    const button = page.getByRole('button', { name: label, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await button.click();
  }
  await expect(page.getByRole('button', { name: 'Read the first poem' })).toBeVisible();
});
