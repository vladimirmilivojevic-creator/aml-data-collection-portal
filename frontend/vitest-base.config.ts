import { defineConfig } from 'vitest/config';

// Merged by the Angular unit-test builder. Two workers keep small CI runners and laptops responsive.
export default defineConfig({
  test: {
    maxWorkers: 2,
    teardownTimeout: 10_000,
  },
});
