import { defineConfig } from "vitest/config"

/**
 * The bot's network tests start a real server each, so they run one file at a
 * time, like the core's `.rede` batteries.
 */
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 120_000,
  },
})
