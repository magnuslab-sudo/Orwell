import { defineConfig } from "vitest/config"

/** The network test starts a real server, so files run one at a time, like apps/bot. */
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 120_000,
  },
})
