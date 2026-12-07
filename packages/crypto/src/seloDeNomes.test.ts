import { describe, expect, it } from "vitest"
import { abrirNomes, novoParDoPedidoDeNomes, selarNomes } from "./seloDeNomes.js"

/** The seal on relayed names (1.4.5): only the one-time key opens it, only for its room. */
describe("the seal on relayed names", () => {
  const texto = new TextEncoder().encode('[{"nome":"Ana"}]')

  it("opens with the request's key and room, and not with another key, room or a changed byte", () => {
    const par = novoParDoPedidoDeNomes()
    const selado = selarNomes(par.publica, "!orwell:x", texto)
    expect(new TextDecoder().decode(abrirNomes(par, "!orwell:x", selado) ?? new Uint8Array())).toBe('[{"nome":"Ana"}]')
    expect(abrirNomes(novoParDoPedidoDeNomes(), "!orwell:x", selado)).toBeNull()
    expect(abrirNomes(par, "!outra:x", selado)).toBeNull()
    const mudado = selado.slice()
    mudado[mudado.length - 1] = (mudado[mudado.length - 1] ?? 0) ^ 1
    expect(abrirNomes(par, "!orwell:x", mudado)).toBeNull()
    expect(abrirNomes(par, "!orwell:x", new Uint8Array(10))).toBeNull()
  })

  it("two answers to one request never share a key or a nonce, and the name is not in the bytes", () => {
    const par = novoParDoPedidoDeNomes()
    const a = selarNomes(par.publica, "!orwell:x", texto)
    const b = selarNomes(par.publica, "!orwell:x", texto)
    expect(Buffer.from(a.subarray(0, 56)).equals(Buffer.from(b.subarray(0, 56)))).toBe(false)
    expect(Buffer.from(a).toString("latin1")).not.toContain("Ana")
  })

  it("refuses a request key that is not 32 bytes, or of low order", () => {
    expect(() => selarNomes(new Uint8Array(31), "!orwell:x", texto)).toThrow()
    expect(() => selarNomes(new Uint8Array(32), "!orwell:x", texto)).toThrow()
  })
})
