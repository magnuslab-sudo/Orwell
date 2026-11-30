import type { Payload } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  type ContaDeTeste,
  levantarServidor,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Catching up in a busy room (catch-up-fast, 25/11/2026).
 *
 * Someone away for half a day waited ~15 minutes on "Catching up on this
 * conversation…" in the common room, with the lines coming in one by one. The
 * catch-up itself is not that slow: 4,283 events in a 402-leaf room took 4.4 s
 * in Chromium at CPU 4x (`scripts/catchup-large-room-run.mjs`). What was slow is
 * what the room says DURING it: those frames wait at the gate, and each one
 * drained after the catch-up wrote the whole vault, 168 ms a frame against 3 ms
 * for the same frame live. A room that talks faster than that never drains.
 *
 * Here Bruno comes back to a backlog while three people keep talking, and the
 * drain must neither write once per frame nor lose a line.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

const texto = (body: string): Payload =>
  ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], mentions: [], links: [] }) as Payload

describe("catching up in a busy room", () => {
  it("what the room says during the catch-up drains without a vault write per line, and nothing is lost", async () => {
    const contas = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dina"])
    abertas.push(...contas)
    const [ana, bruno, carla, dina] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [bruno, carla, dina])
    const quem = [ana, carla, dina]
    await new Promise((resolve) => setTimeout(resolve, 2_000))

    // Bruno goes away, and the room keeps talking: 1,150 lines, so the last page is not full.
    bruno.session.disconnect()
    for (let lote = 0; lote < 46; lote++) {
      const dizer = quem[lote % 3] as ContaDeTeste
      await dizer.session.sendBatch(canal, Array.from({ length: 25 }, (_, i) => texto(`away ${lote * 25 + i + 1}`)))
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))

    const vistas = new Set<string>()
    const aoVivo: Promise<void>[] = []
    /*
      The room talks while Bruno reads his last page: 120 lines, one frame each, at
      once. The server already answered that page, so these wait at the gate and
      drain when the catch-up ends.
    */
    bruno.session.on("message", (m) => {
      if (m.channel !== canal || m.payload.t !== "message") return
      vistas.add(String(m.payload.body))
      // Into the last page: the room starts talking, and from here this device is a
      // slow one, 3 ms of work per line, so what is said lands behind the gate.
      if (aoVivo.length === 0 && vistas.size >= 1_010) {
        for (let i = 0; i < 120; i++) aoVivo.push((quem[i % 3] as ContaDeTeste).session.send(canal, texto(`live ${i + 1}`)))
      }
      if (aoVivo.length > 0 && vistas.size < 1_150) {
        const ate3 = performance.now() + 3
        while (performance.now() < ate3) {
          // a phone's work on one line
        }
      }
    })
    // A vault write takes 250 ms, as on a phone with a large vault.
    const escrever = bruno.backend.write.bind(bruno.backend)
    bruno.backend.write = async (bytes: Uint8Array): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, 250))
      return escrever(bytes)
    }
    const custo: Record<string, { ms: number; n: number }> = {}
    ;(globalThis as { __orwellCatchUpCost?: unknown }).__orwellCatchUpCost = custo
    const escritasAntes = bruno.backend.escritas
    const t0 = Date.now()
    void bruno.session.connect()
    await ate(() => aoVivo.length === 120, "the room talks at the end of the catch-up", 60_000)
    await Promise.all(aoVivo)

    await ate(() => vistas.has("live 120") && vistas.size >= 1_270 && !bruno.session.aRecuperar(canal), "Bruno has every line", 60_000)
    const legivelEm = Date.now() - t0
    await bruno.session.flush()
    const escritas = bruno.backend.escritas - escritasAntes
    delete (globalThis as { __orwellCatchUpCost?: unknown }).__orwellCatchUpCost
    console.log(`busy-room catch-up: 1,270 lines readable in ${legivelEm} ms, ${escritas} vault writes, held ${custo["retained"]?.n ?? 0}, drained ${custo["drain.frame"]?.n ?? 0} at ${((custo["drain.frame"]?.ms ?? 0) / (custo["drain.frame"]?.n || 1)).toFixed(1)} ms each`)

    // Every line reached the screen. The vault keeps only the newest of a
    // channel's history, so the newest are what it is checked for.
    for (let i = 1; i <= 1_150; i++) expect(vistas.has(`away ${i}`)).toBe(true)
    for (let i = 1; i <= 120; i++) expect(vistas.has(`live ${i}`)).toBe(true)
    const lidas = new Set((bruno.vault.contents.history[canal] ?? []).map((e) => String(e.payload.body)))
    for (let i = 1; i <= 120; i++) expect(lidas.has(`live ${i}`)).toBe(true)
    const ultimo = Math.max(...(bruno.vault.contents.history[canal] ?? []).map((e) => e.seq))
    expect(bruno.vault.contents.lastSeq[canal]).toBeGreaterThanOrEqual(ultimo)
    // A handful of writes for the connection, the catch-up and the drain. One per
    // held line before this: as many writes as lines the room said meanwhile.
    expect(escritas).toBeLessThanOrEqual(15)
    // And the newest line is readable in seconds. Before: 124 writes, 33.9 s, with
    // the 120 held lines entering one by one at 269 ms each.
    expect(legivelEm).toBeLessThan(15_000)
  }, 180_000)
})
