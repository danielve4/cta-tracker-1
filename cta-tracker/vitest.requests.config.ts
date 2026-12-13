import { defineConfig } from 'vitest/config';

// The request count (scripts/request-count/): screens built with Angular's real injector and a
// counting HTTP backend, run on a faked clock. Run by hand with `npm run requests:count`; it is not
// part of `npm test`, which stays Angular-free.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/request-count/**/*.test.ts'],
    testTimeout: 120_000
  }
});
