import { mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AvisoDeSuspensao } from "@enclave/protocol"
import { afterEach, describe, expect, it } from "vitest"
import { ArquivoDeDenuncias, nomeDoFicheiroDaConta } from "./denuncia.js"

/** Review requests and suspension notices go 90 days after the case is over, like the reports (R1-53). */

const DAY = 86_400_000
const now = Date.parse("2026-12-27T12:00:00Z")
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
let folder = ""
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const notice = (endereco: string, ate: string | null, decisao: "pendente" | "mantida" | "levantada"): AvisoDeSuspensao => ({
  v: 1, endereco, motivo: 1, medida: "suspensao-da-conta", desde: "2026-01-01", ate, ambito: "x", factos: "x", origem: "operador", semMeiosAutomaticos: true, norma: "x",
  revisao: { pedida: null, decisao, nota: "" },
})

describe("the sweep of review requests and notices", () => {
  it("drops what ended over 90 days ago, and keeps what is in force, recent or unreadable", async () => {
    folder = mkdtempSync(join(tmpdir(), "enclave-reports-"))
    const archive = new ArquivoDeDenuncias(folder)
    const noticePath = (who: string): string => join(folder, "suspensoes", `${nomeDoFicheiroDaConta(who)}.json`)
    const lastWritten = (who: string, ms: number): void => utimesSync(noticePath(who), ms / 1000, ms / 1000)
    const [ended, recent, lifted, liftedRecently, forEver] = ["@ended:x", "@recent:x", "@lifted:x", "@lifted2:x", "@forever:x"] as const
    await archive.escreverAviso(ended, notice(ended, day(now - 91 * DAY - DAY), "mantida"))
    await archive.escreverAviso(recent, notice(recent, day(now - 89 * DAY), "mantida"))
    await archive.escreverAviso(lifted, notice(lifted, null, "levantada"))
    await archive.escreverAviso(liftedRecently, notice(liftedRecently, null, "levantada"))
    await archive.escreverAviso(forEver, notice(forEver, null, "pendente"))
    // Old requests: pending on a suspension that ended, pending on one in force, and decided.
    await archive.guardarRevisao(ended, "note", now - 100 * DAY)
    await archive.guardarRevisao(forEver, "note", now - 100 * DAY)
    await archive.guardarRevisao(forEver, "decided", now - 101 * DAY)
    const decided = join(folder, "revisoes", `${nomeDoFicheiroDaConta(forEver)}-${now - 101 * DAY}.json`)
    await writeFile(decided, JSON.stringify({ ...JSON.parse(await readFile(decided, "utf8")), decidida: new Date(now - 95 * DAY).toISOString(), decisao: "mantida" }))
    await writeFile(join(folder, "suspensoes", `${"0".repeat(32)}.json`), "{broken")
    for (const who of [ended, recent, lifted, forEver]) lastWritten(who, now - 95 * DAY)
    lastWritten(liftedRecently, now - 10 * DAY)

    await archive.varrer(now, 90)
    expect(readdirSync(join(folder, "suspensoes")).sort()).toEqual([...[recent, liftedRecently, forEver].map((who) => `${nomeDoFicheiroDaConta(who)}.json`), `${"0".repeat(32)}.json`].sort())
    expect(JSON.parse(await readFile(join(folder, "fila.json"), "utf8"))).toMatchObject({ revisoesPendentes: 1 })
    expect(readdirSync(join(folder, "revisoes"))).toEqual([`${nomeDoFicheiroDaConta(forEver)}-${now - 100 * DAY}.json`])
  })
})
