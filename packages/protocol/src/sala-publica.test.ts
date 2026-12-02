import { describe, expect, it } from "vitest"
import { toBase64 } from "./canonical.js"
import { generateDeviceKey, generateIdentity, identityFromDeviceCert, signDeviceCert, type Identity } from "./identity.js"
import { parseServerName } from "./ids.js"
import {
  assinarEventoPublico,
  chaveDeEstado,
  EVENTO_PUBLICO_MAX_BYTES,
  mensagemDoEventoPublico,
  PermissoesDaSalaPublica,
  verificarEventoPublico,
  type CorpoPublico,
} from "./sala-publica.js"
import { parseClientFrame, parseServerFrame } from "./wire.js"

const CASA = parseServerName("orwell.test")
const SALA = "!orwell:orwell.test"

function corpo(quem: Identity, p: Record<string, unknown>, extra: Partial<CorpoPublico> = {}): CorpoPublico {
  return { v: 1, canal: SALA, autor: quem.address, ap: toBase64(quem.deviceSigningPublicKey), n: 1, em: 1_800_000_000_000, k: "payload", p, ...extra }
}

const mensagem = (texto: string): Record<string, unknown> => ({ t: "message", id: "m-1", sentAt: 1_800_000_000_000, body: texto, attachments: [], links: [], mentions: [] })

describe("public room: signed events", () => {
  const ana = generateIdentity(CASA)
  const bruno = generateIdentity(CASA)

  it("a signed event verifies, and the frame schemas take it", async () => {
    const evento = assinarEventoPublico(ana, corpo(ana, mensagem("olá")))
    expect(await verificarEventoPublico(evento, { canal: SALA })).toMatchObject({ ok: true })
    expect(parseClientFrame({ t: "pub.send", canal: SALA, evento }).t).toBe("pub.send")
    expect(parseServerFrame({ t: "pub.event", canal: SALA, evento: { ...evento, seq: 7, minuto: 3 } }).t).toBe("pub.event")
  })

  it("a changed payload, author, room, time or counter does not verify", async () => {
    const evento = assinarEventoPublico(ana, corpo(ana, mensagem("olá")))
    const mudados = [
      { ...evento, p: mensagem("adeus") },
      { ...evento, autor: bruno.address },
      { ...evento, canal: "!outra:orwell.test" },
      { ...evento, em: evento.em + 1 },
      { ...evento, n: evento.n + 1 },
    ]
    for (const mudado of mudados) expect((await verificarEventoPublico(mudado)).ok).toBe(false)
    expect(await verificarEventoPublico({ ...evento, autor: bruno.address })).toEqual({ ok: false, razao: "cadeia" })
    expect(await verificarEventoPublico({ ...evento, p: mensagem("adeus") })).toEqual({ ok: false, razao: "assinatura" })
    expect(await verificarEventoPublico(evento, { canal: "!outra:orwell.test" })).toEqual({ ok: false, razao: "canal" })
  })

  it("a device the account did not certify does not verify, even with a good device signature", async () => {
    const intruso = generateDeviceKey()
    const falso = identityFromDeviceCert({
      address: ana.address,
      accountKey: ana.signingPublicKey,
      deviceSigningPrivateKey: ana.deviceSigningPrivateKey,
      signature: ana.credential.signature,
    })
    // The intruder signs with its own device key and presents Ana's certificate.
    const evento = assinarEventoPublico(falso, corpo(falso, mensagem("sou a Ana")))
    const forjado = { ...evento, ap: toBase64(intruso.publicKey) }
    expect(await verificarEventoPublico(forjado)).toEqual({ ok: false, razao: "cadeia" })
    // A second, real device of Ana verifies.
    const segundo = generateDeviceKey()
    const daAna = identityFromDeviceCert({
      address: ana.address,
      accountKey: ana.signingPublicKey,
      deviceSigningPrivateKey: segundo.privateKey,
      signature: signDeviceCert(ana.signingPrivateKey, segundo.publicKey, ana.address),
    })
    expect((await verificarEventoPublico(assinarEventoPublico(daAna, corpo(daAna, mensagem("do telemóvel"))))).ok).toBe(true)
  })

  it("the domain separates: the same bytes signed for another purpose do not verify", async () => {
    const evento = assinarEventoPublico(ana, corpo(ana, mensagem("olá")))
    const semDominio = mensagemDoEventoPublico(evento).slice("orwell:sala-publica:v1".length + 1)
    const { ed25519 } = await import("@noble/curves/ed25519.js")
    const assinaturaSemDominio = toBase64(ed25519.sign(semDominio, ana.deviceSigningPrivateKey))
    expect((await verificarEventoPublico({ ...evento, as: assinaturaSemDominio })).ok).toBe(false)
  })

  it("the signature covers unknown payload fields: a newer field does not break an older reader", async () => {
    const comCampoNovo = { ...mensagem("olá"), campoDoFuturo: { x: 1 } }
    const evento = assinarEventoPublico(ana, corpo(ana, comCampoNovo))
    expect((await verificarEventoPublico(JSON.parse(JSON.stringify(evento)))).ok).toBe(true)
  })

  it("types the room does not carry, and malformed bodies, are refused", async () => {
    const voz = assinarEventoPublico(ana, corpo(ana, { t: "voice.offer", room: "geral", to: "x", sdp: "x" }))
    expect(await verificarEventoPublico(voz)).toEqual({ ok: false, razao: "tipo" })
    const semPayload = assinarEventoPublico(ana, corpo(ana, mensagem("x"), { k: "ban", alvo: bruno.address, banido: true }))
    expect(await verificarEventoPublico(semPayload)).toEqual({ ok: false, razao: "forma" })
    expect(await verificarEventoPublico({ nada: 1 })).toEqual({ ok: false, razao: "esquema" })
  })

  it("a body over the cap is refused when signing and when checking", async () => {
    const grande = mensagem("x".repeat(15_000))
    grande.attachments = [{ name: "a.png", mediaType: "image/png", inline: `data:image/png;base64,${"A".repeat(EVENTO_PUBLICO_MAX_BYTES)}` }]
    expect(() => assinarEventoPublico(ana, corpo(ana, grande))).toThrow("public-event-too-large")
    const pequeno = assinarEventoPublico(ana, corpo(ana, mensagem("olá")))
    expect(await verificarEventoPublico(pequeno, { maxBytes: 64 })).toEqual({ ok: false, razao: "grande" })
  })

  it("a voice room's group address: derived, opaque, one per room", async () => {
    const { moradaDaVozPublica } = await import("./sala-publica.js")
    const { eMoradaOpaca } = await import("./ids.js")
    const a = moradaDaVozPublica(SALA, "voz-1")
    expect(a).toBe(moradaDaVozPublica(SALA, "voz-1"))
    expect(a).not.toBe(moradaDaVozPublica(SALA, "voz-2"))
    expect(eMoradaOpaca(a)).toBe(true)
    expect(a.endsWith(":orwell.test")).toBe(true)
  })

  it("state keys", () => {
    expect(chaveDeEstado(corpo(ana, { t: "channel.meta", room: "geral" }))).toBe("sala:geral")
    expect(chaveDeEstado(corpo(ana, { t: "role.assign", subject: bruno.address }))).toBe(`atribuicao:${bruno.address}`)
    expect(chaveDeEstado(corpo(ana, { t: "profile" }))).toBeNull()
    expect(chaveDeEstado(corpo(ana, mensagem("x")))).toBeNull()
    expect(chaveDeEstado({ k: "ban", alvo: bruno.address, autor: ana.address })).toBe(`ban:${bruno.address}`)
  })
})

describe("public room: permissions fold (the same rules as MLS, fail closed)", () => {
  const fundadora = generateIdentity(CASA)
  const mod = generateIdentity(CASA)
  const membro = generateIdentity(CASA)
  const outro = generateIdentity(CASA)

  const definir = (quem: Identity, role: string, powers: string[], rank: number, definedAt: number): CorpoPublico =>
    corpo(quem, { t: "role.define", role, name: role, powers, rank, definedAt, removed: false, position: 0 })
  const atribuir = (quem: Identity, subject: string, roles: string[], assignedAt: number): CorpoPublico =>
    corpo(quem, { t: "role.assign", subject, roles, assignedAt })
  const banir = (quem: Identity, alvo: string): CorpoPublico => corpo(quem, {} as never, { k: "ban", alvo, banido: true, p: undefined })

  it("without a known founder nobody bans and no role is accepted", () => {
    const permissoes = new PermissoesDaSalaPublica(null)
    expect(permissoes.aplicar(definir(fundadora, "mod", ["banir"], 10, 1))).toBe(false)
    expect(permissoes.podeBanir(fundadora.address, membro.address)).toBe(false)
    expect(permissoes.aceita(banir(fundadora, membro.address))).toBe(false)
  })

  it("the founder bans; a role with banir bans those below it, never the founder, never above", () => {
    const permissoes = new PermissoesDaSalaPublica(fundadora.address)
    expect(permissoes.aplicar(definir(fundadora, "mod", ["banir"], 10, 1))).toBe(true)
    expect(permissoes.aplicar(definir(fundadora, "veterano", ["escrever"], 20, 2))).toBe(true)
    expect(permissoes.aplicar(atribuir(fundadora, mod.address, ["mod"], 3))).toBe(true)
    expect(permissoes.aplicar(atribuir(fundadora, outro.address, ["veterano"], 4))).toBe(true)
    expect(permissoes.podeBanir(fundadora.address, mod.address)).toBe(true)
    expect(permissoes.podeBanir(mod.address, membro.address)).toBe(true)
    expect(permissoes.podeBanir(mod.address, fundadora.address)).toBe(false)
    expect(permissoes.podeBanir(mod.address, outro.address)).toBe(false)
    expect(permissoes.podeBanir(membro.address, outro.address)).toBe(false)
  })

  it("a member cannot give itself a role, and an older stamp does not undo a newer one", () => {
    const permissoes = new PermissoesDaSalaPublica(fundadora.address)
    permissoes.aplicar(definir(fundadora, "mod", ["banir"], 10, 1))
    expect(permissoes.aplicar(atribuir(membro, membro.address, ["mod"], 5))).toBe(false)
    expect(permissoes.aplicar(atribuir(fundadora, membro.address, ["mod"], 5))).toBe(true)
    expect(permissoes.aplicar(atribuir(fundadora, membro.address, [], 4))).toBe(false)
    expect(permissoes.podeBanir(membro.address, outro.address)).toBe(true)
    expect(permissoes.aplicar(atribuir(fundadora, membro.address, [], 6))).toBe(true)
    expect(permissoes.podeBanir(membro.address, outro.address)).toBe(false)
  })

  it("rooms: only gerirsalas creates or changes one; fixar may only update pins of an existing room", () => {
    const permissoes = new PermissoesDaSalaPublica(fundadora.address)
    const sala = (quem: Identity, updatedAt: number, extra: Record<string, unknown> = {}): CorpoPublico =>
      corpo(quem, { t: "channel.meta", room: "geral", name: "Geral", category: "", kind: "text", updatedAt, ...extra })
    expect(permissoes.aplicar(sala(membro, 1))).toBe(false)
    expect(permissoes.aplicar(sala(fundadora, 1))).toBe(true)
    permissoes.aplicar(definir(fundadora, "fixa", ["fixar"], 5, 2))
    permissoes.aplicar(atribuir(fundadora, mod.address, ["fixa"], 3))
    expect(permissoes.aplicar(sala(mod, 4, { pinned: [] }))).toBe(true)
    expect(permissoes.aplicar(sala(mod, 5, { category: "outra" }))).toBe(false)
    expect(permissoes.aplicar(sala(fundadora, 3))).toBe(false)
  })

  it("a profile is not a type of the public room: profiles stay end-to-end encrypted (encryption rule, 2026-12-01)", async () => {
    const evento = assinarEventoPublico(membro, corpo(membro, { t: "profile", displayName: "M", updatedAt: 2 }))
    expect(await verificarEventoPublico(evento, { canal: SALA })).toEqual({ ok: false, razao: "tipo" })
  })
})

describe("the ban field on role.assign (A-015)", () => {
  it("parses, and a malformed one drops only itself", async () => {
    const { Payload } = await import("./payload.js")
    const base = { t: "role.assign", subject: "@a:orwell.test", roles: ["mod"], assignedAt: 0 }
    expect(Payload.parse({ ...base, ban: { banned: true, at: 5 } })).toMatchObject({ ban: { banned: true, at: 5 } })
    const estragado = Payload.parse({ ...base, ban: { banned: "sim" } }) as { ban?: unknown; roles: string[] }
    expect(estragado.ban).toBeUndefined()
    expect(estragado.roles).toEqual(["mod"])
  })
})

