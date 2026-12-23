import { defineConfig } from 'vitest/config';

// The run takes its store and its CTA calls as parameters, so it runs on plain Node with no
// Workers runtime emulation.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts']
  }
});
