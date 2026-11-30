import { describe, expect, it } from "vitest"
import { Emitter } from "./emitter.js"

/** A listener that throws (React error 185 inside a `setState`) must not vanish without a trace. */
describe("Emitter, a listener that throws", () => {
  it("the other listeners still run, and the hook gets the event and the error", () => {
    const emissor = new Emitter<{ status: number }>()
    const ouvidos: number[] = []
    const falhas: Array<[string, unknown]> = []
    const erro = new Error("Minified React error #185")
    emissor.onListenerError = (evento, e) => falhas.push([evento, e])
    emissor.on("status", (n) => ouvidos.push(n))
    emissor.on("status", () => {
      throw erro
    })
    emissor.on("status", (n) => ouvidos.push(n * 10))

    emissor.emit("status", 2)

    expect(ouvidos).toEqual([2, 20])
    expect(falhas).toEqual([["status", erro]])
  })

  it("a hook that throws does not stop the other listeners, and emit does not throw", () => {
    const emissor = new Emitter<{ status: number }>()
    const ouvidos: number[] = []
    emissor.onListenerError = () => {
      throw new Error("the hook failed too")
    }
    emissor.on("status", () => {
      throw new Error("listener")
    })
    emissor.on("status", (n) => ouvidos.push(n))

    expect(() => emissor.emit("status", 1)).not.toThrow()
    expect(ouvidos).toEqual([1])
  })

  it("without a hook, a throw is still contained", () => {
    const emissor = new Emitter<{ status: number }>()
    const ouvidos: number[] = []
    emissor.on("status", () => {
      throw new Error("listener")
    })
    emissor.on("status", (n) => ouvidos.push(n))
    expect(() => emissor.emit("status", 3)).not.toThrow()
    expect(ouvidos).toEqual([3])
  })
})
