import { randomBytes } from "node:crypto"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  ateQue,
  canalComTodos,
  contasDeTeste,
  emparelharAparelho,
  levantarServidor,
  mediaNoAparelho,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A channel icon whose blob left this device's store comes back (fix of
 * 30/11/2026, reported on 1.3.37: "channel 7340 has no picture").
 *
 * The banner (`space.meta`) keeps the icon as `{ ref }` in the vault and the
 * bytes in the media store. When the blob left ("Free up space", the ceiling, a
 * failed write), two doors were shut:
 *
 * 1. Since 1.3.36 a re-sent banner with the same stamp and the same icon counted
 *    as a repeat (`#estadoRepetido`), with no look at the store: the copy that
 *    carried the bytes was dropped.
 * 2. "Fetch" (`trazerMedia`) only knew entries and portraits: for a banner icon
 *    it found nothing to ask for.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  for (const conta of abertas.splice(0)) conta.session.disconnect()
})

afterAll(async () => {
  await servidor?.fechar()
})

const be32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]

/** A PNG header with random bytes behind: a small icon, its own thumbnail. */
function icone(): string {
  const cabecalho = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52, ...be32(64), ...be32(64), 8, 6, 0, 0, 0]
  const bytes = Uint8Array.from(randomBytes(1_500))
  bytes.set(cabecalho, 0)
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

async function semBlob(conta: ContaDeTeste, sha: string): Promise<void> {
  await conta.session.drenarArmazem()
  await conta.session.armazem.apagar([sha])
  await conta.session.drenarArmazem()
  expect((await mediaNoAparelho(conta, sha)).blob).toBe(false)
}

describe("a channel icon whose blob is gone", () => {
  it("comes back with the next copy of the banner a member sends", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])
    await bruno!.session.updateSpaceMeta(canal, { name: "7340", icon: icone() })
    await ate(() => typeof ana!.session.spaceMeta(canal)?.iconRef === "string", "Ana stores the icon")
    const sha = ana!.session.spaceMeta(canal)!.iconRef!
    await ateQue(async () => (await mediaNoAparelho(ana!, sha)).blob, "the icon blob is on Ana's disk")

    // "Free up space", the ceiling: the blob leaves, the reference stays.
    await semBlob(ana!, sha)

    // Bruno says the same banner again (same stamp, same icon), as the republish to a newcomer does.
    await bruno!.session.republishAuthority(canal)
    await ateQue(async () => (await mediaNoAparelho(ana!, sha)).blob, "the icon is back on Ana's device", 15_000)
    expect(await ana!.session.bytesDeMedia(sha)).not.toBeNull()
    expect(ana!.session.spaceMeta(canal)).toMatchObject({ name: "7340", iconRef: sha })
  }, 90_000)

  it("is fetched from a sibling device by Fetch", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])
    await bruno!.session.updateSpaceMeta(canal, { name: "7340", icon: icone() })
    await ate(() => typeof ana!.session.spaceMeta(canal)?.iconRef === "string", "Ana stores the icon")
    const sha = ana!.session.spaceMeta(canal)!.iconRef!
    const telemovel = await emparelharAparelho(ana!)
    abertas.push(telemovel)
    await ate(() => telemovel.session.spaceMeta(canal)?.iconRef === sha, "the phone has the banner", 60_000)
    await ateQue(async () => (await mediaNoAparelho(telemovel, sha)).blob, "the icon blob is on the phone", 60_000)
    await ate(
      () => telemovel.vault.contents.historico?.plano === undefined && telemovel.vault.contents.historico?.inicial === undefined,
      "the first history from the computer is done",
      120_000,
    )

    await semBlob(telemovel, sha)
    // Bruno goes away: only the computer can give it back.
    bruno!.session.disconnect()

    const desfecho = await telemovel.session.trazerMedia({ sha })
    expect(desfecho).toEqual({ ok: true })
    expect((await mediaNoAparelho(telemovel, sha)).bytes).not.toBeNull()
  }, 180_000)
})
