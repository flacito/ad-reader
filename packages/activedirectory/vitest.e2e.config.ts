import { defineConfig } from 'vitest/config'

/**
 * Live end-to-end suite, kept separate from the default run.
 *
 * `npm test` must stay hermetic and fast; these tests need a real directory
 * on the network and are run explicitly via `npm run test:e2e`.
 */
export default defineConfig({
  test: {
    include: ['test-e2e/**/*.e2e.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Shared directory state; running files in parallel makes failures
    // non-deterministic for no gain at this size.
    fileParallelism: false,
  },
})
