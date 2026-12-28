import { ed25519 } from "@noble/curves/ed25519.js"
import { nicknameSentence, successionSentence } from "./permissoes.js"
import { describe, expect, it } from "vitest"
import type { z } from "zod"
import { assinarAutoria, formaAssinada, verificarAutoria } from "./autoria.js"
import {
  DURACOES_DO_SILENCIO_MS,
  duracaoDoSilencioValida,
  instanteDoModoLento,
  instanteDoSilencio,
  lentoDemais,
  modoLentoValido,
  podeSilenciarEm,
  silenciadoEm,
  silencioRecusa,
  silencioVence,
} from "./moderacao.js"
import { decodePayload, encodePayload, MUTE_MAX_MS, Payload, SLOW_MODE_MAX_S } from "./payload.js"
import { CARGO_ADMIN, type CargoDefinido, type EstadoDePermissoes, PODERES_DE_TODOS_POR_OMISSAO } from "./permissoes.js"

/**
 * The moderation that devices enforce (1.4.11): who may time out whom, when a
 * timeout holds, and when a message comes too soon in slow mode. No network.
 */

const ANA = "@ana:t" // founder
const BRUNO = "@bruno:t" // `moderador` (rank 3) with `silenciar`
const CARLA = "@carla:t" // no role
const DARIO = "@dario:t" // admin
const EVA = "@eva:t" // `chefe` (rank 5), no `silenciar`

function estado(fundador: string | null = ANA): EstadoDePermissoes {
  const cargos: Record<string, CargoDefinido> = {
    moderador: { powers: ["silenciar"], rank: 3 },
    chefe: { powers: ["convidar"], rank: 5 },
  }
  const de: Record<string, string[]> = { [BRUNO]: ["moderador"], [DARIO]: [CARGO_ADMIN], [EVA]: ["chefe"] }
  return {
    fundador,
    cargosDe: (address) => de[address] ?? [],
    cargo: (role) => cargos[role],
    todos: PODERES_DE_TODOS_POR_OMISSAO,
  }
}

describe("podeSilenciarEm", () => {
  it("needs `silenciar` and a target below the actor", () => {
    expect(podeSilenciarEm(estado(), BRUNO, CARLA)).toBe(true)
    expect(podeSilenciarEm(estado(), ANA, DARIO)).toBe(true)
    expect(podeSilenciarEm(estado(), DARIO, BRUNO)).toBe(true)
    // A plain member, and a higher role without the power.
    expect(podeSilenciarEm(estado(), CARLA, BRUNO)).toBe(false)
    expect(podeSilenciarEm(estado(), EVA, CARLA)).toBe(false)
    // Never above: the moderator cannot time out the higher role, the admin, the founder.
    expect(podeSilenciarEm(estado(), BRUNO, EVA)).toBe(false)
    expect(podeSilenciarEm(estado(), BRUNO, DARIO)).toBe(false)
    expect(podeSilenciarEm(estado(), DARIO, ANA)).toBe(false)
  })

  it("never oneself, and nobody when the founder is not known (fail closed)", () => {
    expect(podeSilenciarEm(estado(), ANA, ANA)).toBe(false)
    expect(podeSilenciarEm(estado(null), DARIO, CARLA)).toBe(false)
    expect(podeSilenciarEm(estado(null), BRUNO, CARLA)).toBe(false)
  })
})

describe("the timeout", () => {
  it("the newest stamp wins", () => {
    expect(silencioVence(undefined, { at: 1 })).toBe(true)
    expect(silencioVence({ at: 5 }, { at: 6 })).toBe(true)
    expect(silencioVence({ at: 5 }, { at: 5 })).toBe(false)
    expect(silencioVence({ at: 5 }, { at: 4 })).toBe(false)
  })

  it("holds until `ate`, and a lifted one never holds", () => {
    expect(silenciadoEm({ at: 100, ate: 1_000 }, 999)).toBe(true)
    expect(silenciadoEm({ at: 100, ate: 1_000 }, 1_000)).toBe(false)
    expect(silenciadoEm({ at: 100, ate: 0 }, 50)).toBe(false)
    expect(silenciadoEm({ at: 100, ate: 100 }, 50)).toBe(false)
    expect(silenciadoEm(undefined, 50)).toBe(false)
  })

  it("is judged at the END of the server minute, so a message right after it ends is kept", () => {
    const ate = 10 * 60_000 + 30_000
    // Minute 10 ends after `ate`: kept. Minute 9 ends before: dropped.
    expect(silenciadoEm({ at: 0, ate }, instanteDoSilencio(10, 0))).toBe(false)
    expect(silenciadoEm({ at: 0, ate }, instanteDoSilencio(9, 0))).toBe(true)
    // No server minute: this device's clock.
    expect(instanteDoSilencio(undefined, 1234)).toBe(1234)
  })

  it("refuses new messages, edits and reactions; not deletions, nicknames or successions", () => {
    expect(silencioRecusa({ t: "message", body: "x" })).toBe(true)
    expect(silencioRecusa({ t: "edit" })).toBe(true)
    expect(silencioRecusa({ t: "reaction" })).toBe(true)
    expect(silencioRecusa({ t: "redact" })).toBe(false)
    expect(silencioRecusa({ t: "message", body: nicknameSentence("x", null), apelido: { subject: "@y:t", nick: "x", at: 1 } })).toBe(false)
    expect(silencioRecusa({ t: "message", body: successionSentence("@x:t"), sucessora: { para: "@x:t", at: 1 } })).toBe(false)
    expect(silencioRecusa({ t: "profile" })).toBe(false)
  })

  it("accepts lengths from 1 ms to 28 days; the offered ones are inside", () => {
    expect(duracaoDoSilencioValida(0)).toBe(false)
    expect(duracaoDoSilencioValida(MUTE_MAX_MS)).toBe(true)
    expect(duracaoDoSilencioValida(MUTE_MAX_MS + 1)).toBe(false)
    expect(duracaoDoSilencioValida(1.5)).toBe(false)
    for (const ms of DURACOES_DO_SILENCIO_MS) expect(duracaoDoSilencioValida(ms)).toBe(true)
  })
})

describe("slow mode", () => {
  it("holds the stamp inside its server minute", () => {
    const inicio = 7 * 60_000
    expect(instanteDoModoLento(inicio + 10_000, 7, 0)).toBe(inicio + 10_000)
    expect(instanteDoModoLento(inicio - 5_000, 7, 0)).toBe(inicio)
    expect(instanteDoModoLento(inicio + 999_999, 7, 0)).toBe(inicio + 59_999)
    // No server minute: never after this device's clock.
    expect(instanteDoModoLento(5_000, undefined, 4_000)).toBe(4_000)
  })

  it("a message too soon after the last kept one is refused, with one second of room for clocks", () => {
    expect(lentoDemais(undefined, 1_000, 30)).toBe(false)
    expect(lentoDemais(0, 10_000, 30)).toBe(true)
    expect(lentoDemais(0, 29_000, 30)).toBe(false)
    expect(lentoDemais(0, 28_999, 30)).toBe(true)
    expect(lentoDemais(0, 1, 0)).toBe(false)
  })

  it("accepts 0 to 6 hours", () => {
    expect(modoLentoValido(0)).toBe(true)
    expect(modoLentoValido(SLOW_MODE_MAX_S)).toBe(true)
    expect(modoLentoValido(SLOW_MODE_MAX_S + 1)).toBe(false)
    expect(modoLentoValido(-1)).toBe(false)
  })
})

describe("on the wire: optional fields in forms that exist, never a new `t`", () => {
  it("`role.assign.mute` crosses the encoding; a bad one drops only itself", () => {
    const mute = { t: "role.assign", subject: CARLA, roles: [], assignedAt: 0, mute: { until: 9_000, at: 1_000 } } as unknown as Payload
    expect((decodePayload(encodePayload(mute)) as { mute?: unknown }).mute).toEqual({ until: 9_000, at: 1_000 })
    const mau = { t: "role.assign", subject: CARLA, roles: ["x"], assignedAt: 3, mute: { until: "amanhã" } } as unknown as Payload
    const lido = decodePayload(encodePayload(mau)) as { mute?: unknown; roles: string[] }
    expect(lido.mute).toBeUndefined()
    expect(lido.roles).toEqual(["x"])
  })

  it("`channel.meta.slow` crosses the encoding; out of range drops only itself", () => {
    const sala = { t: "channel.meta", room: "geral", name: "geral", slow: 30, updatedAt: 5 } as unknown as Payload
    expect((decodePayload(encodePayload(sala)) as { slow?: unknown }).slow).toBe(30)
    const mau = { t: "channel.meta", room: "geral", name: "geral", slow: SLOW_MODE_MAX_S + 1, removed: true, updatedAt: 5 } as unknown as Payload
    const lido = decodePayload(encodePayload(mau)) as { slow?: unknown; removed: boolean }
    expect(lido.slow).toBeUndefined()
    expect(lido.removed).toBe(true)
  })
})

/**
 * Coexistence of the signed form with 1.4.9 (see `autoria.forma.test.ts`). `mute`
 * and `slow` are optional with no default: a record without them signs the same
 * here and in 1.4.9. With them it verifies here, and not once stripped (as 1.4.9
 * reads it): the stated limit, only for a relayed copy.
 */
describe("the signed form of role.assign and channel.meta, with and without the new fields", () => {
  const semente = new Uint8Array(32).fill(9)
  const assinar = (payload: Record<string, unknown>): Record<string, unknown> => ({
    ...payload,
    autoria: assinarAutoria({
      canal: "!c:orwell.pt",
      autor: "@ana:orwell.pt",
      payload,
      aparelho: ed25519.getPublicKey(semente),
      assinar: (m) => ed25519.sign(m, semente),
    }),
  })
  const ramo = (t: string, campo: string): z.ZodObject =>
    (Payload.options.find((opcao) => (opcao.shape as { t: z.ZodLiteral<string> }).t.value === t) as unknown as z.ZodObject).omit({ [campo]: true } as never)
  const atribuicao = { t: "role.assign", subject: CARLA, roles: ["x"], assignedAt: 5 }
  const sala = { t: "channel.meta", room: "geral", name: "geral", category: "", kind: "text", position: 0, closed: false, removed: false, updatedAt: 5 }

  for (const [nome, base, campo, valor] of [
    ["role.assign", atribuicao, "mute", { until: 9, at: 1 }],
    ["channel.meta", sala, "slow", 30],
  ] as const) {
    it(`${nome} without \`${campo}\` has the same signed form here and in 1.4.9`, () => {
      const aqui = Payload.parse(base) as Record<string, unknown>
      const na149 = ramo(nome, campo).parse(base) as Record<string, unknown>
      expect(JSON.stringify(formaAssinada(aqui))).toBe(JSON.stringify(formaAssinada(na149)))
      expect(verificarAutoria("!c:orwell.pt", "@ana:orwell.pt", assinar(aqui)).ok).toBe(true)
    })

    it(`${nome} with \`${campo}\` verifies here; stripped (as 1.4.9 reads it), it does not`, () => {
      const assinado = assinar(Payload.parse({ ...base, [campo]: valor }) as Record<string, unknown>)
      expect(verificarAutoria("!c:orwell.pt", "@ana:orwell.pt", assinado).ok).toBe(true)
      const { [campo]: _despido, ...comoA149 } = assinado
      expect(verificarAutoria("!c:orwell.pt", "@ana:orwell.pt", comoA149).ok).toBe(false)
    })
  }
})
