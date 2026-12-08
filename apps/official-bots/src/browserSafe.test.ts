import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * "Run on this device" runs these plugins inside the app (web and desktop).
 * So nothing that `index.ts` reaches may import Node, or use `Buffer`. The
 * Node parts of the hosted runtime live behind `node.ts`.
 */
const HERE = dirname(fileURLToPath(import.meta.url))

function reached(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  const source = readFileSync(join(HERE, file), "utf8")
  for (const [, local] of source.matchAll(/from "\.\/([A-Za-z]+)\.js"/g)) reached(`${local}.ts`, seen)
  return seen
}

describe("the browser-safe entry", () => {
  it("reaches no Node module and no Buffer", () => {
    const files = [...reached("index.ts")]
    expect(files).toContain("session.ts")
    for (const file of files) {
      const source = readFileSync(join(HERE, file), "utf8")
      expect(source, file).not.toMatch(/from "node:/)
      expect(source, file).not.toMatch(/\bBuffer\./)
    }
    expect(files).not.toContain("githubWebhook.ts")
    expect(files).not.toContain("fileStore.ts")
  })
})
