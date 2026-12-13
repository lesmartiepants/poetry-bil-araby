import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['core/**/*.test.{js,ts}'], environment: 'node' } });
