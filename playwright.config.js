import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for Poetry Bil-Araby
 *
 * CI Mode: Single Desktop Chrome project — mobile tested via viewport overrides in specs
 * Local Mode: Full device matrix for comprehensive pre-push testing
 *
 * Performance optimizations:
 * - CI uses 2 workers (optimal for GitHub Actions 2-core runners)
 * - Reduced timeouts (10s test, 3s assertions)
 * - 1 retry in both CI and local to reduce flake noise
 * - Single CI project (mobile coverage via test.use() overrides)
 */
export default defineConfig({
  testDir: './e2e',

  // Two groups of specs are excluded from the default/CI (mocked) smoke run:
  //
  // 1. verify-production-fixes.spec.js hits REAL backend endpoints (no mocks) and expects the
  //    deployed app (onboarding splash, live API) — a manual production-verification spec, run
  //    explicitly against a deployed URL. It can't pass against the mocked CI run; it is still
  //    picked up when PLAYWRIGHT_TEST_BASE_URL points at a real deployment.
  //
  // 2. Legacy-UI specs written against the pre-vertical-feed reader (horizontal carousel + the
  //    removed VerticalSidebar copy/share/explain actions + the top-right "Aa" text-settings pill).
  //    FEATURES.verticalFeed replaced that whole surface (shipped on main), so these assert
  //    controls that no longer render and already fail on main. They are quarantined pending a
  //    dedicated e2e migration to the vertical-feed reader (see the vertical-feed migration TODO).
  //    audio.spec.js was rewritten against the current vertical-feed reader (see its own header
  //    comment) and is no longer quarantined — it runs normally.
  //    NOTE: the remaining three are always excluded — the vertical-feed reader is the app in
  //    every environment.
  testIgnore: [
    ...(process.env.PLAYWRIGHT_TEST_BASE_URL ? [] : ['**/verify-production-fixes.spec.js']),
    '**/carousel.spec.js',
    '**/insight-overlay.spec.js',
    '**/tts-highlight.spec.js',
  ],

  // Run tests in parallel
  fullyParallel: true,

  // Fail build on CI if tests were accidentally left as test.only
  forbidOnly: !!process.env.CI,

  // Retry once in both CI and local to reduce flake noise
  retries: 1,

  // Optimize workers for GitHub Actions (2 workers for 2-core runners)
  // Local: use all available cores for faster execution
  workers: process.env.CI ? 2 : undefined,

  // Aggressive timeouts for CI performance (10s test, 3s assertions)
  timeout: process.env.CI ? 10000 : 30000,

  // Expect timeout for assertions
  expect: {
    timeout: process.env.CI ? 3000 : 5000,
  },

  // Reporter configuration - use GitHub Actions reporter in CI
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { outputFolder: 'playwright-report', open: 'never' }],
        ['json', { outputFile: 'playwright-report/results.json' }],
      ]
    : [
        ['html', { outputFolder: 'playwright-report' }],
        ['json', { outputFile: 'playwright-report/results.json' }],
        ['list'],
      ],

  // Shared test settings
  use: {
    // Base URL for testing
    // The previous app is served under /old (vite base). Specs navigate relative to it ('./…').
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:5173/old/',

    // Collect trace only on retry (not on first failure for speed)
    trace: 'on-first-retry',

    // Screenshot on failure
    screenshot: 'only-on-failure',

    // Video on retry only to save time
    video: 'retain-on-failure',

    // Reduce action timeout in CI
    actionTimeout: process.env.CI ? 5000 : 10000,

    // Reduce navigation timeout in CI
    navigationTimeout: process.env.CI ? 10000 : 30000,
  },

  // CI: Single Desktop Chrome project — mobile coverage via test.use() viewport overrides.
  // Local: Full device matrix for comprehensive pre-push testing.
  projects: process.env.CI
    ? [
        {
          name: 'Desktop Chrome',
          use: {
            ...devices['Desktop Chrome'],
            viewport: { width: 1920, height: 1080 },
            // Relax Chromium's autoplay gesture requirement for Web Audio tests.
            launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
          },
        },
      ]
    : [
        // Local: Full device matrix for comprehensive testing
        // Desktop browsers
        {
          name: 'Desktop Chrome',
          use: {
            ...devices['Desktop Chrome'],
            viewport: { width: 1920, height: 1080 },
            // Relax Chromium's autoplay gesture requirement for Web Audio tests.
            launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
          },
        },
        {
          name: 'Desktop Firefox',
          use: {
            ...devices['Desktop Firefox'],
            viewport: { width: 1920, height: 1080 },
          },
        },
        {
          name: 'Desktop Safari',
          use: {
            ...devices['Desktop Safari'],
            viewport: { width: 1920, height: 1080 },
          },
        },

        // Mobile viewports
        {
          name: 'Mobile Chrome',
          use: { ...devices['Pixel 5'] },
        },
        {
          name: 'Mobile Safari',
          use: { ...devices['iPhone 12'] },
        },
        // Narrow-viewport regression for iOS-class phones (iPhone 16 Pro: 402px CSS width)
        {
          name: 'iPhone 16 Pro',
          use: {
            ...devices['Desktop Chrome'],
            viewport: { width: 402, height: 874 },
            isMobile: true,
            hasTouch: true,
          },
        },

        // Tablet viewports
        {
          name: 'iPad',
          use: { ...devices['iPad Pro'] },
        },
      ],

  // Web server configuration for local dev
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173/old/',
    reuseExistingServer: !process.env.CI,
    timeout: 30000, // 30s should be enough for Vite to start
    // In CI, reduce startup timeout to 20s
    ...(process.env.CI && { timeout: 20000 }),
  },
});
