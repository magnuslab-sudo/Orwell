/*
  The past of a room, read whole (the archive and what still waits for a write included),
  and the conversion of a category into a private room, which copies that past.
*/
import { nextStamp, type ItemRelatado, type Payload, type UserAddress } from "@enclave/protocol"
import type { SalasPrivadas } from "../salasPrivadas.js"
import { entradasDoCanal, type StoredChatMessage } from "../vault.js"
import type { Session } from "../session.js"
import { conversationOfRooms, copyKey, wholeHistory, type RoomHistorySource } from "./roomHistory.js"

export interface RoomCopiesPort extends RoomHistorySource {
  history(channel: string): StoredChatMessage[]
  mayModerate(channel: string, who: UserAddress): boolean
  roomsOf: Session["roomsOf"]
  categoriesOf: Session["categoriesOf"]
  privateRooms(): SalasPrivadas
  isPublicRoom(channel: string): boolean
  upsertRoom: Session["upsertRoom"]
  upsertCategory: Session["upsertCategory"]
  /** Send, and wait for the server's receipt. */
  publish(channel: string, payload: Payload): Promise<void>
  /** Resolves when what already arrived in this channel is open. */
  afterQueue(channel: string): Promise<void>
}

export class RoomCopies {
  /** What `wholeHistory` reads. See `roomHistory.ts`. */
  readonly source: RoomHistorySource
  readonly #port: RoomCopiesPort

  constructor(port: RoomCopiesPort) {
    this.#port = port
    this.source = port
  }

  /**
   * Make a restricted category private (D6, 1.4.0): a child group for the whole
   * category with the same room ids and the category's roles as its access list,
   * the old messages of its rooms copied in with their original authorship, and
   * the rooms and the category tombstoned in the parent. Returns the child address.
   *
   * The old messages stay on the devices that already held them: this protects
   * what is said from now on. The migration dialog must say so.
   *
   * Nothing is removed before its copy is on the server (I-2): the whole past is
   * read first, the archive included, and a page that does not open stops here with
   * nothing changed. A conversion cut half way goes on in the same private room.
   */
  async convertCategory(pai: string, category: string): Promise<string> {
    const sent = new Set<string>()
    const unsent = async (rooms: ReadonlySet<string>): Promise<ItemRelatado[]> => {
      const entries = await wholeHistory(this.source, pai)
      const key = (entry: StoredChatMessage): string => `${entry.seq}|${entry.sender}|${String(entry.payload["id"])}`
      const inVault = new Set(entradasDoCanal(this.#port.contents(), pai).map(key))
      const shown = new Set(this.#port.history(pai).map(key))
      const items = conversationOfRooms(entries, rooms, {
        amendments: this.#port.contents().emendasArquivadas?.[pai],
        mayModerate: (who) => this.#port.mayModerate(pai, who as UserAddress),
        visible: (entry) => !inVault.has(key(entry)) || shown.has(key(entry)),
      }).filter((item) => !sent.has(copyKey(item)))
      return items
    }
    const salas = this.#port.roomsOf(pai).filter((sala) => sala.category === category)
    const roles = this.#port.categoriesOf(pai).find((categoria) => categoria.category === category)?.roles ?? []
    const rooms = new Set(salas.map((sala) => sala.room))
    let itens = await unsent(rooms)
    const salasDoFilho = salas.map((sala) => ({ room: sala.room, name: sala.name, kind: sala.kind, position: sala.position }))
    const filho =
      (await this.#port.privateRooms().resumeConversion(pai, category, salasDoFilho)) ??
      (await this.#port.privateRooms().criar(pai, { acesso: { roles: [...roles], members: [] }, category, salas: salasDoFilho }))
    const copy = async (): Promise<void> => {
      if (itens.length === 0) return
      // The empty room is for the edits and reactions, which name a message and no room.
      await this.#port.privateRooms().copiar(filho, ["", ...rooms], itens, `conversao-${filho.slice(1, 17)}`)
      for (const item of itens) sent.add(copyKey(item))
    }
    await copy()
    // What arrived while the copy went out, before the rooms close.
    itens = await unsent(rooms)
    await copy()
    for (const sala of salas) await this.#port.upsertRoom(pai, { room: sala.room, name: sala.name, category, kind: sala.kind, removed: true })
    // Our own receipt is the line: every message the server took before the rooms closed is here by then.
    if (this.#port.isPublicRoom(pai)) await this.#port.upsertCategory(pai, { category, removed: true })
    else {
      const updatedAt = nextStamp(this.#port.contents().channelCategories?.[pai]?.[category]?.at)
      await this.#port.publish(pai, { t: "channel.category", category, position: 0, roles: [], removed: true, updatedAt })
      // The ones that arrived just before it may still be opening, one at a time, in this queue.
      await this.#port.afterQueue(pai)
    }
    itens = await unsent(rooms)
    await copy()
    return filho
  }

  /** The ids of the archived lines of one private room, so a copy that comes again is not stored twice. */
  #archivedIdsOf: { channel: string; pages: Map<string, readonly string[]> } | null = null
  async archivedIds(channel: string): Promise<ReadonlySet<string>> {
    if (this.#archivedIdsOf?.channel !== channel) this.#archivedIdsOf = { channel, pages: new Map() }
    const { pages } = this.#archivedIdsOf
    const keys = (entries: readonly StoredChatMessage[]): string[] =>
      entries.flatMap((entry) => (typeof entry.payload["id"] === "string" ? [`${entry.sender}|${entry.payload["id"]}`] : []))
    const index = this.#port.contents().arquivoDaConversa?.[channel] ?? []
    for (const [i, { sha }] of [...index].entries()) {
      // A page that does not open: at worst a line shows twice in the archive.
      if (!pages.has(sha)) pages.set(sha, keys(await this.source.readPage(channel, i).catch(() => [])))
    }
    return new Set([...pages.values()].flat().concat(keys(this.#port.contents().porArquivar?.[channel] ?? [])))
  }
}
