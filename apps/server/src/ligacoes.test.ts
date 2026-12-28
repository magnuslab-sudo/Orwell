import {
  abrirCartao,
  assinarConvite,
  assinarProva,
  chavesDaLigacao,
  codificarEntrada,
  fromBase64,
  generateIdentity,
  moradaDeSala,
  novoSegredo,
  selarCartao,
  toBase64,
  type ConviteAssinado,
  type Identity,
} from "@enclave/protocol"
import {
  addMembers,
  createChannel,
  epochOf,
  generateKeyPackages,
  joinChannelExternally,
  publishableGroupInfo,
  type GroupSession,
} from "@enclave/crypto"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * Invite links on the server (1.4.9, slice L3; L-T12 to L-T17). The server stores a
 * signed token and a sealed card it cannot open, hands the newest card with a temporary
 * seat, and relays the external commit. It never sees the secret.
 */

let servidor: ServidorDeTeste
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  await servidor?.fechar()
})

async function pacote(identidade: Identity) {
  const [gerado] = await generateKeyPackages(identidade, 1)
  if (!gerado) throw new Error("no key package")
  return gerado
}

/** A community: founder and one member, with the Add relayed so the server knows the epoch. */
async function comunidade(): Promise<{ canal: string; idDono: Identity; dono: Cliente; grupo: GroupSession; idMembro: Identity; membro: Cliente }> {
  const idDono = generateIdentity(servidor.casa)
  const idMembro = generateIdentity(servidor.casa)
  const dono = await Cliente.ligar(servidor.url, idDono)
  const membro = await Cliente.ligar(servidor.url, idMembro)
  const canal = moradaDeSala(servidor.casa)
  let grupo = await createChannel(idDono, canal)
  dono.enviar({ t: "channel.subscribe", channels: [canal] })
  const adicao = await addMembers(grupo, [(await pacote(idMembro)).publicPackage])
  grupo = adicao.session
  dono.enviar({ t: "channel.send", channel: canal, kind: "handshake", ciphertext: toBase64(adicao.commit) })
  await dono.proximoDe("channel.event")
  dono.enviar({ t: "channel.send", channel: canal, kind: "welcome", ciphertext: toBase64(adicao.welcome), recipient: idMembro.address })
  await dono.ateAoPong()
  return { canal, idDono, dono, grupo, idMembro, membro }
}

function token(identidade: Identity, canal: string, segredo: Uint8Array, vida = 86_400_000, em = Date.now()): ConviteAssinado {
  const chaves = chavesDaLigacao(segredo)
  return assinarConvite(identidade, {
    v: 1,
    canal,
    linkId: chaves.linkId,
    linkPub: toBase64(chaves.linkPub),
    por: identidade.address,
    em,
    expira: em + vida,
    escopo: "comunidade",
  })
}

async function cartaoSelado(grupo: GroupSession, segredo: Uint8Array, canal: string): Promise<string> {
  const { linkId } = chavesDaLigacao(segredo)
  return toBase64(selarCartao(segredo, { canal, linkId, epoch: epochOf(grupo) }, await publishableGroupInfo(grupo)))
}

async function resultado(cliente: Cliente): Promise<{ ok: boolean; reason?: string }> {
  const r = (await cliente.proximoDe("link.result")) as { ok: boolean; reason?: string }
  return r
}

describe("invite links on the server (L3)", { timeout: 60_000 }, () => {
  it("L-T12: a member stores a link; a stranger takes the card, joins by external commit, and is subscribed", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo)
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: true })

    const idEstranho = generateIdentity(servidor.casa)
    const estranho = await Cliente.ligar(servidor.url, idEstranho)
    estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
    const resposta = (await estranho.proximoDe("link.card")) as { token?: ConviteAssinado; epoch?: number; card?: string }
    expect(resposta.token).toEqual(convite)
    expect(resposta.epoch).toBe(Number(epochOf(grupo)))
    const cartao = abrirCartao(segredo, { canal, linkId: convite.linkId, epoch: BigInt(resposta.epoch!) }, fromBase64(resposta.card!))
    expect(cartao).not.toBeNull()
    // Taking is not joining.
    expect(servidor.enclave.store.isSubscribed(canal, idEstranho.address)).toBe(false)

    const meu = await pacote(idEstranho)
    const prova = assinarProva(segredo, { canal, epoch: epochOf(grupo), folha: meu.publicPackage.leafNode.signaturePublicKey })
    const entrada = await joinChannelExternally(canal, cartao!, meu.publicPackage, meu.privatePackage, codificarEntrada({ v: 1, convite, prova: toBase64(prova) }))
    estranho.enviar({ t: "channel.send", channel: canal, kind: "handshake", ciphertext: toBase64(entrada.commit) })
    await estranho.proximoDe("channel.event")
    expect(servidor.enclave.store.isSubscribed(canal, idEstranho.address)).toBe(true)
    estranho.fechar()
    dono.fechar()
  })

  it("K-6: a link past its end leaves the database with the minute sweep, and a live one stays", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const { store, federation } = servidor.enclave
    const links: string[] = []
    for (let i = 0; i < 2; i++) {
      const segredo = novoSegredo()
      const convite = token(idDono, canal, segredo)
      dono.enviar({ t: "link.put", channel: canal, token: convite, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
      expect(await resultado(dono)).toMatchObject({ ok: true })
      links.push(convite.linkId)
    }
    const db = new DatabaseSync(servidor.baseDeDados)
    db.prepare("UPDATE ligacoes_de_convite SET expira = 0 WHERE link_id = ?").run(links[0]!)
    federation.sweep()
    expect(db.prepare("SELECT link_id FROM ligacoes_de_convite WHERE channel = ?").all(canal)).toEqual([{ link_id: links[1] }])
    db.close()
    expect(store.ligacoes.viva(canal, links[1]!)).toBeDefined()
    dono.fechar()
  })

  it("L-T12: refused without a seat, with a token of another account, for another channel, and with a stale epoch", async () => {
    const { canal, idDono, dono, grupo, idMembro } = await comunidade()
    const segredo = novoSegredo()
    const card = await cartaoSelado(grupo, segredo, canal)
    const epoch = Number(epochOf(grupo))

    const idFora = generateIdentity(servidor.casa)
    const fora = await Cliente.ligar(servidor.url, idFora)
    fora.enviar({ t: "link.put", channel: canal, token: token(idFora, canal, segredo), epoch, card })
    expect(await resultado(fora)).toMatchObject({ ok: false, reason: "no-seat" })

    // The founder's connection carrying the member's token.
    dono.enviar({ t: "link.put", channel: canal, token: token(idMembro, canal, segredo), epoch, card })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "token" })
    dono.enviar({ t: "link.put", channel: canal, token: token(idDono, moradaDeSala(servidor.casa), segredo), epoch, card })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "token" })
    dono.enviar({ t: "link.put", channel: canal, token: token(idDono, canal, segredo), epoch: epoch - 1, card })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "stale-epoch" })
    fora.fechar()
    dono.fechar()
  })

  it("L-T17: a commit that fails layer 1 never takes the epoch: no link data, a proof for another leaf, another link's token", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo)
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: true })
    const outroSegredo = novoSegredo()
    const outroConvite = token(idDono, canal, outroSegredo)

    const idEstranho = generateIdentity(servidor.casa)
    const estranho = await Cliente.ligar(servidor.url, idEstranho)
    estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
    const resposta = await estranho.proximoDe("link.card")
    const cartao = abrirCartao(segredo, { canal, linkId: convite.linkId, epoch: BigInt(resposta.epoch!) }, fromBase64(resposta.card!))!
    const epoch = epochOf(grupo)

    const tentativas: ((folha: Uint8Array) => Uint8Array | undefined)[] = [
      () => undefined,
      () => codificarEntrada({ v: 1, convite, prova: toBase64(assinarProva(segredo, { canal, epoch, folha: new Uint8Array(32).fill(9) })) }),
      (folha) => codificarEntrada({ v: 1, convite: outroConvite, prova: toBase64(assinarProva(outroSegredo, { canal, epoch, folha })) }),
    ]
    for (const dados of tentativas) {
      const meu = await pacote(idEstranho)
      const ad = dados(meu.publicPackage.leafNode.signaturePublicKey)
      const entrada = await joinChannelExternally(canal, cartao, meu.publicPackage, meu.privatePackage, ad)
      estranho.enviar({ t: "channel.send", channel: canal, kind: "handshake", ciphertext: toBase64(entrada.commit) })
      expect(await estranho.proximoDe("channel.rejected")).toMatchObject({ reason: "no-seat" })
    }
    expect(servidor.enclave.store.isSubscribed(canal, idEstranho.address)).toBe(false)
    expect(servidor.enclave.store.epochDoCanal(canal)).toBe(Number(epoch))
    estranho.fechar()
    dono.fechar()
  })

  it("L-T13: a revoked link gives no card, and takes no card again", async () => {
    const { canal, idDono, dono, grupo, idMembro, membro } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo)
    const epoch = Number(epochOf(grupo))
    const card = await cartaoSelado(grupo, segredo, canal)
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch, card })
    expect(await resultado(dono)).toMatchObject({ ok: true })

    // A member who did not make it, and is not the founder, cannot revoke it.
    void idMembro
    membro.enviar({ t: "channel.subscribe", channels: [canal] })
    membro.enviar({ t: "link.revoke", channel: canal, linkId: convite.linkId })
    expect(await resultado(membro)).toMatchObject({ ok: false })

    dono.enviar({ t: "link.revoke", channel: canal, linkId: convite.linkId })
    expect(await resultado(dono)).toMatchObject({ ok: true })

    const estranho = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa))
    estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
    expect((await estranho.proximoDe("link.card")).card).toBeUndefined()

    dono.enviar({ t: "link.card.put", channel: canal, linkId: convite.linkId, epoch, card })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "revoked" })
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch, card })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "revoked" })
    estranho.fechar()
    dono.fechar()
    membro.fechar()
  })

  it("L-T14: an expired link gives no card", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo, 1_500)
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: true })
    await new Promise((r) => setTimeout(r, 1_700))
    const estranho = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa))
    estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
    expect((await estranho.proximoDe("link.card")).card).toBeUndefined()
    // And an already expired token is not stored.
    const velho = token(idDono, canal, novoSegredo(), 1_000, Date.now() - 5_000)
    dono.enviar({ t: "link.put", channel: canal, token: velho, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "expired" })
    estranho.fechar()
    dono.fechar()
  })

  it("L-T15: a card for an older epoch never replaces the card of the epoch the server expects", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo)
    const epoch = Number(epochOf(grupo))
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch, card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: true })
    dono.enviar({ t: "link.card.put", channel: canal, linkId: convite.linkId, epoch: epoch - 1, card: toBase64(new Uint8Array(64)) })
    expect(await resultado(dono)).toMatchObject({ ok: false, reason: "stale-epoch" })
    const estranho = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa))
    estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
    expect((await estranho.proximoDe("link.card")).epoch).toBe(epoch)
    estranho.fechar()
    dono.fechar()
  })

  it("L-T16: takes are capped per account", async () => {
    const { canal, idDono, dono, grupo } = await comunidade()
    const segredo = novoSegredo()
    const convite = token(idDono, canal, segredo)
    dono.enviar({ t: "link.put", channel: canal, token: convite, epoch: Number(epochOf(grupo)), card: await cartaoSelado(grupo, segredo, canal) })
    expect(await resultado(dono)).toMatchObject({ ok: true })
    const estranho = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa))
    let comCartao = 0
    for (let i = 0; i < 12; i++) {
      estranho.enviar({ t: "link.take", channel: canal, linkId: convite.linkId })
      if ((await estranho.proximoDe("link.card")).card !== undefined) comCartao++
    }
    expect(comCartao).toBe(6)
    estranho.fechar()
    dono.fechar()
  })
})
