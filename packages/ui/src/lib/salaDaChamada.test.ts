import { describe, expect, it } from "vitest"
import { chaveDaSala, ehChaveDaSalaAfk, salaDaChamadaDe, semSalaAfk, voiceRoomOf, salaUnicaDaChamadaDe } from "./salaDaChamada.js"
import { PRESENCA_VALIDA_MS } from "./presenca.js"
import { moradaDeTeste } from "../../testes/moradas.js"

const AGORA = 1_800_000_000_000
const CANAL = "!orwell:s"
const OUTRO = "!outro:s"
const DM = moradaDeTeste("directa ana bruno", "s")

const vazio = new Map<string, Map<string, number>>()

describe("salaDaChamadaDe", () => {
  it("aponta a sala onde a chamada está, e não o canal", () => {
    // The bug this closes: entering the channel instead of the room left the person
    // alone in a parallel call, while others spoke elsewhere.
    const voz = new Map([[chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])]])
    expect(salaDaChamadaDe(CANAL, false, vazio, voz, AGORA)).toBe("praça")
  })

  it("sem ninguém em sala nenhuma, não manda entrar em lado nenhum", () => {
    expect(salaDaChamadaDe(CANAL, false, vazio, vazio, AGORA)).toBeNull()
  })

  it("ignora as salas de outros canais", () => {
    const voz = new Map([[chaveDaSala(OUTRO, "praça"), new Map([["@ana:s", AGORA]])]])
    expect(salaDaChamadaDe(CANAL, false, vazio, voz, AGORA)).toBeNull()
  })

  it("uma presença caducada não conta: mandaria entrar numa sala já vazia", () => {
    const partiu = AGORA - PRESENCA_VALIDA_MS - 1
    const voz = new Map([[chaveDaSala(CANAL, "praça"), new Map([["@ana:s", partiu]])]])
    expect(salaDaChamadaDe(CANAL, false, vazio, voz, AGORA)).toBeNull()
  })

  it("numa conversa directa a chamada é do canal, e a sala é vazia", () => {
    // No rooms to enter, and `""` is what the core expects.
    const ring = new Map([[DM, new Map([["@ana:s", AGORA]])]])
    expect(salaDaChamadaDe(DM, true, ring, vazio, AGORA)).toBe("")
    expect(salaDaChamadaDe(DM, true, new Map(), vazio, AGORA)).toBeNull()
  })

  it("sem canal aberto não há resposta nenhuma", () => {
    expect(salaDaChamadaDe(null, false, vazio, vazio, AGORA)).toBeNull()
  })
})

/**
 * The strict sister, for navigation.
 *
 * The one above returns the FIRST room with people, because whoever calls it has
 * already decided to enter a call and any room beats the channel. This answers
 * "take me to the room", and with two calls running there is no "the room":
 * picking one would be picking for the reader. Reading the line of any channel in
 * the sidebar (the bug: not seeing who is in the room
 * before entering).
 */
describe("salaUnicaDaChamadaDe", () => {
  it("devolve a sala quando há uma chamada e uma só", () => {
    const voz = new Map([[chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])]])
    expect(salaUnicaDaChamadaDe(CANAL, voz, AGORA)).toBe("praça")
  })

  it('e nada quando há duas: não há "a sala"', () => {
    const voz = new Map([
      [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])],
      [chaveDaSala(CANAL, "adega"), new Map([["@bruno:s", AGORA]])],
    ])
    expect(salaUnicaDaChamadaDe(CANAL, voz, AGORA)).toBeNull()
  })

  it("uma sala com entrada no mapa mas sem ninguém vivo não conta como segunda", () => {
    // The contrast that keeps the condition from being too strict: the map stores
    // rooms where people have passed through, and stale presence is not called.
    const partiu = AGORA - PRESENCA_VALIDA_MS - 1
    const voz = new Map([
      [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])],
      [chaveDaSala(CANAL, "adega"), new Map([["@bruno:s", partiu]])],
    ])
    expect(salaUnicaDaChamadaDe(CANAL, voz, AGORA)).toBe("praça")
  })

  it("ignora as salas de outros canais", () => {
    const voz = new Map([
      [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])],
      [chaveDaSala(OUTRO, "adega"), new Map([["@bruno:s", AGORA]])],
    ])
    expect(salaUnicaDaChamadaDe(CANAL, voz, AGORA)).toBe("praça")
  })

  it("sem chamada nenhuma, não leva a lado nenhum", () => {
    expect(salaUnicaDaChamadaDe(CANAL, vazio, AGORA)).toBeNull()
  })
})

/*
  "Move to" in the person menu (1.3.30): the member panel and the profile ask
  which voice room of this channel someone is in, without a sidebar click to say it.
*/
describe("voiceRoomOf", () => {
  const ANA = "@ana:s"

  it("finds the room from the server announcement", () => {
    const voz = new Map([[chaveDaSala(CANAL, "praça"), new Map([[ANA, AGORA]])]])
    expect(voiceRoomOf(CANAL, ANA, voz, AGORA)).toBe("praça")
  })

  it("ignores other channels and stale announcements", () => {
    const outro = new Map([[chaveDaSala(OUTRO, "praça"), new Map([[ANA, AGORA]])]])
    expect(voiceRoomOf(CANAL, ANA, outro, AGORA)).toBeNull()
    const velha = new Map([[chaveDaSala(CANAL, "praça"), new Map([[ANA, AGORA - PRESENCA_VALIDA_MS - 1]])]])
    expect(voiceRoomOf(CANAL, ANA, velha, AGORA)).toBeNull()
  })

  it("a peer of our own call counts, even before the announcement arrives", () => {
    const call = { channel: CANAL, room: "estúdio", peers: [{ address: ANA }] }
    expect(voiceRoomOf(CANAL, ANA, vazio, AGORA, call)).toBe("estúdio")
    expect(voiceRoomOf(OUTRO, ANA, vazio, AGORA, call)).toBeNull()
  })

  it("someone who is in no room has no room", () => {
    expect(voiceRoomOf(CANAL, ANA, vazio, AGORA)).toBeNull()
  })
})

/**
 * The AFK room is not a call (25/11/2026). The founder saw "7, 13 are in a call /
 * Join" at the top of a channel where those two only sat in the AFK room. People
 * there are idle: they stay listed under the room in the sidebar, and nothing else
 * calls them "in a call".
 */
describe("the AFK room is not a call", () => {
  const AFK = "dormir"
  const salaAfkDe = (canal: string): string | null => (canal === CANAL ? AFK : null)

  it("semSalaAfk drops whoever is only in the AFK room, and the channel when nobody is left", () => {
    const ring = new Map([[CANAL, new Map([["@7:s", AGORA], ["@13:s", AGORA]])]])
    const voz = new Map([[chaveDaSala(CANAL, AFK), new Map([["@7:s", AGORA], ["@13:s", AGORA]])]])
    expect(semSalaAfk(ring, voz, salaAfkDe, AGORA).has(CANAL)).toBe(false)
  })

  it("semSalaAfk keeps whoever is in a real voice room, with the count of them only", () => {
    const ring = new Map([[CANAL, new Map([["@7:s", AGORA], ["@ana:s", AGORA]])]])
    const voz = new Map([
      [chaveDaSala(CANAL, AFK), new Map([["@7:s", AGORA]])],
      [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])],
    ])
    expect([...(semSalaAfk(ring, voz, salaAfkDe, AGORA).get(CANAL)?.keys() ?? [])]).toEqual(["@ana:s"])
  })

  it("semSalaAfk leaves channels without an AFK room, and returns the same map when nothing changes", () => {
    const ring = new Map([[OUTRO, new Map([["@ana:s", AGORA]])]])
    const voz = new Map([[chaveDaSala(OUTRO, "praça"), new Map([["@ana:s", AGORA]])]])
    expect(semSalaAfk(ring, voz, salaAfkDe, AGORA)).toBe(ring)
  })

  it("salaDaChamadaDe never sends anyone into the AFK room", () => {
    const voz = new Map([[chaveDaSala(CANAL, AFK), new Map([["@7:s", AGORA]])]])
    expect(salaDaChamadaDe(CANAL, false, vazio, voz, AGORA, AFK)).toBeNull()
    const comPraca = new Map([...voz, [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])]])
    expect(salaDaChamadaDe(CANAL, false, vazio, comPraca, AGORA, AFK)).toBe("praça")
  })

  it("salaUnicaDaChamadaDe does not count the AFK room as a second call", () => {
    const voz = new Map([
      [chaveDaSala(CANAL, AFK), new Map([["@7:s", AGORA]])],
      [chaveDaSala(CANAL, "praça"), new Map([["@ana:s", AGORA]])],
    ])
    expect(salaUnicaDaChamadaDe(CANAL, voz, AGORA, AFK)).toBe("praça")
    expect(salaUnicaDaChamadaDe(CANAL, new Map([[chaveDaSala(CANAL, AFK), new Map([["@7:s", AGORA]])]]), AGORA, AFK)).toBeNull()
  })

  it("ehChaveDaSalaAfk tells the AFK room key apart from the others", () => {
    expect(ehChaveDaSalaAfk(chaveDaSala(CANAL, AFK), salaAfkDe)).toBe(true)
    expect(ehChaveDaSalaAfk(chaveDaSala(CANAL, "praça"), salaAfkDe)).toBe(false)
    expect(ehChaveDaSalaAfk(chaveDaSala(OUTRO, AFK), salaAfkDe)).toBe(false)
  })
})
