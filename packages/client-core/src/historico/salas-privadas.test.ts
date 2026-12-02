import { describe, expect, it } from "vitest"
import { newVaultContents, type StoredChatMessage } from "../vault.js"
import { inventarioDe } from "./conteudo.js"

/**
 * Private rooms (1.4.0) in the history between an account's devices: a child
 * group never appears in the inventory sent to a sibling that cannot be seated in
 * it (an older version). Other channels go as always.
 */

const mensagem = (seq: number): StoredChatMessage => ({
  seq,
  sender: "@a:x",
  at: 1_000 + seq,
  payload: { t: "message", id: `m${seq}`, sentAt: 1_000 + seq, body: "x", attachments: [], mentions: [] },
})

describe("o histórico de uma sala privada entre aparelhos", () => {
  it("fica fora do inventário para um irmão antigo, e entra para um irmão 1.4.0", () => {
    const c = newVaultContents()
    c.history["!pai"] = [mensagem(1)]
    c.history["!filho"] = [mensagem(1), mensagem(2)]
    const base = { canalDaConta: "!conta", temGrupo: () => true, lugar: () => undefined }
    const paraAntigo = inventarioDe(c, { ...base, foraDoIrmao: (canal) => canal === "!filho" })
    expect(paraAntigo.canais.map((canal) => canal.c)).toEqual(["!pai"])
    const paraNovo = inventarioDe(c, { ...base, foraDoIrmao: () => false })
    expect(paraNovo.canais.map((canal) => canal.c).sort()).toEqual(["!filho", "!pai"])
    expect(inventarioDe(c, base).canais.length).toBe(2)
  })
})
