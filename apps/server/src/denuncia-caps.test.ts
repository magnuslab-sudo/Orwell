import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { assinarPedido } from "@enclave/client-core"
import { generateIdentity, parseServerName, ROTAS_DA_DENUNCIA, type AccountIdentity, type ItemDaCaixa } from "@enclave/protocol"
import { buildServer, type Enclave } from "./app.js"
import type { ServerConfig } from "./config.js"
import {
  ArquivoDeDenuncias,
  CaixaDeEntrega,
  COPIES_PER_INBOX_MAX,
  INBOX_FILES_READ_MAX,
  REPORTS_IN_FOLDER_MAX,
  type DenunciaGuardada,
  type Fila,
} from "./denuncia.js"

/**
 * The reports folder and the delivery inboxes have ceilings, and the server reads
 * them one file at a time.
 *
 * Before 1.4.16.1 an open report was never deleted and nothing capped the folder,
 * and every accepted report read and parsed EVERY report into one array (also at
 * start). With a few GB of reports the server ran out of memory and did not start
 * again until somebody deleted files by hand.
 */

const SERVER = "localhost:8992"

function stored(reported: string, change: Partial<DenunciaGuardada> = {}): Omit<DenunciaGuardada, "numero"> {
  return {
    v: 1,
    recebida: new Date(0).toISOString(),
    denunciante: `@ana:${SERVER}`,
    prioridade: "normal",
    art18: false,
    estado: "aberta",
    verificacao: { geral: "nao-verificada", itens: [] },
    corpo: {
      v: 1,
      motivo: 3,
      nota: "x",
      boaFe: true,
      canal: `#space:${SERVER}`,
      sala: "general",
      denunciado: reported,
      alvo: { tipo: "mensagem", id: "m-1" },
      itens: [],
      denunciada: -1,
      versao: "1.4.16",
      fundador: null,
    } as DenunciaGuardada["corpo"],
    ...change,
  }
}

describe("the reports folder", () => {
  let dir = ""
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "enclave-report-caps-"))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  const queue = (): Fila => JSON.parse(readFileSync(join(dir, "fila.json"), "utf8")) as Fila

  it("refuses a new report at the ceiling of files, and takes one again when a file leaves", async () => {
    const archive = new ArquivoDeDenuncias(dir, { maxReports: 3 })
    for (let i = 0; i < 3; i++) expect(await archive.guardarSeCouber(stored(`@b${i}:${SERVER}`))).not.toBeNull()
    expect(await archive.guardarSeCouber(stored(`@late:${SERVER}`))).toBeNull()
    expect(readdirSync(dir).filter((name) => /^\d+\.json$/.test(name))).toHaveLength(3)
    rmSync(join(dir, "2.json"))
    expect((await archive.guardarSeCouber(stored(`@late:${SERVER}`)))?.numero).toBe(4)
  })

  it("refuses a new report at the ceiling of bytes", async () => {
    const archive = new ArquivoDeDenuncias(dir, { maxBytes: 15_000 })
    const big = stored(`@b:${SERVER}`, { corpo: { ...stored("x").corpo, nota: "n".repeat(9_000) } })
    expect(await archive.guardarSeCouber(big)).not.toBeNull()
    expect(await archive.guardarSeCouber(big)).not.toBeNull()
    expect(await archive.guardarSeCouber(big)).toBeNull()
  })

  it("writes the queue from a small index: a report that did not change is not read again", async () => {
    const archive = new ArquivoDeDenuncias(dir)
    for (let i = 0; i < 30; i++) await archive.guardar(stored(`@b${i}:${SERVER}`, { prioridade: i === 7 ? "alta" : "normal" }))
    await archive.escreverFila()
    expect(queue().abertas).toHaveLength(30)
    expect(queue().abertas[0]?.numero).toBe(8)
    const readSoFar = archive.filesRead
    expect(readSoFar).toBeLessThanOrEqual(30)

    await archive.escreverFila()
    expect(archive.filesRead).toBe(readSoFar)

    // The operator's script closes one report by rewriting its file, and deletes another.
    const five = JSON.parse(readFileSync(join(dir, "5.json"), "utf8")) as DenunciaGuardada
    writeFileSync(join(dir, "5.json"), JSON.stringify({ ...five, estado: "fechada", fechada: new Date().toISOString(), decisao: "sem-accao" }, null, 2))
    rmSync(join(dir, "6.json"))
    await archive.escreverFila()
    expect(archive.filesRead).toBe(readSoFar + 1)
    expect(queue().abertas.map((open) => open.numero)).not.toContain(5)
    expect(queue().abertas.map((open) => open.numero)).not.toContain(6)
    expect(queue().abertas).toHaveLength(28)
  })

  it("sees a rewrite that keeps the size, by its modification time", async () => {
    const archive = new ArquivoDeDenuncias(dir)
    await archive.guardar(stored(`@b:${SERVER}`))
    await archive.escreverFila()
    expect(queue().abertas[0]?.prioridade).toBe("normal")
    const text = readFileSync(join(dir, "1.json"), "utf8").replace('"normal"', '"alta"  ')
    writeFileSync(join(dir, "1.json"), text)
    utimesSync(join(dir, "1.json"), new Date(), new Date(Date.now() + 5_000))
    await archive.escreverFila()
    expect(queue().abertas[0]?.prioridade).toBe("alta")
  })

  it("the sweep reads the index too, and still deletes only what is closed for more than the days", async () => {
    const archive = new ArquivoDeDenuncias(dir)
    const now = Date.UTC(2027, 5, 1)
    const ago = (days: number): string => new Date(now - days * 86_400_000).toISOString()
    await archive.guardar(stored(`@b:${SERVER}`, { recebida: ago(400) }))
    await archive.guardar(stored(`@b:${SERVER}`, { recebida: ago(200), estado: "fechada", fechada: ago(91), decisao: "sem-accao" }))
    await archive.guardar(stored(`@b:${SERVER}`, { recebida: ago(30), estado: "fechada", fechada: ago(10), decisao: "sem-accao" }))
    await archive.escreverFila()
    const readSoFar = archive.filesRead
    expect(await archive.varrer(now, 90)).toBe(1)
    expect(archive.filesRead).toBe(readSoFar)
    expect(readdirSync(dir).filter((name) => /^\d+\.json$/.test(name)).sort()).toEqual(["1.json", "3.json"])
  })
})

describe("a delivery inbox", () => {
  let dir = ""
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "enclave-inbox-caps-"))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  const founder = `@founder:${SERVER}`
  const copy = (id: string): ItemDaCaixa => ({ tipo: "copia", id, canal: "x", copia: { v: 1, e: "A".repeat(43), n: "A".repeat(32), c: "C".repeat(300) } })
  const decision = (n: number): ItemDaCaixa => ({ tipo: "decisao", id: `d-${n}`, denuncia: n, decisao: "sem-accao", canal: "x", dia: "2026-12-23" })

  it("holds at most the ceiling of copies; a decision still enters a full inbox", async () => {
    const inbox = new CaixaDeEntrega(dir, { maxCopies: 3 })
    for (let i = 0; i < 3; i++) expect(await inbox.depositar(founder, copy(`c${i}`), 1_000)).toBe(true)
    expect(await inbox.depositar(founder, copy("c9"), 1_000)).toBe(false)
    // The same id again is the same item, not one more.
    expect(await inbox.depositar(founder, copy("c1"), 1_000)).toBe(true)
    expect(await inbox.depositar(founder, decision(7), 1_000)).toBe(true)
    expect((await inbox.levantar(founder, [], 2_000)).map((item) => item.id).sort()).toEqual(["c0", "c1", "c2", "d-7"])
  })

  it("holds at most the ceiling of bytes", async () => {
    const inbox = new CaixaDeEntrega(dir, { maxBytes: 1_500 })
    expect(await inbox.depositar(founder, copy("c0"), 1_000)).toBe(true)
    expect(await inbox.depositar(founder, copy("c1"), 1_000)).toBe(true)
    expect(await inbox.depositar(founder, copy("c2"), 1_000)).toBe(true)
    // A little over 500 bytes each: the third still starts under the ceiling, the fourth does not.
    expect(await inbox.depositar(founder, copy("c3"), 1_000)).toBe(false)
  })

  it("a request reads a bounded number of files, decisions first, whatever the inbox holds", async () => {
    const inbox = new CaixaDeEntrega(dir, { maxCopies: 10_000 })
    const total = INBOX_FILES_READ_MAX + 150
    for (let i = 0; i < total; i++) await inbox.depositar(founder, copy(`c${String(i).padStart(5, "0")}`), 1_000)
    await inbox.depositar(founder, decision(3), 1_000)
    const before = inbox.filesRead
    const items = await inbox.levantar(founder, [], 2_000)
    expect(items).toHaveLength(50)
    expect(items.some((item) => item.id === "d-3")).toBe(true)
    expect(inbox.filesRead - before).toBeLessThanOrEqual(INBOX_FILES_READ_MAX)
    // What was stored leaves, and the rest comes on the next requests.
    const next = await inbox.levantar(founder, items.map((item) => item.id), 2_000)
    expect(next).toHaveLength(50)
    expect(next.some((item) => items.some((first) => first.id === item.id))).toBe(false)
  })

  it("the ceilings are the ones the route uses", () => {
    expect(COPIES_PER_INBOX_MAX).toBe(200)
    expect(REPORTS_IN_FOLDER_MAX).toBe(2_000)
  })
})

describe("POST /_enclave/denuncia with the folder at its ceiling", () => {
  let enclave: Enclave
  let dataDir = ""
  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), "enclave-report-route-caps-"))
    const config: ServerConfig = {
      serverName: parseServerName(SERVER),
      bindHost: "127.0.0.1",
      bindPort: 0,
      dataDir,
      databasePath: join(dataDir, "test.sqlite"),
      sfuPort: 0,
      sfuAnnouncedIp: "",
      retentionDays: 30,
      allowlist: [],
      turnUrls: [],
      turnSecret: "",
      turnTtl: 600,
      communityMode: false,
      commonRoom: "",
    }
    enclave = await buildServer(config)
  }, 30_000)
  afterAll(async () => {
    await enclave?.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it("answers 507 and stores nothing", async () => {
    const folder = join(dataDir, "denuncias")
    mkdirSync(folder, { recursive: true })
    const one = JSON.stringify({ ...stored(`@b:${SERVER}`), numero: 0 })
    for (let n = 1; n <= REPORTS_IN_FOLDER_MAX; n++) writeFileSync(join(folder, `${n}.json`), one.replace('"numero":0', `"numero":${n}`))
    const reporter: AccountIdentity = generateIdentity(parseServerName(SERVER))
    enclave.store.registerOrVerifyAccount(reporter.address, reporter.signingPublicKey)
    const body = {
      v: 1,
      motivo: 3,
      nota: "Repeated insults.",
      boaFe: true,
      canal: `#space:${SERVER}`,
      sala: "general",
      denunciado: `@b:${SERVER}`,
      alvo: { tipo: "mensagem", id: "m-1" },
      itens: [{ s: 1, a: `@b:${SERVER}`, p: { t: "text" } }],
      denunciada: 0,
      versao: "1.4.16",
      fundador: null,
      copia: null,
    }
    const reply = await enclave.app.inject({
      method: "POST",
      url: ROTAS_DA_DENUNCIA.enviar,
      payload: assinarPedido(reporter, ROTAS_DA_DENUNCIA.enviar, body) as object,
      remoteAddress: "198.51.100.77",
    })
    expect(reply.statusCode).toBe(507)
    expect(reply.json()).toEqual({ error: "report-queue-full" })
    expect(readdirSync(folder).filter((name) => /^\d+\.json$/.test(name))).toHaveLength(REPORTS_IN_FOLDER_MAX)
  }, 60_000)
})
