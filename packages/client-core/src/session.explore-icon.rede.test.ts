import { DatabaseSync } from "node:sqlite"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { EXPLORAR_ICONE_MAX_BYTES, moradaDeSala, verificarAnuncio } from "@enclave/protocol"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import { iconFromDataUrl } from "./sessao/explore.js"

/**
 * The icon of a community in Explore (1.4.18). The app never sent one: `publish` went out with
 * the description only, and the card drew a letter. Now the listing carries the community's
 * icon, the reader checks the bytes against the signed hash, and the signer's app publishes the
 * listing again when the icon changes (and for a listing that was published without one).
 */

// Two valid 1x1 PNG files, different bytes.
const PNG_A = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const PNG_B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgOiH3HwADwAHwzye1qAAAAABJRU5ErkJggg=="
/** A third, for a test whose reader must fetch bytes no other test in this file rewrote on the shared server. */
const PNG_C = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg=="

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor({ explorar: true })
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

async function comunidade(dono: ContaDeTeste, outros: ContaDeTeste[] = []): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], "Café")
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

async function iconeNoAnuncio(canal: string): Promise<string | undefined> {
  const linha = servidor.enclave.store.explorar.anuncioDe(canal)
  const lido = await verificarAnuncio(JSON.parse(linha!.anuncio))
  return lido.ok ? lido.corpo.icone?.sha : undefined
}

describe("Explore: the icon of a community", { timeout: 300_000 }, () => {
  it("a data URL becomes a listing icon only when it is a PNG, JPEG or WebP the server takes", () => {
    const a = iconFromDataUrl(PNG_A)!
    expect(a.tipo).toBe("image/png")
    expect(a.sha).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(iconFromDataUrl(PNG_B)!.sha).not.toBe(a.sha)
    expect(iconFromDataUrl("data:image/svg+xml;base64,PHN2Zy8+")).toBeUndefined()
    expect(iconFromDataUrl("data:image/gif;base64,R0lGODlhAQABAAAAACw=")).toBeUndefined()
    // The label says PNG and the bytes are not: the server reads the bytes.
    expect(iconFromDataUrl("data:image/png;base64,PHN2Zy8+")).toBeUndefined()
    expect(iconFromDataUrl("blob:https://orwell.example/1")).toBeUndefined()
    const grande = Buffer.concat([Buffer.from(PNG_A.split(",")[1]!, "base64"), Buffer.alloc(EXPLORAR_ICONE_MAX_BYTES)])
    expect(iconFromDataUrl(`data:image/png;base64,${grande.toString("base64")}`)).toBeUndefined()
  })

  it("published with the icon: a stranger reads it in the index, checked against the signed hash", async () => {
    const [ana, zé] = await contasDeTeste(servidor, ["Ana", "Zé"], { salaComum: false })
    abertas.push(ana!, zé!)
    const canal = await comunidade(ana!)
    await ana!.session.explore().publish(canal, { description: "com ícone", iconDataUrl: PNG_A })
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_A)!.sha)
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(lida.iconUrl).toBe(PNG_A)

    // Other bytes under the same name: the reader shows no icon, never the wrong one.
    const base = new DatabaseSync(servidor.baseDeDados)
    base.prepare("UPDATE explorar_icones SET bytes = ?").run(Buffer.from(PNG_B.split(",")[1]!, "base64"))
    base.close()
    const [xavier] = await contasDeTeste(servidor, ["Xavier"], { salaComum: false })
    abertas.push(xavier!)
    const trocada = (await xavier!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(trocada.iconUrl).toBeUndefined()
    expect(trocada.nome).toBe("Café")
  })

  it("an icon the server cannot take does not stop the publish: the listing goes out without one", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const canal = await comunidade(ana!)
    await ana!.session.explore().publish(canal, { description: "sem ícone", iconDataUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" })
    expect(servidor.enclave.store.explorar.anuncioDe(canal)?.estado).toBe("visivel")
    expect(await iconeNoAnuncio(canal)).toBeUndefined()
  })

  it("a listing published without an icon gets it from the signer's app; a new icon replaces it; no icon removes it", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    // As the app of 1.4.17 and before published it.
    await ana!.session.explore().publish(canal, { description: "antiga" })
    expect(await iconeNoAnuncio(canal)).toBeUndefined()
    const primeira = servidor.enclave.store.explorar.anuncioDe(canal)!.publicado_em

    const ligacaoDe = async (): Promise<string> => {
      const lido = await verificarAnuncio(JSON.parse(servidor.enclave.store.explorar.anuncioDe(canal)!.anuncio))
      return lido.ok ? lido.corpo.convite.token.linkId : ""
    }
    const ligacao = await ligacaoDe()
    expect(await ana!.session.explore().syncIcon(canal, PNG_A)).toBe("updated")
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_A)!.sha)
    // The listing keeps its invite link: an icon does not spend one of the community's 20 links.
    expect(await ligacaoDe()).toBe(ligacao)
    // The same icon again: nothing is sent.
    const em = servidor.enclave.store.explorar.anuncioDe(canal)!.em
    expect(await ana!.session.explore().syncIcon(canal, PNG_A)).toBe("same")
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.em).toBe(em)

    expect(await ana!.session.explore().syncIcon(canal, PNG_B)).toBe("updated")
    expect((await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!.iconUrl).toBe(PNG_B)
    // The description, the first publication and the state stay.
    const linha = servidor.enclave.store.explorar.anuncioDe(canal)!
    expect(linha).toMatchObject({ estado: "visivel", publicado_em: primeira, signer: ana!.address })
    expect((await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!.descricao).toBe("antiga")

    // An icon the server cannot take changes nothing: the listing keeps the one it has.
    expect(await ana!.session.explore().syncIcon(canal, "data:image/gif;base64,R0lGODlhAQABAAAAACw=")).toBe("none")
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_B)!.sha)

    // Another administrator does not take the listing over to change its icon: only the signer's app changes it.
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => bruno!.session.explore().canManage(canal), "Bruno may manage", 30_000)
    expect(await bruno!.session.explore().syncIcon(canal, PNG_A)).toBe("none")
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.signer).toBe(ana!.address)

    expect(await ana!.session.explore().syncIcon(canal, null)).toBe("updated")
    expect(await iconeNoAnuncio(canal)).toBeUndefined()
    expect(await ligacaoDe()).toBe(ligacao)
    // A stranger still joins by the listing after its icon changed three times.
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(await zé!.session.explore().join(lida)).toBe(canal)
    await ate(() => zé!.session.channels.includes(canal), "Zé joined by the listing", 60_000)
    expect((await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!.iconUrl).toBeUndefined()
  })

  it("a listing without an icon gets it from another administrator's app when its signer's app has not sent one", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => bruno!.session.explore().canManage(canal), "Bruno may manage", 30_000)
    // As the app of 1.4.18 and before published it. Its signer does not open a newer app.
    await ana!.session.explore().publish(canal, { description: "antiga" })
    const antes = servidor.enclave.store.explorar.anuncioDe(canal)!
    const ligacao = async (): Promise<string> => {
      const lido = await verificarAnuncio(JSON.parse(servidor.enclave.store.explorar.anuncioDe(canal)!.anuncio))
      return lido.ok ? lido.corpo.convite.token.linkId : ""
    }
    const ligacaoAntes = await ligacao()

    expect(await bruno!.session.explore().syncIcon(canal, PNG_C)).toBe("updated")
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_C)!.sha)
    // The description, the first publication, the state and the invite link stay.
    expect(servidor.enclave.store.explorar.anuncioDe(canal)).toMatchObject({ estado: "visivel", publicado_em: antes.publicado_em, signer: bruno!.address })
    expect(await ligacao()).toBe(ligacaoAntes)
    const lida = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    expect(lida.iconUrl).toBe(PNG_C)
    expect(lida.descricao).toBe("antiga")

    // The same icon from any administrator: nothing is sent.
    const em = servidor.enclave.store.explorar.anuncioDe(canal)!.em
    expect(await ana!.session.explore().syncIcon(canal, PNG_C)).toBe("same")
    expect(await bruno!.session.explore().syncIcon(canal, PNG_C)).toBe("same")
    // An administrator who is not the signer never replaces an icon the listing has: a device that
    // has not yet read the community's new icon must not put the old one back.
    expect(await ana!.session.explore().syncIcon(canal, PNG_B)).toBe("none")
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.em).toBe(em)
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_C)!.sha)
    // Nor takes it off.
    expect(await ana!.session.explore().syncIcon(canal, null)).toBe("none")
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_C)!.sha)
  })

  it("a community that is not in Explore is not published by an icon change", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const canal = await comunidade(ana!)
    expect(await ana!.session.explore().syncIcon(canal, PNG_A)).toBe("none")
    expect(servidor.enclave.store.explorar.anuncioDe(canal)).toBeUndefined()
  })

  it("one icon change asked twice at once is published once", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const canal = await comunidade(ana!)
    await ana!.session.explore().publish(canal, { description: "uma vez" })
    const explore = ana!.session.explore()
    // Both read the listing before either publish lands: without a guard, both publish.
    const respostas = await Promise.all([explore.syncIcon(canal, PNG_A), explore.syncIcon(canal, PNG_A)])
    expect(respostas.filter((r) => r === "updated")).toHaveLength(1)
    expect(respostas.filter((r) => r === "same")).toHaveLength(1)
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_A)!.sha)

    // Two different icons at once: they go in order, and the last one asked stays.
    const outras = await Promise.all([explore.syncIcon(canal, PNG_B), explore.syncIcon(canal, PNG_A)])
    expect(outras).toEqual(["updated", "updated"])
    expect(await iconeNoAnuncio(canal)).toBe(iconFromDataUrl(PNG_A)!.sha)
  })
})
