// @live journeys: the same flows against server.js and a seeded Postgres,
// for the domains already live in core/sources.ts. Run: npm run test:journeys:live
import { expect, test } from '@playwright/test';
import { fresh } from './helpers';

const API = process.env.API_PROXY ?? 'http://localhost:3001';

test.describe('@live V1 against the real API', () => {
  test('@live 4.1 Explore shows the poet of the week, feelings and difficulty bands from the database', async ({ page }) => {
    await fresh(page);
    await page.goto('./explore');
    await expect(page.getByText('A fixture poet of the week.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Nostalgia/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Gentle/ })).toBeVisible();
  });

  test('@live 4.1 length shelves include their boundaries and filter by verse count', async ({ page }) => {
    await fresh(page);
    await page.goto('./explore');
    await page.getByRole('link', { name: /Short \(≤8\)/ }).click();
    const eight = page.getByRole('link', { name: /Eight Lines/ });
    const twentyFour = page.getByRole('link', { name: /Twenty-Four Lines/ });
    const thirty = page.getByRole('link', { name: /Too Many Verses/ });
    await expect(eight).toBeVisible();
    await expect(twentyFour).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Below Quality Floor/ })).toHaveCount(0);

    await page.getByRole('link', { name: 'MEDIUM', exact: true }).click();
    await expect(eight).toBeVisible();
    await expect(twentyFour).toBeVisible();
    await expect(thirty).toHaveCount(0);

    await page.getByRole('link', { name: 'LONG', exact: true }).click();
    await expect(twentyFour).toBeVisible();
    await expect(thirty).toBeVisible();
    await expect(eight).toHaveCount(0);
    await thirty.click();
    await expect(page.getByRole('heading', { name: /طويلة جدا/ })).toBeVisible();
  });

  test('@live 4.4 a feeling lists its poems and opens one in the reader', async ({ page }) => {
    await fresh(page);
    await page.goto('./explore/feeling/nostalgia');
    await expect(page.getByRole('heading', { name: 'Nostalgia' })).toBeVisible();
    await page.locator('.list-row').first().click();
    await expect(page.getByRole('navigation', { name: 'Poem actions' })).toBeVisible();
  });

  test('@live 4.7 each difficulty band has poems', async ({ page }) => {
    await fresh(page);
    for (const band of ['gentle', 'measured', 'demanding']) {
      await page.goto(`./explore/difficulty/${band}`);
      await expect(page.locator('.list-row').first()).toBeVisible();
    }
  });

  test('@live 2.1 + 2.5 a poem with its translation, and its stored explanation', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/24');
    await expect(page.getByText('A second line made for testing')).toBeVisible();
    await page.getByRole('button', { name: 'Insights' }).click();
    const insights = page.getByRole('dialog', { name: 'Insights' });
    await expect(insights.getByText('A fixture explanation')).toBeVisible();
    await insights.getByRole('radio', { name: 'THE POET' }).click();
    await expect(insights.getByText('The eighth fixture poet appears in the test reader.')).toBeVisible();
  });

  test('@live 2.6 details load without expanding the root and only retry on request', async ({ page }) => {
    await fresh(page);
    let releaseDetails = () => {};
    const pendingDetails = new Promise<void>((resolve) => { releaseDetails = resolve; });
    let detailLookups = 0;
    await page.route((url) => url.pathname.endsWith('/poems/24/ai') && url.searchParams.get('kind') === 'gloss', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const word = params.get('word');
      if (params.get('details') === '1') {
        detailLookups++;
        if (detailLookups === 1) {
          await pendingDetails;
          return route.fulfill({ status: 503, json: { error: 'AI text unavailable' } });
        }
        return route.fulfill({ json: {
          meaning: 'The poet invites his companions to weep.', root: 'ب ك ي', family: [{ ar: 'بُكَاء', en: 'weeping' }],
          otherSenses: 'It can also mean to lament.',
        } });
      }
      if (word === '0') return route.fulfill({ json: { translation: 'a saved gloss', translit: 'saved sounds', meaning: 'Saved contextual meaning.', root: 'ق و ل', cached: true } });
      if (word === '2') return route.fulfill({ json: { translation: 'then', meaning: 'A particle linking the two parts.', otherSenses: 'It can also mark a consequence.' } });
      return route.fulfill({ json: { translation: 'a contextual phrase' } });
    });
    await page.goto('./p/24');
    const words = page.locator("[data-line='0'] [data-word]");
    const sheet = page.getByRole('dialog', { name: 'Word meaning' });
    await words.nth(0).click();
    await expect(sheet.getByText('Saved contextual meaning.')).toBeVisible();
    await expect(sheet.locator('.gloss__word .gloss__translit')).toHaveText('saved sounds');
    expect(detailLookups).toBe(0);
    await sheet.getByRole('button', { name: 'Close' }).click();

    await words.nth(1).click();
    const translation = sheet.getByRole('heading', { name: 'a contextual phrase' });
    try {
      await expect(translation).toBeVisible();
      await expect(sheet.getByRole('status', { name: 'Loading word details' })).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'Hear this word' })).toBeVisible();
    } finally {
      releaseDetails();
    }
    await expect(sheet.getByText('The word details didn’t load.')).toBeVisible();
    await expect(translation).toBeVisible();
    expect(detailLookups).toBe(1);
    await sheet.getByRole('button', { name: /try again/i }).click();
    await expect(sheet.getByText('The poet invites his companions to weep.')).toBeVisible();
    const fold = sheet.getByRole('button', { name: /Explore the Root/ });
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(sheet.getByText('It can also mean to lament.')).toBeVisible();
    await fold.click();
    await expect(sheet.locator('.gloss__tile')).toHaveCount(2);
    await fold.click();
    await expect(sheet.getByText('The poet invites his companions to weep.')).toBeVisible();
    await expect(sheet.getByText('It can also mean to lament.')).toBeVisible();
    expect(detailLookups).toBe(2);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await words.nth(2).click();
    await expect(sheet.getByText('A particle linking the two parts.')).toBeVisible();
    await expect(sheet.getByText('It can also mark a consequence.')).toBeVisible();
    await expect(fold).toHaveCount(0);
    expect(detailLookups).toBe(2);
  });

  test('@live 2.17 with the guide live, every poem ends with three doors that have reasons', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/24');
    const doors = page.getByRole('region', { name: 'Where the guide would take you next' }).locator('.door-card');
    await expect(doors).toHaveCount(3);
    await expect(doors.locator('.door-card__title')).toHaveCount(3);
    await expect(doors.locator('.door-card__connection')).toHaveCount(3);
    await expect(doors.locator('.door-card__poet')).toHaveCount(3);
    await doors.first().click();
    await expect(page).not.toHaveURL(/\/p\/24(\?|$)/);
  });

  test('@live 2.11 an unknown poem id says the link leads nowhere', async ({ page }) => {
    await fresh(page);
    await page.goto('./p/999999');
    await expect(page.getByRole('alert')).toContainText('This link leads nowhere');
  });

  test('@live 5.1 a poet page lists the poet’s poems', async ({ page }) => {
    await fresh(page);
    await page.goto('./poet/test-poet-five');
    await expect(page.getByRole('heading', { name: 'شاعرة الاختبار الخامسة' })).toBeVisible();
    await expect(page.locator('.poet-poem').first()).toBeVisible();
    await expect(page.getByText(/NAJD ·/)).toBeVisible();
  });
});

test.describe('@live V3 against the real API', () => {
  test('@live 9.4 Tonight is the same pick for everyone and names its journey step', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey');
    await expect(page.getByText('CHOSEN FOR YOU · HEAVEN 1 OF FIXTURE JOURNEY')).toBeVisible();
    await expect(page.getByText('A fixture reason for tonight.')).toBeVisible();
    await page.getByRole('link', { name: 'Enter the poem' }).click();
    await expect(page.getByText('A second line made for testing')).toBeVisible();
  });

  test('@live 9.5–9.6 Pathways lists the published journeys and opens one', async ({ page }) => {
    await fresh(page);
    await page.goto('./journey');
    // Tonight swaps its loading state for content and re-renders the tabs; a click before that
    // lands on a detached radio (flaked on main CI). Wait for Tonight's content first.
    await expect(page.getByText('A fixture reason for tonight.')).toBeVisible();
    await page.getByRole('radio', { name: 'PATHWAYS' }).click();
    await page.getByRole('link', { name: /Fixture journey/ }).click();
    await expect(page.getByRole('heading', { name: 'Fixture journey' })).toBeVisible();
    await expect(page.getByText('JOURNEY · 0 OF 3 READ')).toBeVisible();
  });

  test('@live 10.2 a collection lists its poems in order', async ({ page }) => {
    await fresh(page);
    await page.goto('./collection/fixture-collection');
    await expect(page.getByText('01', { exact: true })).toBeVisible();
    await expect(page.getByText('02', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /POEM 01/ })).toBeVisible();
  });

  test('@live 5.3 the poet tab shows the English bio and where to find the poet', async ({ page }) => {
    await fresh(page);
    await page.goto('./poet/test-poet-five/about');
    await expect(page.locator('.poet-bio__lead')).toHaveText('This fixture poet appears in the test journey.');
    await expect(page.getByText(/FIND TEST POET FIVE IN/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Fixture journey/ })).toBeVisible();
  });

  test('@live 11.2 a line search ignores vowel marks; 11.3 nothing found offers the closest', async ({ page }) => {
    await fresh(page);
    await page.goto('./search');
    await page.getByRole('textbox', { name: /Search/ }).fill('الحنين');
    await expect(page.locator('.search-section', { hasText: 'LINES' })).toBeVisible();
    await page.getByRole('textbox', { name: /Search/ }).fill('zzzz');
    await expect(page.getByText('CLOSEST MATCHES:')).toBeVisible();
  });

  test('@live 7.11 a saved card is a 1080 × 1350 PNG from the server', async ({ request }) => {
    const res = await request.get(`${API}/api/v2/poems/24/card.png?en=1&cw=cobalt&for=Nour`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
    const png = await res.body();
    expect(png.readUInt32BE(16)).toBe(1080);
    expect(png.readUInt32BE(20)).toBe(1350);
    expect((await request.get(`${API}/api/v2/poems/24/card.png?lines=99`)).status()).toBe(400);
  });
  // V7 recitation. The server runs with TTS_FAKE=1 (a quiet tone), so no Gemini key is needed.
  test('@live 3.1 a recitation is generated once, stored, and served as audio', async ({ request }) => {
    const url = `${API}/api/v2/poems/24/recitation?voice=Orus`;
    const first = await request.get(url);
    expect(first.status()).toBe(200);
    const r = await first.json();
    expect(r.lineStarts).toHaveLength(3);
    expect(r.duration).toBeGreaterThan(0);
    expect((await (await request.get(url)).json()).cached).toBe(true);
    const wav = await request.get(`${API}${r.url}`);
    expect(wav.headers()['content-type']).toBe('audio/mp4');
    expect((await wav.body()).subarray(4, 8).toString()).toBe('ftyp'); // an m4a
    expect((await request.get(`${API}/api/v2/poems/24/recitation?voice=Nobody`)).status()).toBe(400);
    expect((await request.get(`${API}/api/v2/poems/999999/recitation?voice=Orus`)).status()).toBe(404);
  });

  test('@live 3.2 with REST chosen, a stored recording plays first, line by line to the end', async ({ page, request }) => {
    expect((await request.get(`${API}/api/v2/poems/24/recitation?voice=Orus`)).status()).toBe(200); // makes it exist
    await fresh(page, { 'mock.prefs': JSON.stringify({ recitationSource: 'rest' }) });
    let streamed = false;
    page.on('request', (r) => { if (r.url().includes('/api/ai/live-tts')) streamed = true; });
    await page.goto('./p/24');
    const audio = page.waitForResponse((r) => r.url().includes('/recitation.m4a'));
    await page.getByRole('button', { name: /LISTEN/ }).click();
    expect((await audio).status()).toBe(200);
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 1 OF 3')).toBeVisible();
    await expect(player.getByText('LINE 2 OF 3')).toBeVisible({ timeout: 8000 });
    await player.getByRole('button', { name: 'Pause' }).click();
    await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible();
    await player.getByRole('button', { name: 'Resume' }).click();
    await expect(player.getByText('Recitation finished')).toBeVisible({ timeout: 10_000 }); // the player stays, offering Replay
    expect(streamed).toBe(false);
  });

  // No stored recording for Sulafat: the player streams from Gemini Live (a fake stream under TTS_FAKE=1).
  const chooseVoice = async (page: import('@playwright/test').Page, voice: string) => {
    await page.goto('./you/reciter');
    await page.getByRole('radio', { name: new RegExp(voice) }).click();
    await expect(page.getByRole('radio', { name: new RegExp(voice) })).toBeChecked();
    await page.evaluate(() => { history.pushState({}, '', '/p/24'); dispatchEvent(new PopStateEvent('popstate')); });
  };
  test('@live 3.2 with nothing stored, the recitation streams from Live and plays line by line to the end', async ({ page, request }) => {
    await fresh(page);
    let rest = false;
    page.on('request', (r) => { if (/\/recitation(\.m4a)?\?voice=Sulafat(?!&stored)/.test(r.url())) rest = true; });
    await chooseVoice(page, 'Sulafat');
    const live = page.waitForResponse((r) => r.url().includes('/api/ai/live-tts?stream=1'));
    await page.getByRole('button', { name: /LISTEN/ }).click();
    expect((await live).status()).toBe(200);
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 1 OF 3')).toBeVisible();
    const state = () => page.evaluate(() => (window as unknown as { __listening: () => { path: string; firstSoundMs: number } }).__listening());
    await expect.poll(async () => (await state()).path).toBe('live');
    expect((await state()).firstSoundMs).toBeLessThan(2000);
    await expect(player.getByText('LINE 3 OF 3')).toBeVisible({ timeout: 15_000 });
    await expect(player.getByText('Recitation finished')).toBeVisible({ timeout: 15_000 });
    expect(rest).toBe(false); // the stream never fell back to REST
    // Nothing was stored by listening: the next listener still streams.
    const peek = await (await request.get(`${API}/api/v2/poems/24/recitation?voice=Sulafat&stored=1`)).json();
    expect(peek.cached).toBe(false);
  });

  test('@live 3.2 a Live stream that fails falls back to the REST recitation', async ({ page }) => {
    await fresh(page);
    await page.route('**/api/ai/live-tts*', (route) => route.fulfill({ status: 503, json: { error: 'no key' } }));
    await chooseVoice(page, 'Autonoe');
    const wav = page.waitForResponse((r) => r.url().includes('/recitation.m4a'));
    await page.getByRole('button', { name: /LISTEN/ }).click();
    expect((await wav).status()).toBe(200);
    await expect(page.getByRole('navigation', { name: 'Now playing' }).getByText('LINE 1 OF 3')).toBeVisible();
  });

  // Under TTS_FAKE the Iapetus stream refuses ("I'm just a language model...") after a second of tone, like Gemini Live sometimes does.
  test('@live 3.2 AUTO: a Live stream that answers with a refusal is stopped and the REST recitation plays instead', async ({ page }) => {
    await fresh(page);
    await chooseVoice(page, 'Iapetus');
    const wav = page.waitForResponse((r) => r.url().includes('/recitation.m4a'));
    await page.getByRole('button', { name: /LISTEN/ }).click();
    expect((await wav).status()).toBe(200);
    const player = page.getByRole('navigation', { name: 'Now playing' });
    await expect(player.getByText('LINE 1 OF 3')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __listening: () => { path: string } }).__listening().path)).toBe('file');
    await expect(page.getByRole('button', { name: /won’t load/ })).toHaveCount(0);
  });

  test('@live 3.2 LIVE: a refusal stops the sound and offers Try again, with no fallback', async ({ page }) => {
    await fresh(page, { 'mock.prefs': JSON.stringify({ recitationSource: 'live', voice: 'Iapetus' }) });
    let wav = false;
    page.on('request', (r) => { if (r.url().includes('/recitation.m4a')) wav = true; });
    await page.goto('./p/24');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(page.getByRole('button', { name: /The recitation won’t load/ })).toBeVisible();
    expect(wav).toBe(false);
  });

  test('@live 3.8 a recitation that will not load offers Try again, and it recovers', async ({ page }) => {
    await fresh(page);
    await page.route('**/recitation?*', (route) => route.fulfill({ status: 500, json: { error: 'x' } }));
    await page.route('**/api/ai/live-tts*', (route) => route.fulfill({ status: 503, json: { error: 'no key' } }));
    await page.goto('./p/24');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    const note = page.getByRole('button', { name: /The recitation won’t load/ });
    await expect(note).toBeVisible();
    await page.unroute('**/recitation?*');
    await page.unroute('**/api/ai/live-tts*');
    await note.click();
    await expect(page.getByRole('navigation', { name: 'Now playing' })).toBeVisible();
  });
  test('@live 3.3 the voice panel switches AUTO, LIVE and REST, and each calls its own path', async ({ page, request }) => {
    expect((await request.get(`${API}/api/v2/poems/24/recitation?voice=Orus`)).status()).toBe(200);
    await fresh(page);
    const hits = { live: 0, file: 0 };
    page.on('request', (r) => {
      if (r.url().includes('/api/ai/live-tts')) hits.live++;
      if (r.url().includes('/recitation.m4a?voice=Orus')) hits.file++;
    });
    const player = page.getByRole('navigation', { name: 'Now playing' });
    const choose = async (name: string) => {
      await player.getByRole('button', { name: 'Voice, Orus', exact: true }).click();
      const source = page.getByRole('radio', { name, exact: true });
      await source.click();
      await expect(source).toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Choose a voice' })).toHaveCount(0);
    };

    await page.goto('./p/24');
    await page.getByRole('button', { name: /LISTEN/ }).click();
    await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    expect(hits).toEqual({ live: 0, file: 1 });

    await choose('LIVE');
    await expect.poll(() => hits.live).toBe(1);
    const sounding = () => page.evaluate(() => (window as unknown as {
      __listening: () => { path: string; streamElapsed: number; audioPaused: boolean };
    }).__listening());
    await expect.poll(async () => (await sounding()).streamElapsed).toBeGreaterThan(0);

    await player.getByRole('button', { name: 'Pause', exact: true }).click();
    await choose('REST');
    await expect(player.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
    expect(hits.file).toBe(1);

    await player.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect.poll(() => hits.file).toBe(2);
    await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await expect.poll(sounding).toMatchObject({ path: 'file', audioPaused: false });
    expect(hits.live).toBe(1);
  });

  // The flake (2 CI runs in ~20) was not the audio. This is the last live test, and by then the suite had spent the API's
  // per-address limit (100 a minute), so the recitation request came back 429 "Too many requests". CI now raises the
  // limit (web.yml). The check below says so if it repeats, and a failure attaches the engine state.
  test('@live 12.6 Pause between lines holds a breath after each bayt', async ({ page, request }, info) => {
    const res = await request.get(`${API}/api/v2/poems/24/recitation?voice=Orus`);
    expect(res.status(), await res.text()).toBe(200);
    const { lineStarts } = await res.json();
    await fresh(page);
    try {
      await page.goto('./you/reciter');
      await page.getByRole('switch', { name: 'Pause between lines' }).click();
      await page.evaluate(() => { history.pushState({}, '', '/p/24'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByRole('button', { name: /LISTEN/ }).click();
      const player = page.getByRole('navigation', { name: 'Now playing' });
      await expect(player.getByText('LINE 1 OF 3')).toBeVisible();
      const t0 = Date.now();
      await expect(player.getByText('LINE 3 OF 3')).toBeVisible({ timeout: 30_000 });
      // Without breaths, line 3 begins lineStarts[2] seconds in; with one before it, about 0.9 s later.
      expect((Date.now() - t0) / 1000).toBeGreaterThan(lineStarts[2] + 0.6);
    } catch (e) {
      const state = await page.evaluate(() => (window as unknown as { __listening?: () => unknown }).__listening?.()).catch(() => null);
      await info.attach('engine-state', { body: JSON.stringify({ state, lineStarts }, null, 2), contentType: 'application/json' });
      throw e;
    }
  });
});
