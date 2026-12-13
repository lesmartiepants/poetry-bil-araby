import { defineConfig } from '@playwright/test';

const port = 55489;
const baseURL = `http://127.0.0.1:${port}/old/`;

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
  },
});
