import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The label of a checkbox or a radio has a class that some stylesheet knows (1.4.22).
 *
 * A bare `label` is a field caption: a column, small, grey, in capitals. The Access
 * sheet of a private room used `checkbox-row`, which no stylesheet had, so each box
 * sat above its name, in capitals, and nothing failed.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..")

function files(folder: string, end: RegExp): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(folder, entry.name), end) : end.test(entry.name) ? [join(folder, entry.name)] : [],
  )
}

const css = files(SRC, /\.css$/).map((file) => readFileSync(file, "utf8")).join("\n")

describe("labels around a checkbox or a radio", () => {
  const labels = files(SRC, /(?<!\.test)\.tsx$/).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/<label\b(?:(?!<\/label>)[\s\S])*?type="(?:checkbox|radio)"/g)].map((found) => ({
      file: file.slice(SRC.length + 1),
      classes: /className="([^"]+)"/.exec(found[0].slice(0, found[0].indexOf("<input")))?.[1]?.split(" ") ?? [],
    })),
  )

  it("finds them", () => {
    expect(labels.length).toBeGreaterThan(5)
  })

  it("each has at least one class with a style", () => {
    const bare = labels.filter(({ classes }) => classes.length > 0 && !classes.some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(css)))
    expect(bare).toEqual([])
  })
})
