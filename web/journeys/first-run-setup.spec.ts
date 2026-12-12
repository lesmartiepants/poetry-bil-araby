import { expect, test, type Page } from '@playwright/test';

const continueButton = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true });

async function openSetup(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => sessionStorage.setItem('splashed', '1'));
  await page.goto('./');
  await page.getByRole('button', { name: /Come in/i }).click();
}

test('9.1–9.2 · O.1, O.2 and O.4 keep setup choices and preview them before saving', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date(2026, 11, 12, 10));
  await openSetup(page);
  const name = page.getByRole('textbox', { name: 'Your first name' });
  const greeting = page.locator('.welcome-setup__greeting');
  await expect(greeting.getByText('Good evening.')).toBeVisible();
  await name.fill('Talyn');
  await expect(greeting.locator('[lang="ar"]')).toHaveText('مساء الخير');
  await expect(greeting.getByText('Good evening, Talyn.')).toBeVisible();
  await name.fill('نُور');
  await expect(greeting.locator('[lang="ar"] bdi')).toHaveText('نُور');
  await name.fill('Layla');
  await expect(greeting.getByText('ليلى')).toBeVisible();
  await expect(greeting.locator('p')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('O.1b-greeting.png') });
  await name.press('Enter');

  const lens = page.getByRole('radiogroup', { name: 'Reading lens' });
  const verse = page.locator('.reading-preview');
  const firstLineTop = () => verse.locator('.reading-preview__ink').first().evaluate((line) => line.getBoundingClientRect().top);
  const englishTop = await firstLineTop();
  await lens.getByRole('radio', { name: /English/ }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(lens.getByRole('radio', { name: /^Arabic/i })).toBeChecked();
  await expect(verse.locator('.reading-preview__layer > [aria-hidden="false"]')).toHaveCount(0);
  await expect.poll(firstLineTop).toBeGreaterThan(englishTop);
  await lens.getByRole('radio', { name: /English/ }).tap();
  await expect(verse.locator('.reading-preview__layer > [aria-hidden="false"]')).toHaveCount(2);
  await lens.getByRole('radio', { name: /Sounds/ }).tap();
  await expect(verse.locator('.reading-preview__layer > [aria-hidden="false"]')).toHaveCount(4);
  await page.getByRole('switch', { name: 'Vowel marks' }).click();
  await expect(page.getByRole('switch', { name: 'Vowel marks' })).not.toBeChecked();
  await expect(verse.locator('.reading-preview__ink').first()).toHaveText('وما حب الديار شغفن قلبي');
  await expect.poll(firstLineTop).toBeLessThan(englishTop);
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
  const zayd = page.getByRole('radio', { name: /Zayd/i });
  await expect(zayd).toBeChecked();
  await expect(ring).toHaveAttribute('data-playing', 'false');
  const downloaded = page.waitForResponse((response) => response.url().endsWith('/voices/onboarding/Orus.m4a'));
  await ring.click();
  expect((await downloaded).ok()).toBeTruthy();
  await expect(page.locator('[data-word="current"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('O.3b-zayd.png') });

  await widad.tap();
  await expect(widad).toBeChecked();
  await expect(ring).toHaveAttribute('data-playing', 'true');
  await expect(page.locator('[data-word="current"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('O.3c-widad.png') });
  await page.getByRole('button', { name: 'Stop sample' }).click();
  await expect(page.locator('[data-word="current"]')).toHaveCount(0);

  await page.route('**/voices/onboarding/Orus.m4a', (route) => route.abort());
  await zayd.click();
  await expect(page.getByRole('alert')).toContainText('The sample couldn’t play.');
  await page.unroute('**/voices/onboarding/Orus.m4a');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(ring).toHaveAttribute('data-playing', 'true');
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(ring).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(ring).toHaveAttribute('data-playing', 'false');
});

test('reading layers expand and recenter the verse inside a fixed preview', async ({ page }) => {
  await openSetup(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const name = page.getByRole('textbox');
  for (const [latin, arabic] of [['Siraj', 'سراج'], ['Sean', 'شون'], ['Pine', 'باين'], ['Mace', 'ميس'], ['Santiago-Sean', 'سانتياغو-شون']]) {
    await name.fill(latin);
    await expect(page.locator('.welcome-setup__greeting [lang="ar"] bdi')).toHaveText(arabic);
    await expect(page.locator('.welcome-setup__greeting-en bdi')).toHaveText(latin);
  }
  await name.press('Enter');
  const lens = page.getByRole('radiogroup', { name: 'Reading lens' });
  const sound = page.locator('.reading-preview__layer--sounds').first();
  const english = page.locator('.reading-preview__layer:not(.reading-preview__layer--sounds)').first();
  const thumb = lens.locator('.selection__thumb');
  await expect(lens.getByRole('radio', { name: /English/ })).toBeChecked();
  const verse = page.locator('.reading-preview');
  const panel = () => verse.evaluate((el) => {
    const panel = el as HTMLElement;
    return { top: panel.offsetTop, width: panel.offsetWidth, height: panel.offsetHeight };
  });
  const preview = await panel();
  await expect.poll(() => sound.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
  const englishOffset = () => english.evaluate((el) => el.getBoundingClientRect().top -
    el.closest('.reading-preview__line')!.querySelector('.reading-preview__slot')!.getBoundingClientRect().bottom);
  const englishBase = await englishOffset();
  await lens.getByRole('radio', { name: /Sounds/ }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
  const [folded, midway, opened] = await verse.evaluate((el) => {
    // During the browser's actual transition, measure the same layer at three times.
    const first = el.querySelector('.reading-preview__layer--sounds')!;
    const line = el.querySelector('.reading-preview__slot')!;
    const folds = el.getAnimations({ subtree: true }).filter((animation) => animation instanceof CSSTransition &&
      animation.transitionProperty === 'grid-template-rows');
    if (folds.length !== 2) throw new Error('Both sounds layers should have a height transition');
    folds.forEach((animation) => animation.pause());
    return [0, 100, 300].map((time) => {
      folds.forEach((animation) => { animation.currentTime = time; });
      return { height: first.getBoundingClientRect().height, lineTop: line.getBoundingClientRect().top };
    });
  });
  expect(folded.height).toBe(0);
  expect(midway.height).toBeGreaterThan(folded.height);
  expect(midway.height).toBeLessThan(opened.height);
  expect(midway.lineTop).toBeLessThan(folded.lineTop);
  expect(opened.lineTop).toBeLessThan(midway.lineTop);
  expect(await panel()).toEqual(preview);
  const inkOffset = () => verse.locator('.reading-preview__ink').first().evaluate((el) =>
    el.getBoundingClientRect().top - el.closest('.reading-preview__line')!
      .querySelector('.reading-preview__slot')!.getBoundingClientRect().top);
  await expect.poll(inkOffset).toBeCloseTo(0, 1);
  expect(await englishOffset()).toBeGreaterThan(englishBase);
  await expect.poll(() => thumb.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(150);
  const ink = verse.locator('.reading-preview__ink').first();
  await page.getByRole('switch', { name: 'Vowel marks' }).click();
  await expect(ink).toHaveText('وما حب الديار شغفن قلبي');
  await expect(ink).toHaveCSS('opacity', '1');
  expect(await ink.evaluate((el) => el.getAnimations().length)).toBe(0);
});


test('desktop step heading keeps accessible focus without a selection ring', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openSetup(page);
  const heading = page.getByRole('heading', { name: 'What should the guide call you?' });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveCSS('outline-style', 'none');
  await page.getByRole('textbox').focus();
  await expect(page.getByRole('textbox')).toBeFocused();
});


test('name greeting loads the two sources locally and keeps unknown names generic', async ({ page }) => {
  const dictionaries: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/names/')) dictionaries.push(new URL(request.url()).pathname);
  });
  await openSetup(page);
  const input = page.getByRole('textbox');
  const arabic = page.locator('.welcome-setup__greeting-ar');
  const english = page.locator('.welcome-setup__greeting-en');
  await input.fill('Santiago');
  await expect(arabic).toHaveText('مساء الخير يا سانتياغو');
  expect(dictionaries).toEqual(['/new/names/arabic-pairs.v1.json']);
  await input.fill('Sean');
  await expect(arabic).toHaveText('مساء الخير يا شون');
  expect(dictionaries).toEqual(['/new/names/arabic-pairs.v1.json', '/new/names/cmu-pronunciations.v1.json']);
  await input.fill('Talyn');
  await expect(arabic).toHaveText('مساء الخير');
  await expect(english).toHaveText('Good evening, Talyn.');
  await input.press('Enter');
  for (let step = 2; step <= 4; step++) await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(page.locator('.welcome-threshold__greeting [lang="ar"]')).toHaveText('أهلاً بك');
  await expect(page.getByRole('heading', { name: 'Welcome, Talyn.' })).toBeVisible();
});

test('reading, reciter, page choices, and the first poem button fit on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openSetup(page);
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  await skip.click();
  const next = page.getByRole('button', { name: 'Continue', exact: true });
  const lens = page.getByRole('radiogroup', { name: 'Reading lens' });
  for (const mode of [/^Arabic/, /English/, /Sounds/]) {
    await lens.getByRole('radio', { name: mode }).click();
    await expect(next).toBeInViewport({ ratio: 1 });
  }
  await expect(lens.locator('button [lang="ar"]').first()).toBeHidden();
  await next.click();
  await expect(next).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.welcome-setup__ring')).toHaveCSS('width', '98px');
  await expect(page.locator('.welcome-setup__reciter-verse [data-word]')).toHaveCount(8);
  await next.click();

  const papers = page.locator('.welcome-setup__swatch-preview');
  await expect(papers).toHaveCount(3);
  for (const paper of await papers.all()) {
    const { width, height } = (await paper.boundingBox())!;
    expect(width).toBeCloseTo(height, 0);
  }
  await expect(next).toBeInViewport({ ratio: 1 });
  await next.click();

  await page.getByRole('button', { name: 'Skip the tour' }).click();
  const read = page.getByRole('button', { name: 'Read the first poem' });
  await expect(read).toBeInViewport({ ratio: 1 });
  const bounds = (await read.boundingBox())!;
  expect(bounds.y + bounds.height).toBeCloseTo(568 - 30, 0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
