import { beforeEach, describe, expect, it } from "vitest"
import {
  DIAGNOSTIC_CAP,
  appendDiagnostic,
  clearDiagnostics,
  diagnosticsSnapshot,
  formatDiagnostics,
  recordDiagnostic,
  shortActor,
  shortChannel,
  type DiagnosticEntry,
} from "./diagnostics.js"

beforeEach(clearDiagnostics)

describe("appendDiagnostic", () => {
  it("guarda os mais recentes e deita fora os antigos", () => {
    let list: DiagnosticEntry[] = []
    for (let index = 0; index < DIAGNOSTIC_CAP + 25; index++) {
      list = appendDiagnostic(list, { at: index, kind: "message" })
    }
    expect(list).toHaveLength(DIAGNOSTIC_CAP)
    expect(list[0]?.at).toBe(25)
    expect(list[list.length - 1]?.at).toBe(DIAGNOSTIC_CAP + 24)
  })
})

describe("encurtar", () => {
  it("um canal fica pelo nome, sem servidor", () => {
    expect(shortChannel("!geral:orwell.pt")).toBe("geral")
    expect(shortChannel("!abcdefghijklmnopqrstuvwxyz234567abcdefgh:orwell.pt")).toBe("abcdefghijklmnopqrstuvwxyz234567abcdefgh")
  })

  it("um endereço fica pelo princípio", () => {
    expect(shortActor("@k4x7m2pq8rtv3wyz5abc6def7g:orwell.pt")).toBe("@k4x7m2p…")
  })
})

describe("recordDiagnostic", () => {
  it("regista metadados e encurta o canal", () => {
    recordDiagnostic({ kind: "status", code: "channel-joined", channel: "!geral:orwell.pt", outcome: "log" })
    const [entry] = diagnosticsSnapshot()
    expect(entry?.channel).toBe("geral")
    expect(entry?.code).toBe("channel-joined")
    expect(entry?.at).toBeGreaterThan(0)
  })

  it("o instantâneo é uma cópia: ninguém edita o registo por acidente", () => {
    recordDiagnostic({ kind: "epoch", channel: "!a:b" })
    const snapshot = diagnosticsSnapshot()
    snapshot.push({ at: 0, kind: "message" })
    expect(diagnosticsSnapshot()).toHaveLength(1)
  })
})

describe("formatDiagnostics", () => {
  it("produz texto colável, com cabeçalho que diz o que é", () => {
    const text = formatDiagnostics(
      [
        { at: new Date(2026, 0, 1, 9, 5, 3, 7).getTime(), kind: "connection", code: "online" },
        { at: new Date(2026, 0, 1, 9, 5, 4, 0).getTime(), kind: "status", code: "welcome-dead", channel: "feed-b", outcome: "log" },
      ],
      { note: "só metadados", address: "@k4x7m2pq8rtv:orwell.pt", connection: "online", channels: 12 },
    )

    expect(text).toContain("Orwell: registo de diagnóstico")
    expect(text).toContain("só metadados")
    expect(text).toContain("conta: @k4x7m2p…")
    expect(text).toContain("comunidades: 12")
    expect(text).toContain("09:05:03.007  connection  online")
    expect(text).toContain("#feed-b  welcome-dead  →log")
  })

  it("nunca leva conteúdo de mensagens: só o tipo do payload", () => {
    // The shell records `payload.t`, never `payload.body` — the guarantee the
    // settings copy makes to the person pressing the button.
    recordDiagnostic({ kind: "message", channel: "!geral:x", code: "message" })
    const text = formatDiagnostics(diagnosticsSnapshot(), { note: "n" })
    expect(text).toContain("message  #geral  message")
    expect(text).not.toContain("body")
  })
})

describe("the log that leaves with a report names nobody else (R1-28)", () => {
  const ANA = "@k4x7m2pq8rtvw3yz5abc6def7ghj8kmn:orwell.pt"
  const BRUNO = "@zz9y8x7w6v5u4t3s2r1q0ponmlkjihgf:outro.example:8448"
  const CANAL = "!p4ubja2b6c92mm3ve3wibw25wk5p36962eyk9rws:orwell.pt"

  it("an address in a detail is cut to its first characters, with no server", () => {
    clearDiagnostics()
    recordDiagnostic({ kind: "status", code: "member-joined", detail: `${ANA} entrou por convite` })
    recordDiagnostic({ kind: "status", code: "call", detail: `peer ${BRUNO}: ice failed (${ANA})` })
    const texto = formatDiagnostics(diagnosticsSnapshot(), { note: "nota" })
    expect(texto).not.toContain(ANA)
    expect(texto).not.toContain(BRUNO)
    expect(texto).not.toContain("orwell.pt")
    expect(texto).not.toContain("outro.example")
    expect(texto).toContain("@k4x7m2p… entrou por convite")
    expect(texto).toContain("peer @zz9y8x7…: ice failed (@k4x7m2p…)")
  })

  it("a channel address in a detail is cut the same way", () => {
    clearDiagnostics()
    recordDiagnostic({ kind: "status", detail: `${CANAL}: o servidor recusou uma mensagem` })
    const texto = formatDiagnostics(diagnosticsSnapshot(), { note: "nota" })
    expect(texto).not.toContain(CANAL)
    expect(texto).toContain("!p4ubja2…: o servidor recusou uma mensagem")
  })

  it("the name of a deleted channel is not kept", () => {
    clearDiagnostics()
    recordDiagnostic({ kind: "status", code: "channel-deleted", detail: "channel-deleted: Reunião da Direcção" })
    const texto = formatDiagnostics(diagnosticsSnapshot(), { note: "nota" })
    expect(texto).not.toContain("Reunião")
    expect(texto).toContain("channel-deleted")
  })

  it("a detail with no address stays as it is", () => {
    clearDiagnostics()
    recordDiagnostic({ kind: "connection", detail: "online depois de 3 tentativas, 12:30" })
    expect(diagnosticsSnapshot()[0]!.detail).toBe("online depois de 3 tentativas, 12:30")
  })
})
