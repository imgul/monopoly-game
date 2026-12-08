import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['engine/test/**/*.spec.ts', 'client/test/**/*.spec.ts', 'packages/**/test/**/*.spec.ts'],
    environment: 'node',
    testTimeout: 20_000,
    reporters: ['default'],
  },
});
