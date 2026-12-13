import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          globals: true,
          environment: 'node',
          include: ['server/test/*.test.js'],
          exclude: ['server/test/*.db.test.js'],
          testTimeout: 15000,
          hookTimeout: 5000,
        },
      },
      {
        test: {
          name: 'db',
          environment: 'node',
          include: ['server/test/*.db.test.js'],
          testTimeout: 20000,
          hookTimeout: 20000,
        },
      },
    ],
  },
});
