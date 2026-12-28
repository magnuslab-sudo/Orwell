import { addMembers, createChannel, decodeKeyPackage, encryptPayload, generateKeyPackages } from "@enclave/crypto"
import { CAPACIDADE_FIM_DO_RESYNC, fromBase64, generateIdentity, parseServerName, toBase64, type Payload } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Session } from "./session.js"
import { Vault, type VaultBackend } from "./vault.js"
import { randomBytes } from "node:crypto"
import { TECTOS_DO_ARMAZEM } from "./armazem/armazem.js"
import { ArmazemEmMemoria } from "./armazem/emMemoria.js"
import type { RefDeMedia } from "./armazem/tipos.js"

/**
 * **The application gate: live frames wait their turn on the channel.**
 *
 * The bug this measures:  * real messages gone missing on a device that stayed closed for days, and the chain
 * is about order, not history:
 *
 *   1. subscribing opens live frames from ALL channels at once, and
 *      recovery runs one channel at a time, in order;
 *   2. a live commit applied right away, because `#ancoraPresa` held the
 *      anchor and not the application, its own header said so;
 *   3. the client keeps the current epoch and two (`retainKeysForEpochs: 2`),
 *      so at the third commit applied out of order the messages from the epoch
 *      being in stopped opening;
 *   4. and a frame that cannot open because it is from a past epoch was worth `"lido"`: the
 *      anchor passed over it and it was never asked again, with the
 *      bytes still on the server.
 *
 * Here the server is fake, which makes the race EXACT instead of probable:
 * live commits are pushed the instant the recovery request
 * leaves, so they always arrive before the page is answered. The script
 * `scripts/e2e-ordem-das-epocas.mjs` measures the same against a real server.
 *
 * With the gate reverted (the `#reterAoVivo` in `#onFrame`), this file turns
 * red: the count is 0 de 3 mensagens read.
 */

class MemoryBackend implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  /**
   * The brake on ONE write, to stop a recovery midway.
   *
   * This is what makes the reconnection race EXACT instead of probable: a real
   * recovery gets stuck on decryption and writing the page it already has,
   * and that lasts longer than the 500 to 1000 ms of `#scheduleReconnect`.
   *
   * ONE, not all, on purpose: braking all would also trap the new connection, and
   * what we want to measure is one slow write crossing the boundary between the two.
   * `armed` traps the next one; `held` says it is already trapped, and that is what
   * the test waits for instead of guessing a timeout.
   */
  armado = false
  presa = false
  #largar: (() => void) | null = null
  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.bytes = bytes
    if (!this.armado) return
    this.armado = false
    this.presa = true
    await new Promise<void>((resolve) => {
      this.#largar = resolve
    })
    this.presa = false
  }
  largar(): void {
    this.#largar?.()
    this.#largar = null
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

interface Sent {
  t: string
  [key: string]: unknown
}

class FakeSocket {
  static last: FakeSocket | null = null
  static reply: (frame: Sent) => unknown[] | undefined = () => undefined

  readyState = 0
  readonly sent: Sent[] = []
  readonly #listeners = new Map<string, ((event: unknown) => void)[]>()

  constructor(readonly url: string) {
    FakeSocket.last = this
    setTimeout(() => {
      this.readyState = 1
      this.#fire("open", {})
    }, 0)
  }

  addEventListener(kind: string, handler: (event: unknown) => void, options?: { once?: boolean }): void {
    const wrapped = options?.once
      ? (event: unknown): void => {
          this.removeEventListener(kind, wrapped)
          handler(event)
        }
      : handler
    this.#listeners.set(kind, [...(this.#listeners.get(kind) ?? []), wrapped])
  }

  removeEventListener(kind: string, handler: (event: unknown) => void): void {
    this.#listeners.set(kind, (this.#listeners.get(kind) ?? []).filter((item) => item !== handler))
  }

  send(raw: string): void {
    const frame = JSON.parse(raw) as Sent
    this.sent.push(frame)
    for (const reply of FakeSocket.reply(frame) ?? []) {
      setTimeout(() => this.#fire("message", { data: JSON.stringify(reply) }), 0)
    }
  }

  empurrar(frame: unknown): void {
    setTimeout(() => this.#fire("message", { data: JSON.stringify(frame) }), 0)
  }

  close(): void {
    this.readyState = 3
    this.#fire("close", {})
  }

  #fire(kind: string, event: unknown): void {
    for (const handler of [...(this.#listeners.get(kind) ?? [])]) handler(event)
  }
}

const CANAL = "!contio:localhost:8448"
const CASA = parseServerName("localhost:8448")

function texto(corpo: string): Payload {
  return { t: "message", id: crypto.randomUUID(), sentAt: 1, body: corpo, attachments: [], mentions: [], links: [] }
}

function respostaBase(frame: Sent): unknown[] | undefined {
  if (frame.t === "hello") return [{ t: "hello.ok", version: 1, capabilities: [], retentionDays: 30 }]
  if (frame.t === "auth.begin") return [{ t: "auth.challenge", nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" }]
  if (frame.t === "auth.finish") return [{ t: "auth.ok", address: "@x:localhost:8448" }]
  if (frame.t === "channel.send") {
    return [
      {
        t: "channel.event",
        channel: frame.channel,
        seq: 900 + Math.floor(Math.random() * 90),
        kind: frame.kind,
        ciphertext: frame.ciphertext,
        receivedAtMinute: 0,
        ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
      },
    ]
  }
  return undefined
}

let abertas: Session[] = []

async function bentoLigado(): Promise<{ session: Session; vault: Vault; socket: FakeSocket; backend: MemoryBackend }> {
  const backend = new MemoryBackend()
  const vault = new Vault(backend)
  await vault.create("frase-passe")
  const session = new Session(vault)
  abertas.push(session)
  await session.createIdentity("localhost:8448")
  await session.connect()
  await assentar(20)
  const socket = FakeSocket.last
  if (!socket) throw new Error("sem socket")
  return { session, vault, socket, backend }
}

/** The same vault, a new session: this is what measures a next connection. */
async function reabrir(backend: MemoryBackend): Promise<{ session: Session; vault: Vault }> {
  const vault = new Vault(backend)
  await vault.unlock("frase-passe")
  const session = new Session(vault)
  abertas.push(session)
  session.loadIdentity()
  return { session, vault }
}

function keyPackagesPublicados(socket: FakeSocket): Uint8Array[] {
  const publicacao = socket.sent.find((frame) => frame.t === "keypackage.publish")
  const wires = publicacao?.packages as string[] | undefined
  if (!wires || wires.length < 1) throw new Error("o Bento não publicou key packages")
  return wires.map(fromBase64)
}

async function assentar(vezes = 60): Promise<void> {
  for (let i = 0; i < vezes; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * A channel from someone else, the invite for Bento, what was said there in his epoch,
 * and the commits that come after.
 *
 * FOUR commits, not one: `retainKeysForEpochs: 2` keeps the current epoch and two,
 * so one commit applied out of order leaves the previous epoch readable and two more.
 * It is at the third that the oldest one drops.
 */
async function canalComHistoriaECommits(quantasMensagens: number, quantosCommits: number): Promise<{
  welcome: string
  mensagens: { seq: number; ciphertext: string; corpo: string }[]
  commits: { seq: number; ciphertext: string }[]
}> {
  const dono = generateIdentity(CASA)
  let grupo = await createChannel(dono, CANAL)

  const bento = keyPackagesPublicados(FakeSocket.last as FakeSocket)[0]
  if (!bento) throw new Error("faltam key packages do Bento")
  const convite = await addMembers(grupo, [decodeKeyPackage(bento)])
  grupo = convite.session

  // Said AFTER the invite, so in Bento's epoch: he opens this, as long as nothing
  // advances the group before he reads it.
  const mensagens: { seq: number; ciphertext: string; corpo: string }[] = []
  for (let i = 0; i < quantasMensagens; i++) {
    const corpo = `dito ${i}`
    const dito = await encryptPayload(grupo, texto(corpo))
    grupo = dito.session
    mensagens.push({ seq: 1 + i, ciphertext: toBase64(dito.ciphertext), corpo })
  }

  // And the commits, each one with its actor: this is what moves the epoch forward.
  const commits: { seq: number; ciphertext: string }[] = []
  for (let i = 0; i < quantosCommits; i++) {
    const figurante = generateIdentity(CASA)
    const pacotes = await generateKeyPackages(figurante, 1)
    const pacote = pacotes[0]
    if (!pacote) throw new Error("sem pacote para o figurante")
    const commit = await addMembers(grupo, [pacote.publicPackage])
    grupo = commit.session
    commits.push({ seq: 1 + quantasMensagens + i, ciphertext: toBase64(commit.commit) })
  }

  return { welcome: toBase64(convite.welcome), mensagens, commits }
}

/**
 * A channel from someone else, by NAME, and messages said in Bento's epoch.
 *
 * Sibling of the one above, for cases that need two channels at the same time:
 * the reconnection race only mounts with one channel holding the `#catchUp` queue
 * and another being measured. `qualPacote` picks which key package to burn, because
 * a package is single-use and two invites need two.
 */
async function canalDeOutrem(
  canal: string,
  quantasMensagens: number,
  qualPacote: number,
): Promise<{ welcome: string; mensagens: { seq: number; ciphertext: string; corpo: string }[] }> {
  const dono = generateIdentity(CASA)
  let grupo = await createChannel(dono, canal)

  const pacote = keyPackagesPublicados(FakeSocket.last as FakeSocket)[qualPacote]
  if (!pacote) throw new Error(`falta o key package ${qualPacote} do Bento`)
  const convite = await addMembers(grupo, [decodeKeyPackage(pacote)])
  grupo = convite.session

  const mensagens: { seq: number; ciphertext: string; corpo: string }[] = []
  for (let i = 0; i < quantasMensagens; i++) {
    const corpo = `${canal} dito ${i}`
    const dito = await encryptPayload(grupo, texto(corpo))
    grupo = dito.session
    mensagens.push({ seq: 1 + i, ciphertext: toBase64(dito.ciphertext), corpo })
  }

  return { welcome: toBase64(convite.welcome), mensagens }
}

/**
 * A channel from someone else, by NAME: `antes` messages in Bento's epoch, one
 * commit, then `depois` messages in the epoch after it, numbered from 1 in that
 * order. For the drain that must block on a write in the middle (catch-up-fast).
 */
async function canalDeOutremComCommit(
  canal: string,
  antes: number,
  depois: number,
  qualPacote: number,
): Promise<{ welcome: string; eventos: { seq: number; kind: "application" | "handshake"; ciphertext: string; corpo: string }[] }> {
  const dono = generateIdentity(CASA)
  let grupo = await createChannel(dono, canal)
  const pacote = keyPackagesPublicados(FakeSocket.last as FakeSocket)[qualPacote]
  if (!pacote) throw new Error(`falta o key package ${qualPacote} do Bento`)
  const convite = await addMembers(grupo, [decodeKeyPackage(pacote)])
  grupo = convite.session
  const eventos: { seq: number; kind: "application" | "handshake"; ciphertext: string; corpo: string }[] = []
  const dizer = async (corpo: string): Promise<void> => {
    const dito = await encryptPayload(grupo, texto(corpo))
    grupo = dito.session
    eventos.push({ seq: eventos.length + 1, kind: "application", ciphertext: toBase64(dito.ciphertext), corpo })
  }
  for (let i = 0; i < antes; i++) await dizer(`${canal} dito ${i}`)
  const figurante = (await generateKeyPackages(generateIdentity(CASA), 1))[0]
  if (!figurante) throw new Error("sem pacote para o figurante")
  const commit = await addMembers(grupo, [figurante.publicPackage])
  grupo = commit.session
  eventos.push({ seq: eventos.length + 1, kind: "handshake", ciphertext: toBase64(commit.commit), corpo: "" })
  for (let i = 0; i < depois; i++) await dizer(`${canal} dito ${antes + i}`)
  return { welcome: toBase64(convite.welcome), eventos }
}

/** A recovery page with these messages, and nothing else before. */
function pagina(canal: string, mensagens: { seq: number; ciphertext: string }[]): unknown {
  return {
    t: "channel.backfill.page",
    channel: canal,
    more: false,
    events: mensagens.map((dito) => ({
      seq: dito.seq,
      kind: "application",
      ciphertext: dito.ciphertext,
      receivedAtMinute: 0,
    })),
  }
}

beforeEach(() => {
  FakeSocket.reply = respostaBase
  FakeSocket.last = null
  abertas = []
  ;(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket
})

afterEach(() => {
  for (const session of abertas) session.disconnect()
  abertas = []
  delete (globalThis as unknown as { WebSocket?: unknown }).WebSocket
})

describe("o portão de aplicação", () => {
  it("quatro commits ao vivo esperam pela recuperação, e nenhuma mensagem se perde", async () => {
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalComHistoriaECommits(3, 4)

    let pedidos = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && frame.channel === CANAL) {
        pedidos += 1
        const primeiro = pedidos === 1
        void (async () => {
          /*
            Live commits, the moment the recovery request goes out.

            This order is what makes the defect: they arrive before the page, and
            without a gate they apply right away; the group skips four epochs and the
            three messages from Bento's epoch stop opening. With a gate, they stay
            held by `seq` and come in after the page, in the right order.
          */
          if (primeiro) {
            for (const commit of canal.commits) {
              socket.empurrar({
                t: "channel.event",
                channel: CANAL,
                seq: commit.seq,
                kind: "handshake",
                ciphertext: commit.ciphertext,
                receivedAtMinute: 0,
              })
            }
            await assentar(30)
          }
          socket.empurrar({
            t: "channel.backfill.page",
            channel: CANAL,
            more: false,
            events: [
              ...canal.mensagens.map((dito) => ({
                seq: dito.seq,
                kind: "application",
                ciphertext: dito.ciphertext,
                receivedAtMinute: 0,
              })),
              ...canal.commits.map((commit) => ({
                seq: commit.seq,
                kind: "handshake",
                ciphertext: commit.ciphertext,
                receivedAtMinute: 0,
              })),
            ],
          })
        })()
        return undefined
      }
      return undefined
    }

    socket.empurrar({
      t: "channel.event",
      channel: CANAL,
      seq: 0,
      kind: "welcome",
      ciphertext: canal.welcome,
      receivedAtMinute: 0,
    })
    await assentar(400)

    expect(session.channels).toContain(CANAL)

    const lidas = (vault.contents.history[CANAL] ?? [])
      .filter((entrada) => entrada.payload.t === "message")
      .map((entrada) => String(entrada.payload.body))
    expect(lidas).toEqual(canal.mensagens.map((dito) => dito.corpo))

    // And the anchor reached the end: the held commits came in after the page,
    // so nothing was left to request on the next connection.
    expect(vault.contents.lastSeq[CANAL]).toBe(canal.commits[canal.commits.length - 1]?.seq)
  }, 120_000)

  it("o canal continua a poder receber ao vivo depois de o portão abrir", async () => {
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalComHistoriaECommits(2, 1)

    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && frame.channel === CANAL) {
        return [
          {
            t: "channel.backfill.page",
            channel: CANAL,
            more: false,
            events: [
              ...canal.mensagens.map((dito) => ({
                seq: dito.seq,
                kind: "application",
                ciphertext: dito.ciphertext,
                receivedAtMinute: 0,
              })),
              ...canal.commits.map((commit) => ({
                seq: commit.seq,
                kind: "handshake",
                ciphertext: commit.ciphertext,
                receivedAtMinute: 0,
              })),
            ],
          },
        ]
      }
      return undefined
    }

    socket.empurrar({
      t: "channel.event",
      channel: CANAL,
      seq: 0,
      kind: "welcome",
      ciphertext: canal.welcome,
      receivedAtMinute: 0,
    })
    await assentar(300)
    expect(session.channels).toContain(CANAL)
    // The gate already opened: the anchor moved with the page and nothing stayed held.
    expect(vault.contents.lastSeq[CANAL]).toBe(canal.commits[0]?.seq)
  }, 120_000)

  /**
   * **ONE LIVE FRAME IN THE MIDDLE OF DRAINING CANNOT TAKE THE REST OF THE BATCH.**
   *
   * This is the defect the first gate fix brought in through the back door, and the
   * chain is this: `#catchUpChannel` cleared both gate marks BEFORE calling `#largarRetidas`,
   * so during the whole drain the gate was OPEN. The loop reread the anchor from the live
   * vault each time around, and the live vault is mutated synchronously by `Vault.update`.
   * A frame that arrived live between two passes applied right away and wrote the anchor to
   * its `seq`; the next pass read that anchor and sent away everything in between with `continue`.
   *
   * Here: the anchor stops at 3, frames 4 to 7 stay held, and 8 is pushed live the moment
   * the first held one reaches the vault. Without the fix, 5, 6 and 7 vanish, no `saltado`,
   * no gap, no line in the log, and the next connection requests from 8.
   */
  it("uma trama ao vivo a meio do esvaziamento não faz perder o resto do lote", async () => {
    const { session, vault, socket } = await bentoLigado()
    /*
      Twenty held, not four, so the batch is BIGGER than the window where the
      live frame interleaves.
      
      With a short batch the whole drain often fits in one event loop turn, the live frame
      comes in after it, and the defect shows up only as a wrong order in the vault, bad,
      but not what matters. With twenty, the frame comes in the middle and EVERYTHING
      after it is sent away by `continue`: that is the silent loss, which is what we measure.
      */
    const canal = await canalComHistoriaECommits(24, 0)
    const naPagina = canal.mensagens.slice(0, 3)
    const retidas = canal.mensagens.slice(3, 23)
    const aoVivoNoMeio = canal.mensagens[23]
    if (!aoVivoNoMeio) throw new Error("faltam mensagens")

    /*
      The hook: the live frame comes in the moment the FIRST held one reaches
      the vault.

      We measure by the anchor because it is the object of the defect, `#rememberSeq`
      writes it inside `Vault.update`, and it is the value the loop reread. Just one,
      because one is enough.
     */
    let empurrada = false
    const talvezEmpurrar = (): void => {
      if (!empurrada && vault.contents.lastSeq[CANAL] === retidas[0]?.seq) {
        empurrada = true
        socket.empurrar({
          t: "channel.event",
          channel: CANAL,
          seq: aoVivoNoMeio.seq,
          kind: "application",
          ciphertext: aoVivoNoMeio.ciphertext,
          receivedAtMinute: 0,
        })
      }
    }
    const original = vault.update.bind(vault)
    ;(vault as unknown as { update: Vault["update"] }).update = async (mutate) => {
      await original(mutate)
      talvezEmpurrar()
    }
    // A drained application frame writes in the deferred window (catch-up-fast): the
    // anchor is in memory when this returns, and that is the moment the hook needs.
    const emBreve = vault.updateEmBreve.bind(vault)
    ;(vault as unknown as { updateEmBreve: Vault["updateEmBreve"] }).updateEmBreve = (mutate, janelaMs) => {
      const escrita = emBreve(mutate, janelaMs)
      talvezEmpurrar()
      return escrita
    }

    let pedidos = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && frame.channel === CANAL) {
        pedidos += 1
        const primeiro = pedidos === 1
        void (async () => {
          // The held frames arrive with the gate closed, before the page is sent:
          // that is why they wait instead of applying.
          if (primeiro) {
            for (const dito of retidas) {
              socket.empurrar({
                t: "channel.event",
                channel: CANAL,
                seq: dito.seq,
                kind: "application",
                ciphertext: dito.ciphertext,
                receivedAtMinute: 0,
              })
            }
            await assentar(30)
          }
          // And the page stops at 3: the rest of the batch is what is held.
          socket.empurrar(pagina(CANAL, primeiro ? naPagina : []))
        })()
        return undefined
      }
      return undefined
    }

    socket.empurrar({
      t: "channel.event",
      channel: CANAL,
      seq: 0,
      kind: "welcome",
      ciphertext: canal.welcome,
      receivedAtMinute: 0,
    })
    await assentar(500)

    expect(session.channels).toContain(CANAL)
    expect(empurrada).toBe(true)
    // ALL, and in order: the three from the page, the four held, and the one that arrived
    // live midway through draining. Without the fix three from the middle are missing.
    const lidas = (vault.contents.history[CANAL] ?? [])
      .filter((entrada) => entrada.payload.t === "message")
      .map((entrada) => String(entrada.payload.body))
    expect(lidas).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(vault.contents.lastSeq[CANAL]).toBe(aoVivoNoMeio.seq)
  }, 120_000)

  /**
   * **THE EXPIRATION OF A DEAD RECOVERY DOES NOT OPEN THE GATE ON THE NEW CONNECTION.**
   *
   * The `finally` in `#catchUpChannel` cleared the "to recover" mark without looking at
   * the connection generation. `#onClose` already rejects pending waits, but the work
   * that comes AFTER the wait does not die with the socket: the page already received
   * is up to a hundred events to decrypt and write, and that lasts longer than the 500 to
   * 1000 ms of `#scheduleReconnect`. So `finally` ran inside the new connection and opened
   * the gate for a channel whose new recovery had not run yet; the defect M1, all over again.
   *
   * The test: two channels. The first holds the `#catchUp` queue of the new connection
   * (the server does not reply to its page), the second is the one we measure. The old
   * recovery of the second gets stuck on a vault write, the connection falls, a new one
   * comes up, and only then the write lets go. What we assert is that the live frame
   * that arrives next does NOT come in: it waits its turn on the channel, as it should.
   */
  it("a expiração de uma recuperação velha não abre o portão da ligação nova", async () => {
    const PRIMEIRO = "!fila:localhost:8448"
    const MEDIDO = "!medido:localhost:8448"

    const { session: primeira, backend, socket: socket1 } = await bentoLigado()
    const filaCanal = await canalDeOutrem(PRIMEIRO, 1, 0)
    const medidoCanal = await canalDeOutrem(MEDIDO, 2, 1)
    const naPagina = medidoCanal.mensagens[0]
    const aoVivo = medidoCanal.mensagens[1]
    if (!naPagina || !aoVivo) throw new Error("faltam mensagens")

    // Setup phase: the two entries, and empty pages for all recoveries.
    // Nothing here is what we measure.
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && typeof frame.channel === "string") {
        return [pagina(String(frame.channel), [])]
      }
      return undefined
    }
    for (const [canal, welcome] of [
      [PRIMEIRO, filaCanal.welcome],
      [MEDIDO, medidoCanal.welcome],
    ] as const) {
      socket1.empurrar({ t: "channel.event", channel: canal, seq: 0, kind: "welcome", ciphertext: welcome, receivedAtMinute: 0 })
      await assentar(200)
    }
    expect(primeira.channels).toEqual(expect.arrayContaining([PRIMEIRO, MEDIDO]))
    primeira.disconnect()
    await assentar(40)

    // And the connection that matters, on the same vault.
    let helos = 0
    const { session, vault } = await reabrir(backend)
    FakeSocket.reply = (frame) => {
      if (frame.t === "hello") helos += 1
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t !== "channel.backfill" || typeof frame.afterSeq !== "number") return undefined
      /*
        The NEW connection doesn't respond to anything: this is how its recovery
        from the first channel stays waiting, and its `#catchUp` never reaches
        the measured channel. This is the exact defect condition, the "pending
        recovery" mark on the measured channel belongs to the new connection, and
        the `finally` in the old one erases it.
        */
      if (helos >= 2) return undefined
      if (frame.channel === MEDIDO) {
        // The brake engages here: writing the anchor that this page triggers gets stuck,
        // and with it the old recovery of this channel.
        backend.armado = true
        return [pagina(MEDIDO, [naPagina])]
      }
      return [pagina(String(frame.channel), [])]
    }

    /*
      Without `await`, and it's the test imitating reality.

      The `connect()` waits for `#catchUp`, and `#catchUp` is precisely what
      will get stuck in the blocked write: waiting for it here was waiting for
      what this test exists to block. In a real application, `connect()` is
      also not awaited by anyone from the moment the connection drops.
    */
    void session.connect().catch(() => {})
    /*
      Until the write is BLOCKED and the anchor of this channel is already at
      the page's `seq`.
      
      Both conditions together, not a timeout: this proves the blocked write
      belongs to this channel's recovery, `Vault.update` mutates the live
      content synchronously and only then writes, so an anchor in the right
      place with a write in progress can only be this one.
      */
    for (let volta = 0; volta < 600 && !(backend.presa && vault.contents.lastSeq[MEDIDO] === naPagina.seq); volta++) {
      await assentar(2)
    }
    expect(backend.presa).toBe(true)
    expect(vault.contents.lastSeq[MEDIDO]).toBe(naPagina.seq)

    // The connection drops, and the new one comes up: `#scheduleReconnect` is 500 to 1000 ms.
    FakeSocket.last?.close()
    for (let volta = 0; volta < 300 && helos < 2; volta++) await new Promise((r) => setTimeout(r, 20))
    expect(helos).toBeGreaterThanOrEqual(2)
    await assentar(120)

    // And only now the write releases: the old recovery's `finally` runs INSIDE
    // the new connection, which is the defect moment.
    backend.largar()
    await assentar(200)

    const socket2 = FakeSocket.last
    if (!socket2) throw new Error("sem socket novo")
    socket2.empurrar({
      t: "channel.event",
      channel: MEDIDO,
      seq: aoVivo.seq,
      kind: "application",
      ciphertext: aoVivo.ciphertext,
      receivedAtMinute: 0,
    })
    await assentar(200)

    // The measured channel's gate stays CLOSED: the flow waits for its turn.
    const corpos = (vault.contents.history[MEDIDO] ?? [])
      .filter((entrada) => entrada.payload.t === "message")
      .map((entrada) => String(entrada.payload.body))
    expect(corpos).not.toContain(aoVivo.corpo)
    expect(vault.contents.lastSeq[MEDIDO]).toBe(naPagina.seq)
  }, 120_000)

  /**
   * **THE GATE CAP OVERFLOWS AND LEAVES A MARK.**
   *
   * The cap erased the maps, emitted a line and returned, without opening a
   * hole. The line claimed the opposite of what happened: it said "recovery
   * asks the server again", and that's only true if the anchor stays behind
   * what was discarded. The argument that supported it, "while the gate is
   * closed, `#ancoraPresa` is too", was true before `#aLargar` entered
   * `#portaoFechado`, and stopped being so: during draining the gate is
   * closed and the anchor is FREE, because the two marks that `#ancoraPresa`
   * reads were already erased by `#catchUpChannel`.
   *
   * The test: the page stops at 3, an 8 MB frame arrives live as `seq` 4 and
   * overflows the cap per channel, and at 5 arrives live after the gate opens.
   * What's claimed is the anchor STAYS at 3, 4 keeps being requested on the
   * next connection, even with 5 applied. Without the hole, 5 writes the
   * anchor and 4 is never requested again: no skip, no gap, no diagnosis. If
   * it were `handshake`, it was a skipped commit.
   */
  it("o tecto do portão abre um buraco no que deita fora", async () => {
    const { session, vault, socket } = await bentoLigado()
    /*
      Four messages for five `seq`, and the count comes from the MLS rack.
      
      The `seq` is from the server and here the test chooses it, but the
      decryption order is not chosen: a skipped generation from the sender
      won't open. So the frame that overflows the cap is a `seq` 4 that
      doesn't match any message, bytes nobody will be able to read, which is
      what gets discarded, and the fourth real message enters as `seq` 5,
      after the three from the page.
      */
    const canal = await canalComHistoriaECommits(4, 0)
    const naPagina = canal.mensagens.slice(0, 3)
    const quarta = canal.mensagens[3]
    if (!quarta) throw new Error("faltam mensagens")
    const depoisDoTecto = { seq: 5, ciphertext: quarta.ciphertext, corpo: quarta.corpo }

    const linhas: string[] = []
    session.on("status", (estado) => {
      if (estado.code === "portao-no-tecto") linhas.push(estado.detail)
    })

    let pedidos = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && frame.channel === CANAL) {
        pedidos += 1
        const primeiro = pedidos === 1
        void (async () => {
          /*
            The frame that overflows the cap, at the moment the request leaves:
            the gate is closed, so it goes through `#reterAoVivo`, and an 8 MB
            `seq` 4 and one byte doesn't fit in the cap per channel
            (`RETIDAS_BYTES_POR_CANAL`, 8 MB), with the map still empty. This
            is the purest case: the only frame that gets discarded is the
            current one.
            */
          if (primeiro) {
            socket.empurrar({
              t: "channel.event",
              channel: CANAL,
              seq: 4,
              kind: "application",
              ciphertext: "A".repeat(8_000_001),
              receivedAtMinute: 0,
            })
            await assentar(30)
          }
          socket.empurrar(pagina(CANAL, primeiro ? naPagina : []))
        })()
        return undefined
      }
      return undefined
    }

    socket.empurrar({
      t: "channel.event",
      channel: CANAL,
      seq: 0,
      kind: "welcome",
      ciphertext: canal.welcome,
      receivedAtMinute: 0,
    })
    await assentar(400)

    expect(session.channels).toContain(CANAL)
    // The cap gave way, and the diagnosis names the hole: before it only said the
    // batch was discarded.
    expect(linhas.join(" ")).toContain("buraco no evento 4")
    expect(vault.contents.lastSeq[CANAL]).toBe(3)

    // And now 5 live, with the gate already open: it applies, and the anchor does NOT move.
    socket.empurrar({
      t: "channel.event",
      channel: CANAL,
      seq: depoisDoTecto.seq,
      kind: "application",
      ciphertext: depoisDoTecto.ciphertext,
      receivedAtMinute: 0,
    })
    await assentar(200)
    /*
      The write, requested by hand.

      With the anchor blocked by the hole, `#aplicarAoVivo` doesn't call
      `#rememberSeq`, and it's `#rememberSeq` that writes the vault and with
      it drains `PendingWrites.history`. In a real application the batch write
      arrives a second and a half later; here we request it, so the assertion
      is about the vault and not about a list to drain.
    */
    await session.flush()

    const corpos = (vault.contents.history[CANAL] ?? [])
      .filter((entrada) => entrada.payload.t === "message")
      .map((entrada) => String(entrada.payload.body))
    expect(corpos).toContain(depoisDoTecto.corpo)
    // Without the hole this would be 5, and 4 would stay behind silently.
    expect(vault.contents.lastSeq[CANAL]).toBe(3)
  }, 120_000)

  /**
   * **A DRAIN DOESN'T CROSS A RECONNECTION.**
   *
   * `#largarRetidas` is the third place that reads connection state inside a
   * cycle with `await` in the middle, and it was the only one of the three
   * without a generation stamp. The defect: generation 1's drain gets stuck in
   * a vault write, the socket dies, the 500 to 1000 ms reconnection runs,
   * `connect()` clears the retained frames and marks the channels again, new
   * frames arrive and get retained, and the old drain wakes up, reads the
   * map, and they are THE NEW CONNECTION'S RETAINED FRAMES. Applying them with
   * the old cursor is advancing the epoch without reading what's in between,
   * which is defect M1 all over again and exactly what the cap refuses to do.
   *
   * The test: the page stops at 1, 2 to 5 get retained, the drain blocks
   * writing the anchor for 3, the connection drops, the new one comes up and
   * DOESN'T respond to the page (so its gate stays closed), 8 and 9 arrive
   * live and get retained, and only then the write releases. What's claimed is
   * 8 and 9 didn't enter by the old drain's hand.
   */
  it("um esvaziamento preso não aplica as retidas da ligação nova", async () => {
    const { session: primeira, backend, socket: socket1 } = await bentoLigado()
    /*
      The second held frame is a COMMIT (catch-up-fast, 25/11/2026). A drained
      application frame now writes in the deferred window and the drain no longer
      waits on the disk between them; a commit still writes at once, and that write
      is where the drain blocks in the middle of its batch.
    */
    const canal = await canalDeOutremComCommit(CANAL, 2, 7, 0)
    const naPagina = canal.eventos[0]
    const retidas = canal.eventos.slice(1, 5)
    const novas = canal.eventos.slice(7, 9)
    if (!naPagina || retidas.length !== 4 || novas.length !== 2) throw new Error("faltam mensagens")
    if (retidas[1]?.kind !== "handshake") throw new Error("o segundo retido devia ser o commit")

    // Setup: the entry, and empty pages. Nothing here is what gets measured.
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && typeof frame.channel === "string") return [pagina(String(frame.channel), [])]
      return undefined
    }
    socket1.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await assentar(200)
    expect(primeira.channels).toContain(CANAL)
    primeira.disconnect()
    await assentar(40)

    // And the connection that matters, on the same vault.
    let helos = 0
    let pedidos = 0
    const { session, vault } = await reabrir(backend)
    FakeSocket.reply = (frame) => {
      if (frame.t === "hello") helos += 1
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t !== "channel.backfill") return undefined
      /*
        The NEW connection doesn't respond: this is how its recovery stays
        waiting, its `#recuperacoes` holds the gate, and frames that arrive live
        get retained in the map that the old drain will find.
      */
      if (helos >= 2) return undefined
      pedidos += 1
      const primeiro = pedidos === 1
      const actual = FakeSocket.last
      void (async () => {
        // The retained frames arrive with the gate closed, before the page is answered.
        if (primeiro && actual) {
          for (const dito of retidas) {
            actual.empurrar({
              t: "channel.event",
              channel: CANAL,
              seq: dito.seq,
              kind: dito.kind,
              ciphertext: dito.ciphertext,
              receivedAtMinute: 0,
            })
          }
          await assentar(30)
        }
        actual?.empurrar(pagina(CANAL, primeiro ? [naPagina] : []))
      })()
      return undefined
    }

    /*
      The brake engages when the anchor reaches the FIRST retained frame: the
      blocked write is then the next frame from the same batch, meaning the
      drain in the middle. It's the same technique as the test above, one step
      further along the path.
      */
    let armou = false
    // The first held frame goes to the deferred window: its anchor is in memory when
    // this returns, and the next write is the commit's, the second frame of the batch.
    const emBreve = vault.updateEmBreve.bind(vault)
    ;(vault as unknown as { updateEmBreve: Vault["updateEmBreve"] }).updateEmBreve = (mutate, janelaMs) => {
      const escrita = emBreve(mutate, janelaMs)
      if (!armou && vault.contents.lastSeq[CANAL] === retidas[0]?.seq) {
        armou = true
        backend.armado = true
      }
      return escrita
    }

    // See the note in the test above: waiting here means waiting for what will block.
    void session.connect().catch(() => {})
    for (let volta = 0; volta < 600 && !backend.presa; volta++) await assentar(2)
    expect(backend.presa).toBe(true)
    // The anchor is at the frame whose write got stuck: the drain is in the
    // middle of the batch, with the rest already out of the map and in its local
    // copy.
    expect(vault.contents.lastSeq[CANAL]).toBe(retidas[1]?.seq)

    // The connection drops, and the new one comes up: `#scheduleReconnect` is 500 to 1000 ms.
    FakeSocket.last?.close()
    for (let volta = 0; volta < 300 && helos < 2; volta++) await new Promise((r) => setTimeout(r, 20))
    expect(helos).toBeGreaterThanOrEqual(2)
    await assentar(120)

    // The frames from the NEW connection, which get retained in its map.
    const socket2 = FakeSocket.last
    if (!socket2) throw new Error("sem socket novo")
    for (const dito of novas) {
      socket2.empurrar({
        t: "channel.event",
        channel: CANAL,
        seq: dito.seq,
        kind: "application",
        ciphertext: dito.ciphertext,
        receivedAtMinute: 0,
      })
    }
    await assentar(120)

    // And only now the bulk write: the old drain wakes up INSIDE the new connection.
    backend.largar()
    await assentar(300)

    const corpos = (vault.contents.history[CANAL] ?? [])
      .filter((entrada) => entrada.payload.t === "message")
      .map((entrada) => String(entrada.payload.body))
    // What gets measured: the new connection's retained frames didn't enter by the
    // old drain's hand. Without the stamp, they both enter.
    for (const dito of novas) expect(corpos).not.toContain(dito.corpo)
    expect(novas.every((dito) => dito.kind === "application")).toBe(true)
    // And the old batch stops where the generation changed: the rest doesn't get
    // lost, because the anchor didn't pass over it and the new recovery starts at
    // the anchor.
    expect(vault.contents.lastSeq[CANAL]).toBe(retidas[1]?.seq)
  }, 120_000)

  /*
    catch-up-fast (25/11/2026). What waits at the gate is drained one frame at a
    time, and each drained application frame wrote the WHOLE vault, group export
    included: 168 ms a frame in Chromium at CPU 4x with a 402-leaf common room,
    against 3 ms for the same frame live (`scripts/catchup-large-room-run.mjs`).
    A busy room fills the gate faster than that drains it, and the person sees
    "Catching up" with lines coming in one by one for minutes. An application
    frame drained now writes in the deferred window, as a live one does; a
    commit still writes at once.
  */
  it("a drain of fifty held messages does not write the vault once per message", async () => {
    const { session, vault, socket, backend } = await bentoLigado()
    const canal = await canalComHistoriaECommits(60, 0)
    const naPagina = canal.mensagens.slice(0, 10)
    const aoVivo = canal.mensagens.slice(10)
    let escritas = 0
    const escrever = backend.write.bind(backend)
    backend.write = async (bytes: Uint8Array): Promise<void> => {
      escritas += 1
      return escrever(bytes)
    }
    let escritasAntesDaPagina = -1
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && frame.channel === CANAL) {
        void (async () => {
          // Held at the gate: they arrive while the recovery waits for its page.
          for (const dito of aoVivo) {
            socket.empurrar({ t: "channel.event", channel: CANAL, seq: dito.seq, kind: "application", ciphertext: dito.ciphertext, receivedAtMinute: 0 })
          }
          await assentar(30)
          escritasAntesDaPagina = escritas
          socket.empurrar(pagina(CANAL, naPagina))
        })()
        return undefined
      }
      return undefined
    }
    const vistas: string[] = []
    session.on("message", (m) => {
      if (m.channel === CANAL && m.payload.t === "message") vistas.push(String(m.payload.body))
    })
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await assentar(400)

    expect(session.channels).toContain(CANAL)
    expect(vistas).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(escritasAntesDaPagina).toBeGreaterThanOrEqual(0)
    // The page and the drain together: the end of the recovery writes once, and
    // the deferred window may write once more. Before this, one per held message (50+).
    expect(escritas - escritasAntesDaPagina).toBeLessThanOrEqual(4)
    // Nothing is lost on the way: in memory now, and on disk at the next write.
    await session.flush()
    const lidas = (vault.contents.history[CANAL] ?? []).filter((e) => e.payload.t === "message").map((e) => String(e.payload.body))
    expect(lidas).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(vault.contents.lastSeq[CANAL]).toBe(60)
    const reaberta = await reabrir(backend)
    expect(reaberta.vault.contents.lastSeq[CANAL]).toBe(60)
    expect((reaberta.vault.contents.history[CANAL] ?? []).filter((e) => e.payload.t === "message")).toHaveLength(60)
  }, 120_000)
})

/**
 * Catch-up pages that come late, and a reconnect in the middle of one.
 *
 * On a phone link a heavy page can take longer than the page wait. The pass
 * then stopped with nothing scheduled, the next live frame moved the anchor over
 * what was never read, and the late page could still pair with another wait on
 * the same channel. A reconnect in the middle of a page left the channel held
 * until the whole catch-up of the new connection ended.
 */
describe("páginas de recuperação que chegam tarde", () => {
  const espera = Session.ESPERA_DA_PAGINA_MS
  const emTransito = Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS
  const pausa = Session.PAUSA_ENTRE_PASSAGENS_MS
  const paginas = Session.PAGINAS_POR_PASSAGEM
  const eventosPorPagina = Session.EVENTOS_POR_PAGINA

  afterEach(() => {
    Session.ESPERA_DA_PAGINA_MS = espera
    Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS = emTransito
    Session.PAUSA_ENTRE_PASSAGENS_MS = pausa
    Session.PAGINAS_POR_PASSAGEM = paginas
    Session.EVENTOS_POR_PAGINA = eventosPorPagina
  })

  type Guardado = { seq: number; kind?: "application" | "handshake"; ciphertext: string }

  /** What a server that holds `eventos` answers to one `channel.backfill`, with its `ref` echoed. */
  function responder(canal: string, eventos: Guardado[], frame: Sent): unknown {
    const depois = eventos.filter((evento) => evento.seq > Number(frame.afterSeq))
    const limite = Number(frame.limit)
    return {
      t: "channel.backfill.page",
      channel: canal,
      more: depois.length > limite,
      events: depois.slice(0, limite).map((evento) => ({
        seq: evento.seq,
        kind: evento.kind ?? "application",
        ciphertext: evento.ciphertext,
        receivedAtMinute: 0,
      })),
      ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
    }
  }

  const dormir = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  async function ateQue(predicado: () => boolean, prazoMs: number): Promise<void> {
    const fim = Date.now() + prazoMs
    while (!predicado() && Date.now() < fim) await dormir(20)
  }

  const corposEm = (vault: Vault, canal: string): string[] =>
    (vault.contents.history[canal] ?? []).filter((e) => e.payload.t === "message").map((e) => String(e.payload.body))

  const ePedidoDeRecuperacao = (frame: Sent, canal: string): boolean =>
    frame.t === "channel.backfill" && frame.channel === canal && typeof frame.afterSeq === "number" && Number(frame.limit) > 1

  it("a page timeout schedules another pass, from the same anchor (A-012)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 300
    Session.PAUSA_ENTRE_PASSAGENS_MS = 100
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 4, 0)
    const pedidos: number[] = []
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      pedidos.push(Number(frame.afterSeq))
      // The first page never comes in time: a link too slow for the wait.
      if (pedidos.length === 1) return undefined
      return [responder(CANAL, canal.mensagens, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })

    await ateQue(() => corposEm(vault, CANAL).length === 4, 5_000)
    expect(pedidos.length).toBeGreaterThanOrEqual(2)
    expect(pedidos[1]).toBe(pedidos[0])
    expect(corposEm(vault, CANAL)).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(vault.contents.lastSeq[CANAL]).toBe(4)
  }, 30_000)

  /*
    A-096. One event with a large inline image is a page of several MB: on a
    phone link it takes longer than the page wait, with nothing else arriving.
    The pass asked for the same page again, the late page went to no wait, and
    after three tries the channel stopped for the connection.
  */
  it("a page slower than the page wait, with nothing else on the socket, is taken without asking again (A-096)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 300
    Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS = 3_000
    Session.PAUSA_ENTRE_PASSAGENS_MS = 100
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 3, 0)
    const pedidos: number[] = []
    /*
      A slow link delivers in order: from the moment the page starts draining,
      every later answer lands after it. `livreEm` is when the link is free again.
    */
    let livreEm = 0
    const emOrdem = (resposta: unknown): void => {
      const naquele = FakeSocket.last
      const quando = Math.max(Date.now(), livreEm) + 1
      livreEm = quando
      setTimeout(() => naquele?.empurrar(resposta), quando - Date.now())
    }
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) {
        if (livreEm <= Date.now()) return base
        for (const resposta of base) emOrdem(resposta)
        return undefined
      }
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      pedidos.push(Number(frame.afterSeq))
      // The page drains for three page waits, and lands whole.
      livreEm = Math.max(Date.now(), livreEm) + Session.ESPERA_DA_PAGINA_MS * 3
      emOrdem(responder(CANAL, canal.mensagens, frame))
      return undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => corposEm(vault, CANAL).length === 3, 5_000)
    expect(corposEm(vault, CANAL)).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(pedidos).toHaveLength(1)
  }, 30_000)

  it("a server that never answers a channel is asked again only a few times per connection (A-012)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 100
    Session.PAUSA_ENTRE_PASSAGENS_MS = 50
    // Silence is also what a large page in transit looks like: the extension is bounded (A-096).
    Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS = 150
    const { socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 1, 0)
    let pedidos = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) pedidos += 1
      return undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await dormir(2_500)
    expect(pedidos).toBe(1 + Session.ESPERAS_ESGOTADAS_POR_LIGACAO)
  }, 30_000)

  it("a live frame after the last retry does not move the anchor over what was never read (I-1)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 100
    Session.PAUSA_ENTRE_PASSAGENS_MS = 50
    Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS = 150
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 5, 0)
    const aoVivo = canal.mensagens[4]!
    const limits: number[] = []
    let answers = false
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      limits.push(Number(frame.limit))
      return answers ? [responder(CANAL, canal.mensagens, frame)] : undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => limits.length === 1 + Session.ESPERAS_ESGOTADAS_POR_LIGACAO, 5_000)
    await dormir(400)
    // Each try asked for less than the one before.
    expect(limits).toEqual([200, 50, 12, 3])

    answers = true
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: aoVivo.seq, kind: "application", ciphertext: aoVivo.ciphertext, receivedAtMinute: 0 })
    // The live frame is the sign that the link works again: the same connection reads the rest.
    await ateQue(() => corposEm(vault, CANAL).length === 5, 5_000)
    expect(corposEm(vault, CANAL)).toHaveLength(5)
    await ateQue(() => vault.contents.lastSeq[CANAL] === 5, 5_000)
    expect(vault.contents.lastSeq[CANAL]).toBe(5)
  }, 30_000)

  it("and if the link never works again, the next connection asks from before the hole (I-1)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 100
    Session.PAUSA_ENTRE_PASSAGENS_MS = 50
    Session.ESPERA_DA_PAGINA_EM_TRANSITO_MS = 150
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 5, 0)
    const aoVivo = canal.mensagens[4]!
    let requests = 0
    let answers = false
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      requests += 1
      return answers ? [responder(CANAL, canal.mensagens, frame)] : undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => requests === 1 + Session.ESPERAS_ESGOTADAS_POR_LIGACAO, 5_000)
    await dormir(400)
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: aoVivo.seq, kind: "application", ciphertext: aoVivo.ciphertext, receivedAtMinute: 0 })
    await dormir(400)
    expect(vault.contents.lastSeq[CANAL] ?? -1).toBeLessThan(1)

    answers = true
    const old = FakeSocket.last
    old?.close()
    await ateQue(() => corposEm(vault, CANAL).length === 5, 8_000)
    expect(corposEm(vault, CANAL)).toHaveLength(5)
  }, 30_000)

  it("a live frame after a page timeout does not move the anchor over the unread range (A-011)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 300
    Session.PAUSA_ENTRE_PASSAGENS_MS = 100
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 5, 0)
    const aoVivo = canal.mensagens[4]
    if (!aoVivo) throw new Error("falta a mensagem ao vivo")
    const pedidos: number[] = []
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      pedidos.push(Number(frame.afterSeq))
      if (pedidos.length === 1) return undefined
      return [responder(CANAL, canal.mensagens, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => pedidos.length > 0, 3_000)
    // The page wait has died and the gate is open. A live frame arrives.
    await dormir(Session.ESPERA_DA_PAGINA_MS + 30)
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: aoVivo.seq, kind: "application", ciphertext: aoVivo.ciphertext, receivedAtMinute: 0 })
    await dormir(40)
    // The anchor stays before the four that were never read.
    expect(vault.contents.lastSeq[CANAL] ?? -1).toBeLessThan(1)

    await ateQue(() => corposEm(vault, CANAL).length === 5, 5_000)
    expect([...corposEm(vault, CANAL)].sort()).toEqual(canal.mensagens.map((dito) => dito.corpo).sort())
    expect(vault.contents.lastSeq[CANAL]).toBe(aoVivo.seq)
  }, 30_000)

  it("a late catch-up page does not erase a recorded gap (A-011)", async () => {
    Session.ESPERA_DA_PAGINA_MS = 300
    Session.PAUSA_ENTRE_PASSAGENS_MS = 100
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 3, 0)
    let servidos = canal.mensagens.slice(0, 2)
    let atrasar = false
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t !== "channel.backfill" || frame.channel !== CANAL) return undefined
      // The one-event request for a gap: the server stays silent.
      if (Number(frame.limit) === 1) return undefined
      if (atrasar) {
        atrasar = false
        const naquele = FakeSocket.last
        const resposta = responder(CANAL, servidos, frame)
        setTimeout(() => naquele?.empurrar(resposta), Session.ESPERA_DA_PAGINA_MS + 80)
        return undefined
      }
      return [responder(CANAL, servidos, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => corposEm(vault, CANAL).length === 2, 5_000)
    expect(vault.contents.lastSeq[CANAL]).toBe(2)

    // A gap recorded on an earlier connection, below the anchor, and one more
    // event on the server. The next connection's first page comes late.
    // At seq 0 (the Welcome, never a stored entry): since 1.3.42 a gap whose seq a stored entry holds is healed.
    vault.contents.lacunas = { [CANAL]: [{ seq: 0, minuto: Math.floor(Date.now() / 60_000) }] }
    servidos = canal.mensagens
    atrasar = true
    const antigo = FakeSocket.last
    antigo?.close()
    await ateQue(() => FakeSocket.last !== antigo, 3_000)
    await dormir(Session.ESPERA_DA_PAGINA_MS + 500)

    // The late page was not taken as the answer to the gap request.
    expect(vault.contents.lacunas?.[CANAL]?.map((lacuna) => lacuna.seq)).toEqual([0])
  }, 30_000)

  it("a reconnect while a page is still being read: the new connection recovers the channel itself (A-016)", async () => {
    const PRIMEIRO = "!fila:localhost:8448"
    const MEDIDO = "!medido:localhost:8448"
    const { session: primeira, backend, socket: socket1 } = await bentoLigado()
    const filaCanal = await canalDeOutrem(PRIMEIRO, 1, 0)
    const medidoCanal = await canalDeOutrem(MEDIDO, 2, 1)
    const naPagina = medidoCanal.mensagens[0]
    const aoVivo = medidoCanal.mensagens[1]
    if (!naPagina || !aoVivo) throw new Error("faltam mensagens")

    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (frame.t === "channel.backfill" && typeof frame.channel === "string") return [pagina(String(frame.channel), [])]
      return undefined
    }
    for (const [canal, welcome] of [
      [PRIMEIRO, filaCanal.welcome],
      [MEDIDO, medidoCanal.welcome],
    ] as const) {
      socket1.empurrar({ t: "channel.event", channel: canal, seq: 0, kind: "welcome", ciphertext: welcome, receivedAtMinute: 0 })
      await assentar(200)
    }
    expect(primeira.channels).toEqual(expect.arrayContaining([PRIMEIRO, MEDIDO]))
    primeira.disconnect()
    await assentar(40)

    /*
      The brake: `cederAVez` gives the page a turn through `scheduler.yield`
      when it exists, and with no slice every event yields. Armed, the next yield
      waits, so the old recovery stops INSIDE its page, before its `finally`,
      as a page of heavy events does on a phone.
    */
    const fatia = Session.FATIA_DA_RECUPERACAO_MS
    const global = globalThis as { scheduler?: unknown }
    const agendador = global.scheduler
    let armado = false
    let presa = false
    let largar: (() => void) | null = null
    global.scheduler = {
      yield: (): Promise<void> => {
        if (!armado) return Promise.resolve()
        armado = false
        presa = true
        return new Promise<void>((resolve) => {
          largar = () => {
            presa = false
            resolve()
          }
        })
      },
    }
    Session.FATIA_DA_RECUPERACAO_MS = -1
    try {
      let helos = 0
      const { session, vault } = await reabrir(backend)
      FakeSocket.reply = (frame) => {
        if (frame.t === "hello") helos += 1
        const base = respostaBase(frame)
        if (base) return base
        if (frame.t !== "channel.backfill" || typeof frame.afterSeq !== "number") return undefined
        if (helos >= 2) {
          // The new connection: the other channel's page never comes, so its wait
          // runs the full time. The measured channel is answered at once.
          if (frame.channel === PRIMEIRO) return undefined
          return [pagina(MEDIDO, [])]
        }
        if (frame.channel === MEDIDO) {
          armado = true
          return [pagina(MEDIDO, [naPagina])]
        }
        return [pagina(String(frame.channel), [])]
      }
      void session.connect().catch(() => {})
      await ateQue(() => presa, 5_000)
      expect(presa).toBe(true)

      // The socket drops while the page is still being read, and a new connection comes up.
      FakeSocket.last?.close()
      for (let volta = 0; volta < 300 && helos < 2; volta++) await dormir(20)
      expect(helos).toBeGreaterThanOrEqual(2)
      const socket2 = FakeSocket.last
      if (!socket2) throw new Error("sem socket novo")
      // The new connection's catch-up is running: it already asked for the other channel.
      await ateQue(() => socket2.sent.some((frame) => frame.t === "channel.backfill" && frame.channel === PRIMEIRO), 3_000)
      expect(socket2.sent.some((frame) => frame.t === "channel.backfill" && frame.channel === PRIMEIRO)).toBe(true)
      await assentar(60)
      ;(largar as (() => void) | null)?.()
      await dormir(100)

      socket2.empurrar({ t: "channel.event", channel: MEDIDO, seq: aoVivo.seq, kind: "application", ciphertext: aoVivo.ciphertext, receivedAtMinute: 0 })
      // It applies when the measured channel's own recovery ends, not when the
      // other channel's page wait ends (10 s).
      await ateQue(() => corposEm(vault, MEDIDO).includes(aoVivo.corpo), 3_000)
      expect(corposEm(vault, MEDIDO)).toContain(aoVivo.corpo)
    } finally {
      Session.FATIA_DA_RECUPERACAO_MS = fatia
      global.scheduler = agendador
    }
  }, 60_000)

  it("a deaf device more than one pass behind a hole does not read the same pages again (A-019)", async () => {
    Session.PAGINAS_POR_PASSAGEM = 2
    Session.EVENTOS_POR_PAGINA = 5
    Session.PAUSA_ENTRE_PASSAGENS_MS = 100
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalDeOutremComCommit(CANAL, 0, 30, 0)
    // The commit at seq 1 is gone from the server: all that follows is from an
    // epoch this device never entered.
    const servidos = canal.eventos.filter((evento) => evento.kind === "application")
    const pedidos: number[] = []
    const buracosAnunciados: string[] = []
    session.on("status", (estado) => {
      if (estado.code === "epoch-gap") buracosAnunciados.push(estado.detail)
    })
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      pedidos.push(Number(frame.afterSeq))
      return [responder(CANAL, servidos, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => pedidos.length > 0, 3_000)
    await dormir(2_000)

    // One pass on this connection, and the hole waits for the next one.
    expect(pedidos.length).toBeLessThanOrEqual(Session.PAGINAS_POR_PASSAGEM)
    expect(vault.contents.lastSeq[CANAL] ?? -1).toBeLessThan(2)
    // And one diagnostic line for the hole, not one per event.
    expect(buracosAnunciados).toHaveLength(1)
  }, 30_000)

  /** The history cap's refusal: no events, and when to ask again. */
  const recusa = (canal: string, frame: Sent, retryAfterMs: number): unknown => ({
    t: "channel.backfill.page",
    channel: canal,
    events: [],
    more: true,
    retryAfterMs,
    ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
  })

  it("a refusal on a new connection is retried while the old timer was pending (A-074)", async () => {
    const { vault, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 4, 0)
    // The first connection is refused for a long time, the next one for a short time.
    const recusas = [20_000, 200]
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      const espera = recusas.shift()
      if (espera !== undefined) return [recusa(CANAL, frame, espera)]
      return [responder(CANAL, canal.mensagens, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => recusas.length === 1, 3_000)
    expect(recusas).toHaveLength(1)

    // The socket drops while the first connection's retry is still pending.
    const antigo = FakeSocket.last
    antigo?.close()
    await ateQue(() => FakeSocket.last !== antigo && recusas.length === 0, 5_000)
    expect(recusas).toHaveLength(0)

    // The new connection asks again after its own short wait, not after the old one.
    await ateQue(() => corposEm(vault, CANAL).length === 4, 6_000)
    expect(corposEm(vault, CANAL)).toEqual(canal.mensagens.map((dito) => dito.corpo))
    expect(vault.contents.lastSeq[CANAL]).toBe(4)
  }, 30_000)

  it("refused channels retry spread over more than one second, not at one instant (A-124)", async () => {
    const { socket } = await bentoLigado()
    const nomes = Array.from({ length: 6 }, (_, i) => `!recusado${i}:localhost:8448`)
    const canais = []
    for (const [i, nome] of nomes.entries()) canais.push(await canalDeOutrem(nome, 1, i))
    const recusados = new Set<string>()
    const repetidosEm = new Map<string, number>()
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      const nome = String(frame.channel)
      const i = nomes.indexOf(nome)
      const dados = canais[i]
      if (!dados || !ePedidoDeRecuperacao(frame, nome)) return undefined
      if (!recusados.has(nome)) {
        recusados.add(nome)
        return [recusa(nome, frame, 200)]
      }
      if (!repetidosEm.has(nome)) repetidosEm.set(nome, Date.now())
      return [responder(nome, dados.mensagens, frame)]
    }
    for (const [i, nome] of nomes.entries()) {
      const dados = canais[i]
      if (!dados) throw new Error("falta o canal")
      socket.empurrar({ t: "channel.event", channel: nome, seq: 0, kind: "welcome", ciphertext: dados.welcome, receivedAtMinute: 0 })
    }
    await ateQue(() => repetidosEm.size === nomes.length, 10_000)
    expect(repetidosEm.size).toBe(nomes.length)
    const instantes = [...repetidosEm.values()]
    // Told the same moment, the channels do not all ask again at that moment.
    expect(Math.max(...instantes) - Math.min(...instantes)).toBeGreaterThan(300)
  }, 30_000)

  it("a commit of the joined epoch numbered below the Welcome is fetched and applied (review of 1.3.35)", async () => {
    const { session, socket } = await bentoLigado()
    // C1 adds Bento (epoch 0 -> 1); C2, by the owner, adds someone else (1 -> 2) and the
    // server numbers it BEFORE Bento's Welcome W1; then a line in epoch 2.
    const dono = generateIdentity(CASA)
    let grupo = await createChannel(dono, CANAL)
    const bento = keyPackagesPublicados(socket)[0]
    if (!bento) throw new Error("faltam key packages do Bento")
    const convite = await addMembers(grupo, [decodeKeyPackage(bento)])
    grupo = convite.session
    const figurante = (await generateKeyPackages(generateIdentity(CASA), 1))[0]
    if (!figurante) throw new Error("sem pacote para o figurante")
    const c2 = await addMembers(grupo, [figurante.publicPackage])
    grupo = c2.session
    const dito = await encryptPayload(grupo, texto("dito na epoch 2"))
    const eventos: Guardado[] = [
      { seq: 1, kind: "handshake", ciphertext: toBase64(convite.commit) },
      { seq: 2, kind: "handshake", ciphertext: toBase64(c2.commit) },
      // seq 3 is the Welcome, targeted: it is not in the channel's pages.
      { seq: 4, kind: "application", ciphertext: toBase64(dito.ciphertext) },
    ]
    const epocas: string[] = []
    session.on("epoch", (evento) => {
      if (evento.channel === CANAL) epocas.push(evento.epoch)
    })
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      return [responder(CANAL, eventos, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 3, kind: "welcome", ciphertext: toBase64(convite.welcome), receivedAtMinute: 0 })

    await ateQue(() => corposEm(session.vault, CANAL).includes("dito na epoch 2"), 8_000)
    expect(epocas).toContain("2")
    expect(corposEm(session.vault, CANAL)).toEqual(["dito na epoch 2"])
    expect(session.vault.contents.lastSeq[CANAL]).toBe(4)
  }, 30_000)

  it("a reconnect while a Welcome inside the channel's own recovery is being accepted does not leave the channel waiting (review of 1.3.35)", async () => {
    const { session, socket, backend } = await bentoLigado()
    // Bento is in X already (Welcome A, key package 0), and recovered it.
    const primeiro = await canalDeOutrem(CANAL, 0, 0)
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) return [pagina(CANAL, [])]
      return undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: primeiro.welcome, receivedAtMinute: 0 })
    await ateQue(() => session.channels.includes(CANAL) && !session.aRecuperar(CANAL), 5_000)
    expect(session.channels).toContain(CANAL)

    // A reseat Welcome B (key package 1) waits in X's history, and a line in B's group after it.
    const dono = generateIdentity(CASA)
    let grupo = await createChannel(dono, CANAL)
    const pacote = keyPackagesPublicados(socket)[1]
    if (!pacote) throw new Error("falta o key package 1 do Bento")
    // The channel moved on without Bento (1.4.20, G-2): without a commit he could not apply, this Welcome would wait.
    const outro = (await generateKeyPackages(generateIdentity(CASA), 1))[0]!
    grupo = (await addMembers(grupo, [outro.publicPackage])).session
    const convite = await addMembers(grupo, [decodeKeyPackage(pacote)])
    grupo = convite.session
    const aoVivo = await encryptPayload(grupo, texto("depois da troca de ligação"))

    let helos = 0
    let servida = false
    FakeSocket.reply = (frame) => {
      if (frame.t === "hello") helos += 1
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      if (!servida) {
        servida = true
        // The next vault write (inside `#acceptWelcome`) is held: the recovery stops inside the Welcome.
        backend.armado = true
        return [
          {
            t: "channel.backfill.page",
            channel: CANAL,
            more: false,
            events: [
              { seq: 4, kind: "handshake", ciphertext: toBase64(convite.commit), receivedAtMinute: 0 },
              { seq: 5, kind: "welcome", ciphertext: toBase64(convite.welcome), receivedAtMinute: 0 },
            ],
            ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
          },
        ]
      }
      return [responder(CANAL, [], frame)]
    }
    // The old connection's recovery of X reads the Welcome.
    const primeiraLigacao = FakeSocket.last
    primeiraLigacao?.close()
    await ateQue(() => backend.presa, 8_000)
    expect(backend.presa).toBe(true)

    // The connection is replaced while `#acceptWelcome` runs inside X's recovery.
    const antes = helos
    const segundaLigacao = FakeSocket.last
    segundaLigacao?.close()
    await ateQue(() => helos > antes && FakeSocket.last !== segundaLigacao, 8_000)
    const terceira = FakeSocket.last
    if (!terceira) throw new Error("sem socket novo")
    await assentar(60)
    backend.largar()

    // Both settle, and X recovers on the new connection: a live line in B's group applies.
    await ateQue(() => !session.aRecuperar(CANAL), 10_000)
    expect(session.aRecuperar(CANAL)).toBe(false)
    terceira.empurrar({ t: "channel.event", channel: CANAL, seq: 6, kind: "application", ciphertext: toBase64(aoVivo.ciphertext), receivedAtMinute: 0 })
    await ateQue(() => corposEm(session.vault, CANAL).includes("depois da troca de ligação"), 5_000)
    expect(corposEm(session.vault, CANAL)).toContain("depois da troca de ligação")
  }, 60_000)

  it("reset() drops the sends kept without an echo: no plaintext payload outlives a lock (review of 1.3.37)", async () => {
    const { session, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 0, 0)
    FakeSocket.reply = (frame) => {
      // No echo for a send: it stays waiting, as on a stalled socket.
      if (frame.t === "channel.send") return undefined
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) return [responder(CANAL, [], frame)]
      return undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => session.channels.includes(CANAL) && !session.aRecuperar(CANAL), 5_000)
    const envios = (): number => socket.sent.filter((frame) => frame.t === "channel.send" && frame.kind === "application").length
    await dormir(300)
    const antes = envios()
    let erro: unknown = null
    void session.send(CANAL, texto("segredo por enviar"), { daPessoa: true }).catch((e: unknown) => {
      erro = e
    })
    await ateQue(() => envios() > antes || erro !== null, 5_000)
    expect(erro).toBeNull()
    expect(envios()).toBeGreaterThan(antes)

    session.disconnect()
    expect(session.ritmoDosEnvios().semEco).toBeGreaterThan(0)
    session.reset()
    expect(session.ritmoDosEnvios().semEco).toBe(0)
    expect(session.ritmoDosEnvios().porRepetir).toBe(0)
  }, 30_000)

  it("a media disk write that never ends does not stop the catch-up (review of 1.3.37)", async () => {
    const espera = Session.ESPERA_DO_ARMAZEM_MS
    Session.ESPERA_DO_ARMAZEM_MS = 300
    // A disk whose writes never finish: a hung IndexedDB transaction.
    class DiscoPreso extends ArmazemEmMemoria {
      override escrever(): Promise<void> {
        return new Promise<void>(() => {})
      }
    }
    try {
      const vault = new Vault(new MemoryBackend())
      await vault.create("frase-passe")
      const session = new Session(vault, { armazem: new DiscoPreso() })
      abertas.push(session)
      await session.createIdentity("localhost:8448")
      await session.connect()
      await assentar(20)
      const socket = FakeSocket.last
      if (!socket) throw new Error("sem socket")
      await session.armazem.abrir().catch(() => {})
      for (let i = 0; i < 5; i++) {
        const tamanho = 3_000_000
        const ref: RefDeMedia = {
          v: 1,
          k: toBase64(Uint8Array.from(randomBytes(32))),
          n: toBase64(Uint8Array.from(randomBytes(24))),
          b: tamanho,
          t: "image/png",
          f: "bytes",
          p: "data:image/png;base64,",
          c: "original",
          at: Date.now(),
        }
        session.armazem.absorver(Uint8Array.from(randomBytes(tamanho)), ref, toBase64(Uint8Array.from(randomBytes(32))))
      }
      expect(session.armazem.bytesPendentes()).toBeGreaterThan(TECTOS_DO_ARMAZEM.pendentesMaxBytes)

      const canal = await canalDeOutrem(CANAL, 2, 0)
      FakeSocket.reply = (frame) => {
        const base = respostaBase(frame)
        if (base) return base
        if (ePedidoDeRecuperacao(frame, CANAL)) return [responder(CANAL, canal.mensagens, frame)]
        return undefined
      }
      socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
      await ateQue(() => corposEm(session.vault, CANAL).length === 2, 8_000)
      expect(corposEm(session.vault, CANAL)).toEqual(canal.mensagens.map((dito) => dito.corpo))
    } finally {
      Session.ESPERA_DO_ARMAZEM_MS = espera
    }
  }, 30_000)

  it("Welcomes of a paced resync that come after the first batch are opened before a stuck ring is reset (review of 1.3.36)", async () => {
    const maximo = Session.KEY_PACKAGES_LOCAIS_MAX
    const esperaDoAnel = Session.ESPERA_ANTES_DE_REINICIAR_O_ANEL_MS
    Session.ESPERA_ANTES_DE_REINICIAR_O_ANEL_MS = 100
    try {
      const { session: primeira, backend, socket } = await bentoLigado()
      const publicados = socket.sent.filter((frame) => frame.t === "keypackage.publish").flatMap((frame) => frame.packages as string[])
      // The ring at its cap with what was published: a pool emptied on the server makes it stuck.
      Session.KEY_PACKAGES_LOCAIS_MAX = publicados.length
      // Five channels invite Bento with his OLDEST packages: the halves a reset drops.
      const nomes = Array.from({ length: 5 }, (_, i) => `!tardio${i}:localhost:8448`)
      const convites: string[] = []
      for (const [i, nome] of nomes.entries()) {
        const pacote = publicados[i]
        if (!pacote) throw new Error("faltam key packages")
        const grupo = await createChannel(generateIdentity(CASA), nome)
        convites.push(toBase64((await addMembers(grupo, [decodeKeyPackage(fromBase64(pacote))])).welcome))
      }
      primeira.disconnect()
      await assentar(40)

      const { session } = await reabrir(backend)
      FakeSocket.reply = (frame) => {
        if (frame.t === "hello") return [{ t: "hello.ok", version: 1, capabilities: [CAPACIDADE_FIM_DO_RESYNC], retentionDays: 30 }]
        if (frame.t === "ping") return [{ t: "pong" }]
        if (frame.t === "welcome.resync") {
          // A first batch of 20 dead Welcomes now; the five real ones after the pong, then the end.
          const lote = Array.from({ length: 20 }, (_, i) => ({
            t: "channel.event",
            channel: `!morto${i}:localhost:8448`,
            seq: i,
            kind: "welcome",
            ciphertext: toBase64(Uint8Array.from(randomBytes(64))),
            receivedAtMinute: 0,
          }))
          const tarde = FakeSocket.last
          setTimeout(() => {
            for (const [i, nome] of nomes.entries()) {
              tarde?.empurrar({ t: "channel.event", channel: nome, seq: 0, kind: "welcome", ciphertext: convites[i], receivedAtMinute: 0 })
            }
            tarde?.empurrar({ t: "welcome.resync.done", count: 25 })
          }, 2_500)
          // The server's nudge: the pool is empty, and the ring is at its cap.
          return [{ t: "keypackage.low", remaining: 0 }, ...lote]
        }
        const base = respostaBase(frame)
        if (base) return base
        if (frame.t === "channel.backfill") return [responder(String(frame.channel), [], frame)]
        return undefined
      }
      await session.connect()
      await ateQue(() => nomes.every((nome) => session.channels.includes(nome)), 10_000)
      expect(nomes.filter((nome) => !session.channels.includes(nome))).toEqual([])
    } finally {
      Session.KEY_PACKAGES_LOCAIS_MAX = maximo
      Session.ESPERA_ANTES_DE_REINICIAR_O_ANEL_MS = esperaDoAnel
    }
  }, 60_000)

  /** Sends a person's message and says how long it took to leave, or `null` if it did not leave in `prazoMs`. */
  async function enviarDaPessoa(session: Session, socket: FakeSocket, canal: string, prazoMs: number): Promise<number | null> {
    const antes = socket.sent.filter((frame) => frame.t === "channel.send" && frame.channel === canal && frame.kind === "application").length
    const desde = Date.now()
    const envio = session.send(canal, texto("escrita durante a recuperação"), { daPessoa: true }).then(() => Date.now() - desde)
    const prazo = dormir(prazoMs).then(() => null)
    const levou = await Promise.race([envio, prazo])
    if (levou === null) return null
    const depois = socket.sent.filter((frame) => frame.t === "channel.send" && frame.channel === canal && frame.kind === "application").length
    return depois > antes ? levou : null
  }

  it("a person's send is not held behind a catch-up the server paces with retryAfterMs (review of 1.3.35)", async () => {
    const { session, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 2, 0)
    let recusadas = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      // The history budget is spent for half an hour: every page is refused.
      recusadas += 1
      return [recusa(CANAL, frame, 30 * 60_000)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => recusadas > 0 && session.aRecuperar(CANAL) && session.channels.includes(CANAL), 5_000)
    await assentar()
    expect(recusadas).toBeGreaterThan(0)
    // The box still says the channel is catching up...
    expect(session.aRecuperar(CANAL)).toBe(true)
    // ...but the person's message goes out now, not in half an hour.
    const levou = await enviarDaPessoa(session, socket, CANAL, 10_000)
    expect(levou).not.toBeNull()
    expect(levou as number).toBeLessThan(Session.ESPERA_DA_PESSOA_MS)
  }, 30_000)

  it("a person's send waits at most ESPERA_DA_PESSOA_MS behind a catch-up that does not end (review of 1.3.35)", async () => {
    const bound = Session.ESPERA_DA_PESSOA_MS
    Session.ESPERA_DA_PESSOA_MS = 800
    // A page that never comes, and a long wait for it: the catch-up stays open for the whole test.
    Session.ESPERA_DA_PAGINA_MS = 60_000
    try {
      const { session, socket } = await bentoLigado()
      const canal = await canalDeOutrem(CANAL, 1, 0)
      let pedidos = 0
      FakeSocket.reply = (frame) => {
        const base = respostaBase(frame)
        if (base) return base
        if (ePedidoDeRecuperacao(frame, CANAL)) pedidos += 1
        return undefined
      }
      socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
      await ateQue(() => pedidos > 0 && session.channels.includes(CANAL), 5_000)
      expect(session.aRecuperar(CANAL)).toBe(true)
      const levou = await enviarDaPessoa(session, socket, CANAL, 8_000)
      expect(levou).not.toBeNull()
      expect(levou as number).toBeGreaterThanOrEqual(700)
      expect(levou as number).toBeLessThan(4_000)
    } finally {
      Session.ESPERA_DA_PESSOA_MS = bound
    }
  }, 30_000)

  /** Runs `envio` and says how long it took until an application frame for `canal` left, or `null` if none left in `prazoMs`. */
  async function quantoEsperou(socket: FakeSocket, canal: string, envio: () => Promise<unknown>, prazoMs: number): Promise<number | null> {
    const antes = socket.sent.filter((frame) => frame.t === "channel.send" && frame.channel === canal && frame.kind === "application").length
    const desde = Date.now()
    const levou = await Promise.race([envio().then(() => Date.now() - desde), dormir(prazoMs).then(() => null)])
    if (levou === null) return null
    const depois = socket.sent.filter((frame) => frame.t === "channel.send" && frame.channel === canal && frame.kind === "application").length
    return depois > antes ? levou : null
  }

  it("a delete and a comment from the interface wait like a message: the same bound, never uncapped (P-04 with 1.3.38)", async () => {
    const bound = Session.ESPERA_DA_PESSOA_MS
    Session.ESPERA_DA_PESSOA_MS = 800
    Session.ESPERA_DA_PAGINA_MS = 60_000
    try {
      const { session, socket } = await bentoLigado()
      const canal = await canalDeOutrem(CANAL, 1, 0)
      let pedidos = 0
      FakeSocket.reply = (frame) => {
        const base = respostaBase(frame)
        if (base) return base
        if (ePedidoDeRecuperacao(frame, CANAL)) pedidos += 1
        return undefined
      }
      socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
      await ateQue(() => pedidos > 0 && session.channels.includes(CANAL), 5_000)
      expect(session.aRecuperar(CANAL)).toBe(true)
      // The catch-up never ends: each waits the person's bound, then goes out.
      for (const envio of [() => session.deleteComment(CANAL, "alvo-de-teste"), () => session.commentOnPost(CANAL, "alvo-de-teste", "um comentario")]) {
        const levou = await quantoEsperou(socket, CANAL, envio, 8_000)
        expect(levou).not.toBeNull()
        expect(levou as number).toBeGreaterThanOrEqual(700)
        expect(levou as number).toBeLessThan(4_000)
      }
    } finally {
      Session.ESPERA_DA_PESSOA_MS = bound
    }
  }, 30_000)

  it("a delete and a comment from the interface are not held behind a catch-up the server paces (P-04 with 1.3.38)", async () => {
    const { session, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 2, 0)
    let recusadas = 0
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      recusadas += 1
      return [recusa(CANAL, frame, 30 * 60_000)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => recusadas > 0 && session.aRecuperar(CANAL) && session.channels.includes(CANAL), 5_000)
    await assentar()
    expect(session.aRecuperar(CANAL)).toBe(true)
    for (const envio of [() => session.deleteComment(CANAL, "alvo-de-teste"), () => session.commentOnPost(CANAL, "alvo-de-teste", "um comentario")]) {
      const levou = await quantoEsperou(socket, CANAL, envio, 10_000)
      expect(levou).not.toBeNull()
      expect(levou as number).toBeLessThan(Session.ESPERA_DA_PESSOA_MS)
    }
  }, 30_000)

  it("a connection that dies during catch-up runs no later handshake step (A-125)", async () => {
    const { session, socket } = await bentoLigado()
    const canal = await canalDeOutrem(CANAL, 1, 0)
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (!ePedidoDeRecuperacao(frame, CANAL)) return undefined
      return [responder(CANAL, canal.mensagens, frame)]
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => corposEm(session.vault, CANAL).length === 1, 5_000)

    // From here the server answers no catch-up page: every handshake stays in its catch-up.
    FakeSocket.reply = (frame) => respostaBase(frame)
    const primeira = Session.CAIXA_PRIMEIRA_MS
    Session.CAIXA_PRIMEIRA_MS = 1_500
    let caixas = 0
    const recolher = session.recolherDenuncias.bind(session)
    session.recolherDenuncias = (...args: Parameters<Session["recolherDenuncias"]>) => {
      caixas += 1
      return recolher(...args).catch(() => {})
    }
    // The dead connection's page wait runs out at once, then its handshake goes on.
    Session.ESPERA_DA_PAGINA_MS = 300
    try {
      // The next connection dies while it waits for its first page.
      const antigo = FakeSocket.last
      antigo?.close()
      await ateQue(() => FakeSocket.last !== antigo, 5_000)
      const segundo = FakeSocket.last
      await ateQue(() => segundo?.sent.some((frame) => ePedidoDeRecuperacao(frame, CANAL)) ?? false, 3_000)
      segundo?.close()
      // Connection three's own page wait is long: its handshake stays in its catch-up.
      Session.ESPERA_DA_PAGINA_MS = 10_000
      await ateQue(() => FakeSocket.last !== segundo, 5_000)
      const terceiro = FakeSocket.last
      await ateQue(() => terceiro?.sent.some((frame) => ePedidoDeRecuperacao(frame, CANAL)) ?? false, 3_000)
      expect(terceiro?.sent.some((frame) => ePedidoDeRecuperacao(frame, CANAL))).toBe(true)
      await dormir(Session.CAIXA_PRIMEIRA_MS + 500)

      // Connection three is still in its catch-up, so nobody armed the report inbox.
      expect(caixas).toBe(0)
    } finally {
      Session.CAIXA_PRIMEIRA_MS = primeira
    }
  }, 30_000)
})

describe("voice orders: moves and disconnects", () => {
  const prazoDaOrdem = Session.PRAZO_DA_ORDEM_DE_VOZ_MS

  afterEach(() => {
    Session.PRAZO_DA_ORDEM_DE_VOZ_MS = prazoDaOrdem
  })

  const dormir = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  async function ateQue(predicado: () => boolean, prazoMs: number): Promise<void> {
    const fim = Date.now() + prazoMs
    while (!predicado() && Date.now() < fim) await dormir(20)
  }

  const ePedidoDeRecuperacao = (frame: Sent, canal: string): boolean =>
    frame.t === "channel.backfill" && frame.channel === canal && typeof frame.afterSeq === "number" && Number(frame.limit) > 1

  /** A catch-up page with nothing after the anchor: the channel is up to date. */
  const paginaVazia = (canal: string, frame: Sent): unknown => ({
    t: "channel.backfill.page",
    channel: canal,
    more: false,
    events: [],
    ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
  })

  /** A channel founded by `dono`, with Bento invited, and a way for `dono` to say more in Bento's epoch. */
  async function canalDoDono(canal: string): Promise<{ welcome: string; dono: string; dizer: (payload: Payload) => Promise<string> }> {
    const dono = generateIdentity(CASA)
    let grupo = await createChannel(dono, canal)
    const pacote = keyPackagesPublicados(FakeSocket.last as FakeSocket)[0]
    if (!pacote) throw new Error("falta o key package do Bento")
    const convite = await addMembers(grupo, [decodeKeyPackage(pacote)])
    grupo = convite.session
    const dizer = async (payload: Payload): Promise<string> => {
      const dito = await encryptPayload(grupo, payload)
      grupo = dito.session
      return toBase64(dito.ciphertext)
    }
    return { welcome: toBase64(convite.welcome), dono: dono.address, dizer }
  }

  const sendsDeAplicacao = (socket: FakeSocket, canal: string): number =>
    socket.sent.filter((frame) => frame.t === "channel.send" && frame.channel === canal && frame.kind === "application").length

  /** Bento in a channel he founded, caught up and quiet, and the server refusing the next `recusas` sends for rate. */
  async function bentoFundador(retryAfterMs: number): Promise<{ session: Session; socket: FakeSocket; recusar: (quantas: number) => void }> {
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalDoDono(CANAL)
    let recusas = 0
    FakeSocket.reply = (frame) => {
      if (frame.t === "channel.send" && frame.channel === CANAL && frame.kind === "application" && recusas > 0) {
        recusas -= 1
        return [{ t: "channel.rejected", channel: CANAL, reason: "rate-limited", retryAfterMs, ...(frame.ref !== undefined ? { ref: frame.ref } : {}) }]
      }
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) return [paginaVazia(CANAL, frame)]
      return undefined
    }
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => session.channels.includes(CANAL) && !session.aRecuperar(CANAL), 5_000)
    await vault.update((contents) => {
      contents.channelFounder[CANAL] = { address: session.identity.address, seq: 1 }
    })
    expect(session.mayMoveIn(CANAL, "a", "b")).toBe(true)
    // What the join itself sends (profile, announcements) goes out first.
    await dormir(1_500)
    return { session, socket, recusar: (quantas) => (recusas = quantas) }
  }

  it("a move refused for rate is sent again and resolves only on the server echo (A-070)", async () => {
    const { session, socket, recusar } = await bentoFundador(6_000)
    recusar(1)
    const antes = sendsDeAplicacao(socket, CANAL)
    const desde = Date.now()
    let resolvidaEm: number | null = null
    const movida = session.moveVoice(CANAL, "@carla:localhost:8448", "b", "a").then(() => (resolvidaEm = Date.now() - desde))
    await dormir(1_000)
    // Refused, and not yet sent again: the mover is not told "moved".
    expect(resolvidaEm).toBeNull()
    await movida
    // The server's wait was 6 s, past the 5 s a voice signal stays fresh: it is sent again anyway.
    expect(sendsDeAplicacao(socket, CANAL) - antes).toBe(2)
    expect(resolvidaEm as unknown as number).toBeGreaterThanOrEqual(5_500)
  }, 30_000)

  it("a disconnect the server keeps refusing past the deadline rejects, and is not said to be done (A-070)", async () => {
    Session.PRAZO_DA_ORDEM_DE_VOZ_MS = 2_000
    const { session, recusar } = await bentoFundador(800)
    recusar(100)
    await expect(session.disconnectVoice(CANAL, "@carla:localhost:8448", "a")).rejects.toThrow("the server was too busy to take the voice order")
  }, 30_000)

  it("a move held at a closed gate for more than a few seconds is obeyed only while its own time is recent (A-120)", async () => {
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalDoDono(CANAL)
    await vault.update((contents) => {
      contents.channelFounder[CANAL] = { address: canal.dono, seq: 1 }
    })
    const eu = session.identity.address
    const ordens = [
      // Said 25 s ago and held at the gate: an old order, not obeyed.
      await canal.dizer({ t: "voice.move", subject: eu, room: "b", de: "a", at: Date.now() - 25_000 } as Payload),
      await canal.dizer({ t: "voice.move", subject: eu, room: "", desligar: true, de: "b", at: Date.now() - 24_000 } as Payload),
      // Said now: still an order when the gate opens.
      await canal.dizer({ t: "voice.move", subject: eu, room: "c", de: "a", at: Date.now() } as Payload),
    ]
    const pedidos: Sent[] = []
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) pedidos.push(frame)
      return undefined
    }
    const obedecidas: string[] = []
    session.on("voice", (evento) => {
      if (evento.channel === CANAL && evento.payload.t === "voice.move") obedecidas.push(evento.payload.room)
    })
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => pedidos.length > 0, 5_000)
    // The orders arrive live while the channel's catch-up page is still out: they wait at the gate.
    for (const [i, ciphertext] of ordens.entries()) {
      socket.empurrar({ t: "channel.event", channel: CANAL, seq: 1 + i, kind: "application", ciphertext, receivedAtMinute: 0 })
    }
    await dormir(6_000)
    expect(obedecidas).toEqual([])
    // The page the server built before the orders: nothing after the anchor.
    const pedido = pedidos[0] as Sent
    socket.empurrar(paginaVazia(CANAL, pedido))
    await ateQue(() => (vault.contents.lastSeq[CANAL] ?? -1) >= 3, 5_000)
    await dormir(200)
    expect(obedecidas).toEqual(["c"])
  }, 30_000)

  it("a move held at the gate for a moment is obeyed as live, whatever its own clock says (A-120)", async () => {
    const { session, vault, socket } = await bentoLigado()
    const canal = await canalDoDono(CANAL)
    await vault.update((contents) => {
      contents.channelFounder[CANAL] = { address: canal.dono, seq: 1 }
    })
    // The sender's clock is 40 s behind: a live order still counts.
    const ordem = await canal.dizer({ t: "voice.move", subject: session.identity.address, room: "b", de: "a", at: Date.now() - 40_000 } as Payload)
    const pedidos: Sent[] = []
    FakeSocket.reply = (frame) => {
      const base = respostaBase(frame)
      if (base) return base
      if (ePedidoDeRecuperacao(frame, CANAL)) pedidos.push(frame)
      return undefined
    }
    const obedecidas: string[] = []
    session.on("voice", (evento) => {
      if (evento.channel === CANAL && evento.payload.t === "voice.move") obedecidas.push(evento.payload.room)
    })
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 0, kind: "welcome", ciphertext: canal.welcome, receivedAtMinute: 0 })
    await ateQue(() => pedidos.length > 0, 5_000)
    socket.empurrar({ t: "channel.event", channel: CANAL, seq: 1, kind: "application", ciphertext: ordem, receivedAtMinute: 0 })
    await dormir(300)
    socket.empurrar(paginaVazia(CANAL, pedidos[0] as Sent))
    await ateQue(() => (vault.contents.lastSeq[CANAL] ?? -1) >= 1, 5_000)
    await dormir(200)
    expect(obedecidas).toEqual(["b"])
  }, 30_000)
})
