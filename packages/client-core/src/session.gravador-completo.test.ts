import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * Every in-memory list that `#drenarRegistos` writes into the vault is known to
 * the guards that decide whether a write is needed (D9 split, stage E2).
 *
 * The guards were two hand-written lists (`#rememberSeq`, `#flushAgora`), and
 * whoever added a list had to add it to both: a list that drops out of
 * a guard is a write skipped "because nothing is dirty", the silent loss of
 * September 2026. The split turns the guards into one registry; this test
 * holds the rule while code moves: a list of `PendingWrites` must be named by the
 * guards (or the registry), or be a declared RIDER with the list it rides on.
 *
 * Riders are filled only in the same step as another guarded list, so they
 * always reach the disk with it. Measured at 3d8e6b70.
 */
const RIDERS: Record<string, string> = {
  nicknames: "pushed with a message into history (#recordPayload)",
  successions: "pushed with a message into history (#recordPayload)",
  deletedPins: "pushed while a redact is recorded into history (#apagarFixada)",
  ownProfiles: "pushed with the profile payload that goes to directory",
}

const fonte = readFileSync(new URL("./session.ts", import.meta.url), "utf8")
const filas = readFileSync(new URL("./sessao/pendingWrites.ts", import.meta.url), "utf8")

/** The text of a method or field initializer of `Session`, from its declaration to the next member at the same indent. */
function bloco(inicio: RegExp): string {
  const m = inicio.exec(fonte)
  if (!m) return ""
  const resto = fonte.slice(m.index + m[0].length)
  const fim = /\n  (?:async |static |readonly |get |set )*#?[A-Za-z_$][\w$]*[(:= <]/.exec(resto)
  return m[0] + (fim ? resto.slice(0, fim.index) : resto)
}

describe("the write guards know every pending list", () => {
  it("each pending list is in both guards (or the registry), or is a declared rider", () => {
    const campos = [...new Set([...filas.matchAll(/^  ([A-Za-z]+): .*(?:\{|\[\] = \[\])$/gm)].map((m) => m[1]!))]
    expect(campos).toHaveLength(14)
    // A list outside `PendingWrites` would escape this test.
    expect(fonte).not.toMatch(/^  (?:readonly )?#pending[A-Z]/m)
    // The registry, once the seam of stage E2 makes the guards one (a field or a method of that name).
    const registo = bloco(/\n  (?:readonly )?#contribuintes\b/)
    const guardaDoFlush = registo || bloco(/\n  async #flushAgora\(/)
    const guardaDaAncora = registo || bloco(/\n  async #rememberSeq\(/)
    const emFalta: string[] = []
    for (const campo of campos) {
      if (RIDERS[campo]) continue
      const named = new RegExp(`this\\.#queued\\.${campo}\\b`)
      if (!named.test(guardaDoFlush) || !named.test(guardaDaAncora)) emFalta.push(campo)
    }
    expect(emFalta).toEqual([])
    for (const rider of Object.keys(RIDERS)) expect(campos, `${rider} still exists`).toContain(rider)
  })
})
