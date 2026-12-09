import { describe, expect, it } from "vitest"
import { fraseDoStatus, routeStatus } from "./statusPolicy.js"
import { codigoDoErro } from "./codigosDeErro.js"

/**
 * The founder's migration of the Orwell channel's rooms failed (1.4.1). Until
 * 1.4.0 the failure was swallowed; now the founder reads it, with its code, and
 * the core tries again by itself.
 */
describe("the public room migration failure", () => {
  const status = {
    detail: "the public room refused this send (pub-ritmo)",
    level: "error" as const,
    code: "public-room-migration-failed" as const,
    route: "toast" as const,
    channel: "!orwell:localhost",
  }

  it("is a toast with the catalogue phrase", () => {
    expect(routeStatus(status, { now: 1_000_000, connectedAt: 0, lastToastAt: new Map() }).target).toBe("toast")
    expect(fraseDoStatus(status, (c) => c)).toBe("Erro 837\nAlgumas salas da comunidade do Orwell ainda não passaram. A app tenta outra vez daqui a pouco.")
  })

  it("has its own error code", () => {
    expect(codigoDoErro("public-room-migration-failed")).toBe(837)
  })
})
