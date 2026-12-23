import { readFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { errorCode } from "./error-code.js"

/**
 * What a log line says about a failure: its code, never its message. A file
 * system message carries the path, and the paths of the reports folder carry the
 * start of an account address.
 */
describe("errorCode", () => {
  it("is the system code of a file error, without the path", async () => {
    const error = await readFile("/nonexistent/denuncias/caixa/a1b2c3d4e5f60718293a4b5c6d7e8f90/x.json").catch((e: unknown) => e)
    expect((error as Error).message).toContain("/caixa/")
    expect(errorCode(error)).toBe("ENOENT")
  })

  it("is the name of an error with no code, and never its text", () => {
    expect(errorCode(new TypeError("secret text with @account:server"))).toBe("TypeError")
    expect(errorCode(new Error("x"))).toBe("Error")
  })

  it("is a fixed word for anything that is not an error", () => {
    expect(errorCode("text with /caixa/abc")).toBe("unknown")
    expect(errorCode(undefined)).toBe("unknown")
    expect(errorCode({ code: "/caixa/abc def" })).toBe("unknown")
  })

  it("the reports, the bug reports and the proof log the code only", () => {
    for (const file of ["denuncia.ts", "bugs.ts", "denuncia-prova.ts"]) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8")
      const logLines = source.split("\n").filter((line) => /process\.stderr\.write|console\.error/.test(line))
      expect(logLines.length, file).toBeGreaterThan(0)
      for (const line of logLines) expect(line, file).not.toMatch(/\.message|\?\? erro\b/)
    }
  })
})
