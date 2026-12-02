import { describe, expect, it } from "vitest"
import {
  aparelhoQueSai,
  aparelhosComSubstituicao,
  chaveDaPreferenciaDoAparelho,
  descreverNavegador,
  descreverPlataforma,
  diaDe,
  limparNomeDoAparelho,
  lerNomeDoAparelho,
  nomesDosAparelhos,
  recusaDaEscolha,
  type AparelhoCandidato,
} from "./aparelhos.js"
import { toBase64 } from "./canonical.js"
import { CHAVE_DE_PREFERENCIA } from "./estado.js"
import { ServerFrame } from "./wire.js"
import { PairPayload } from "./pair.js"

const chave = (n: number): string => toBase64(new Uint8Array(32).fill(n))
const A = chave(1)
const B = chave(2)
const C = chave(3)
const D = chave(4)

/** Day 20000 is 2024-10-04. */
const quatro = (dias: Partial<Record<string, number>>): AparelhoCandidato[] =>
  [A, B, C, D].map((deviceKey, i) => ({ deviceKey, addedAt: (19_000 + i) * 86_400, ultimoDia: dias[deviceKey] }))

describe("aparelhoQueSai", () => {
  it("proposes the least recently used device", () => {
    const escolha = aparelhoQueSai(quatro({ [A]: 20_010, [B]: 20_003, [C]: 20_012, [D]: 20_011 }), { comChave: new Set() })
    expect(escolha.proposto).toBe(B)
    expect(escolha.podemSair).toEqual([B, A, D, C])
  })

  it("falls back to the day the device was added, and breaks ties by addedAt then key", () => {
    const escolha = aparelhoQueSai(quatro({}), { comChave: new Set() })
    expect(escolha.proposto).toBe(A)
    const empate = aparelhoQueSai(
      [
        { deviceKey: D, addedAt: 100, ultimoDia: 5 },
        { deviceKey: C, addedAt: 100, ultimoDia: 5 },
      ],
      { comChave: new Set() },
    )
    expect(empate.proposto).toBe(C)
  })

  it("never proposes the acting device", () => {
    const escolha = aparelhoQueSai(quatro({ [A]: 1, [B]: 20_000, [C]: 20_000, [D]: 20_001 }), { actua: A, comChave: new Set([A]) })
    expect(escolha.proposto).toBe(B)
    expect(escolha.protegidos.get(A)).toBe("device-replace-self")
    expect(recusaDaEscolha(escolha, A, quatro({}))).toBe("device-replace-self")
  })

  it("never proposes the last device that holds the account key", () => {
    const escolha = aparelhoQueSai(quatro({ [C]: 1, [A]: 20_000, [B]: 20_000, [D]: 20_001 }), { comChave: new Set([C]) })
    expect(escolha.protegidos.get(C)).toBe("device-replace-last-key")
    expect(escolha.proposto).not.toBe(C)
    expect(recusaDaEscolha(escolha, C, quatro({}))).toBe("device-replace-last-key")
  })

  it("lets a key holder leave when another device that stays holds the key", () => {
    const escolha = aparelhoQueSai(quatro({ [C]: 1, [A]: 20_000, [B]: 20_000, [D]: 20_001 }), { comChave: new Set([C, D]) })
    expect(escolha.proposto).toBe(C)
    expect(escolha.protegidos.size).toBe(0)
  })

  it("returns no device when every device is protected", () => {
    const escolha = aparelhoQueSai([{ deviceKey: A, addedAt: 1 }], { actua: A, comChave: new Set([A]) })
    expect(escolha.proposto).toBeNull()
  })

  it("refuses a device that is not in the list", () => {
    const escolha = aparelhoQueSai(quatro({}), { comChave: new Set() })
    expect(recusaDaEscolha(escolha, chave(9), quatro({}))).toBe("device-replace-not-in-manifest")
    expect(recusaDaEscolha(escolha, B, quatro({}))).toBeNull()
  })
})

describe("aparelhosComSubstituicao", () => {
  it("removes the device that leaves and adds the new one last", () => {
    const existentes = [A, B, C, D].map((k, i) => ({ deviceKey: new Uint8Array(32).fill(i + 1), addedAt: i }))
    const lista = aparelhosComSubstituicao(existentes, new Uint8Array(32).fill(7), B, 99)
    expect(lista.map((d) => toBase64(d.deviceKey))).toEqual([A, C, D, chave(7)])
    expect(lista.at(-1)?.addedAt).toBe(99)
  })
})

describe("device names", () => {
  it("makes a valid preference key from the key digest, never the key", () => {
    const chaveDaPref = chaveDaPreferenciaDoAparelho(A)
    expect(chaveDaPref).toMatch(/^aparelho\.[a-z0-9]{16}$/)
    expect(CHAVE_DE_PREFERENCIA.test(chaveDaPref)).toBe(true)
    expect(chaveDaPref).not.toContain(A.slice(0, 8))
    expect(chaveDaPreferenciaDoAparelho(B)).not.toBe(chaveDaPref)
  })

  it("reads only names stored under their own key", () => {
    const valor = JSON.stringify({ chave: A, tipo: "iphone", cliente: "Safari", nome: "Work phone", visto: 20_000 })
    const nomes = nomesDosAparelhos({
      [chaveDaPreferenciaDoAparelho(A)]: valor,
      // The same value under B's key names the wrong device: dropped.
      [chaveDaPreferenciaDoAparelho(B)]: valor,
      "tema": "escuro",
      "aparelho.lixo": "{",
    })
    expect([...nomes.keys()]).toEqual([A])
    expect(nomes.get(A)?.nome).toBe("Work phone")
  })

  it("reads an unknown kind as other, and rejects broken values", () => {
    expect(lerNomeDoAparelho(JSON.stringify({ chave: A, tipo: "toaster", cliente: "X" }))?.tipo).toBe("outro")
    expect(lerNomeDoAparelho("not json")).toBeNull()
    expect(lerNomeDoAparelho(JSON.stringify({ tipo: "mac" }))).toBeNull()
    expect(lerNomeDoAparelho(undefined)).toBeNull()
  })

  it("cleans a typed name, and refuses an empty or long one", () => {
    expect(limparNomeDoAparelho("  Kitchen \n  iPad​ ")).toBe("Kitchen iPad")
    expect(() => limparNomeDoAparelho("   ")).toThrow("device-rename-invalid")
    expect(() => limparNomeDoAparelho("x".repeat(41))).toThrow("device-rename-invalid")
  })

  it("describes browsers and the desktop app", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    expect(descreverNavegador(iphone)).toEqual({ tipo: "iphone", cliente: "Safari" })
    const ipadDesktop = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15"
    expect(descreverNavegador(ipadDesktop, true)).toEqual({ tipo: "ipad", cliente: "Safari" })
    expect(descreverNavegador(ipadDesktop, false)).toEqual({ tipo: "mac", cliente: "Safari" })
    const windowsChrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    expect(descreverNavegador(windowsChrome)).toEqual({ tipo: "windows", cliente: "Chrome" })
    const androidFirefox = "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0"
    expect(descreverNavegador(androidFirefox)).toEqual({ tipo: "android", cliente: "Firefox" })
    const edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
    expect(descreverNavegador(edge).cliente).toBe("Edge")
    expect(descreverPlataforma("darwin")).toEqual({ tipo: "mac", cliente: "Orwell app" })
    expect(descreverPlataforma("win32").tipo).toBe("windows")
  })

  it("counts days in UTC", () => {
    expect(diaDe(Date.UTC(2024, 9, 4, 23, 59))).toBe(20_000)
    expect(diaDe(Date.UTC(2024, 9, 5, 0, 0))).toBe(20_001)
  })
})

describe("wire", () => {
  it("accepts manifest.result with and without lastSeen", () => {
    const sem = { t: "manifest.result", address: "@abc:orwell.pt", manifest: null }
    expect(ServerFrame.safeParse(sem).success).toBe(true)
    const com = { ...sem, lastSeen: [{ deviceKey: A, day: 20_000 }] }
    const lido = ServerFrame.safeParse(com)
    expect(lido.success).toBe(true)
    expect(lido.success && lido.data.t === "manifest.result" ? lido.data.lastSeen : null).toEqual([{ deviceKey: A, day: 20_000 }])
  })

  it("carries the replaced device in the pairing certificate, and drops a malformed one", () => {
    const base = { t: "certificado", address: "@abc:orwell.pt", accountKey: A, deviceCert: "x".repeat(86) }
    const com = PairPayload.parse({ ...base, substitui: { tipo: "ipad", cliente: "Safari", dia: 20_000 } })
    expect(com.t === "certificado" ? com.substitui : null).toEqual({ tipo: "ipad", cliente: "Safari", dia: 20_000 })
    const mal = PairPayload.parse({ ...base, substitui: { nome: "", dia: -1 } })
    expect(mal.t === "certificado" ? mal.substitui : "x").toBeUndefined()
  })
})
