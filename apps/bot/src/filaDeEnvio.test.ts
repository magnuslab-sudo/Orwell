import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ErroDoBot } from "./erros.js"
import { FilaDeEnvio, esperaPedidaPeloServidor } from "./filaDeEnvio.js"

/** The send queue: one at a time, in order, with back-off, bounded. */

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe("the send queue", () => {
  it("sends in order, one at a time", async () => {
    const enviados: string[] = []
    let emCurso = 0
    let maximo = 0
    const fila = new FilaDeEnvio<string>({
      enviar: async (item) => {
        emCurso += 1
        maximo = Math.max(maximo, emCurso)
        await new Promise((resolve) => setTimeout(resolve, 10))
        enviados.push(item)
        emCurso -= 1
      },
      registar: () => {},
    })
    fila.por("a", "a")
    fila.por("b", "b")
    fila.por("c", "c")
    await passar(100)
    expect(enviados).toEqual(["a", "b", "c"])
    expect(maximo).toBe(1)
    expect(fila.tamanho).toBe(0)
  })

  it("a failure waits and retries, growing the wait, and keeps the order", async () => {
    const tentativas: number[] = []
    let falhas = 2
    const enviados: string[] = []
    const fila = new FilaDeEnvio<string>({
      enviar: async (item) => {
        tentativas.push(Date.now())
        if (item === "a" && falhas-- > 0) throw new Error("no connection to the server")
        enviados.push(item)
      },
      esperaMinimaMs: 1_000,
      registar: () => {},
    })
    fila.por("a", "a")
    fila.por("b", "b")
    await passar(0)
    expect(enviados).toEqual([])
    await passar(1_000)
    expect(enviados).toEqual([])
    await passar(2_000)
    expect(enviados).toEqual(["a", "b"])
    expect(tentativas[1]! - tentativas[0]!).toBe(1_000)
    expect(tentativas[2]! - tentativas[1]!).toBe(2_000)
  })

  it("a rate refusal waits at least what the server asked", async () => {
    let primeira = true
    const enviados: string[] = []
    const fila = new FilaDeEnvio<string>({
      enviar: async (item) => {
        if (primeira) {
          primeira = false
          throw new Error("more than 60 large sends per minute; this one was not stored (retry in 7000 ms)")
        }
        enviados.push(item)
      },
      esperaMinimaMs: 1_000,
      registar: () => {},
    })
    fila.por("a", "a")
    await passar(6_900)
    expect(enviados).toEqual([])
    await passar(200)
    expect(enviados).toEqual(["a"])
  })

  it("a refusal that will not change drops the item and goes on", async () => {
    const enviados: string[] = []
    const registo: string[] = []
    const fila = new FilaDeEnvio<string>({
      enviar: async (item) => {
        if (item === "a") throw new Error("you may not write in this room")
        enviados.push(item)
      },
      registar: (linha) => registo.push(linha),
    })
    fila.por("id-a", "a")
    fila.por("id-b", "b")
    await passar(10)
    expect(enviados).toEqual(["b"])
    expect(registo.join("\n")).toContain("id-a")
    expect(registo.join("\n")).toContain("dropped")
  })

  it("is bounded: past the limit, a new item is refused with 503", () => {
    const fila = new FilaDeEnvio<string>({ enviar: () => new Promise(() => {}), maximo: 2, registar: () => {} })
    fila.por("a", "a")
    fila.por("b", "b")
    let erro: unknown
    try {
      fila.por("c", "c")
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(ErroDoBot)
    expect((erro as ErroDoBot).status).toBe(503)
  })

  it("wake skips the wait after a failure", async () => {
    let falhar = true
    const enviados: string[] = []
    const fila = new FilaDeEnvio<string>({
      enviar: async (item) => {
        if (falhar) throw new Error("no connection to the server")
        enviados.push(item)
      },
      esperaMinimaMs: 60_000,
      registar: () => {},
    })
    fila.por("a", "a")
    await passar(10)
    falhar = false
    fila.acordar()
    await passar(10)
    expect(enviados).toEqual(["a"])
  })

  it("the log names the id, never the item", async () => {
    const registo: string[] = []
    const fila = new FilaDeEnvio<string>({
      enviar: async () => {
        throw new Error("you may not write in this room")
      },
      registar: (linha) => registo.push(linha),
    })
    fila.por("id-1", "texto-secreto")
    await passar(10)
    expect(registo.join("\n")).not.toContain("texto-secreto")
  })

  it("reads the wait the server asked for", () => {
    expect(esperaPedidaPeloServidor(new Error("... (retry in 1234 ms)"))).toBe(1234)
    expect(esperaPedidaPeloServidor(new Error("no connection"))).toBe(0)
  })
})
