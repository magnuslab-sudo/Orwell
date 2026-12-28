import { describe, expect, it } from "vitest"
import { en, errosEn } from "./linguas/en.js"
import { errosPt, pt } from "./linguas/pt.js"
import { strings, translateError } from "./strings.js"

/**
 * The hierarchy, locked by tests because it broke once.
 *
 * ```
 * Comunidade   ← o grupo MLS. É o que a cifra protege. `channel` no código.
 *  └ Categoria ← agrupa. Não tem existência criptográfica nenhuma.
 *     └ Sala   ← de texto ou de voz. `room` no código.
 * ```
 *
 * The code always had this right, `channel` is the group, `room` is the division,
 * and it was the INTERFACE that got out of line: it called the group a "space"
 * and the division a "channel", and from then on everyone who read the interface
 * learned the backwards model, including whoever wrote more interface.
 *
 * These tests do not check grammar. They check the decision rule: if the sentence
 * talks about the WHOLE GROUP (the cipher, what gets deleted from the vault, what
 * gets merged) it is community; if it talks about a DIVISION of text or voice
 * inside it, it is room. Each case below was wrong or has neighbors that were.
 *
 * Since 12/2026 (the owner's final decision) the group is "comunidade" in all
 * pt-PT text, and "canal" is gone from the screen. The code word stays
 * `channel`. en-GB did not change.
 */
describe("terminologia — o que é comunidade", () => {
  it("importar fala da conta e dos aparelhos, e nunca de salas", () => {
    // The phrase stopped talking about the encryption (revision STE100 from
    // 20/10/2026): it states the effect on the person. The channel and room rule
    // still applies to it.
    // 1.3.26: importing adds a device and never removes one. Since 21/11/2026 the
    // gate says it in the path's name, and the full account is the 764 sentence.
    expect(strings.entrada.comFicheiro).toContain("conta")
    expect(strings.entrada.comFicheiro).not.toContain("salas")
    expect(translateError("this account is full, so the file cannot add a device")).toContain("aparelhos")
  })

  it("o que o cofre guarda e se apaga são comunidades, não salas", () => {
    expect(strings.settings.destroyDetail).toContain("comunidades")
    expect(strings.settings.destroyDetail).not.toContain("salas")
  })

  it("sair e eliminar largam o grupo inteiro, e por isso são comunidade", () => {
    // "Forget channel" was here and followed the same rule: the action is about
    // the GROUP, with all rooms inside. It became two actions, leave, which is
    // about me, and delete, which is about the group, and the word must be
    // "comunidade" in both.
    expect(strings.menu.leave).toBe("Sair da comunidade")
    expect(strings.menu.remove).toBe("Eliminar comunidade")
  })

  it('as propriedades são da comunidade — era "do espaço", palavra fora do modelo', () => {
    expect(strings.roomProperties.title).toBe("Propriedades da comunidade")
  })

  it('nenhuma frase visível volta a chamar "espaço" a coisa nenhuma', () => {
    for (const linha of frasesVisiveis()) {
      // The only exception is the media store disk space (design §8, the owner's
      // decision): "Espaço para imagens e ficheiros neste aparelho" and
      // "Libertar espaço". It is not a channel, and the sentences are these and only these.
      const semDisco = linha.toLowerCase().replace("espaço para imagens e ficheiros neste aparelho", "").replace("libertar espaço", "")
      expect(semDisco).not.toMatch(/\bespaços?\b/)
    }
  })
})

describe("terminologia — o que é sala", () => {
  it("o que se cria dentro de uma comunidade é uma sala", () => {
    expect(strings.newRoom.title).toBe("Nova sala")
    expect(strings.newRoom.created).toBe("Sala criada.")
    expect(strings.newRoom.nameRequired).toContain("sala")
    expect(strings.menu.newRoom).toBe("Nova sala")
    expect(strings.sidebar.newRoom).toBe("Nova sala")
  })

  it("fechar e renomear são gestos sobre salas", () => {
    expect(strings.menu.closeRoom).toBe("Fechar sala")
    expect(strings.menu.renameRoomTitle).toContain("sala")
    expect(strings.rooms.closedDefault).toContain("a sala por omissão")
    expect(strings.rooms.removeAction).toBe("Eliminar sala")
  })

  it("uma categoria agrupa salas, e apagá-la solta salas", () => {
    expect(strings.rooms.categoryDeleted("Direcção", 3)).toContain("salas")
    expect(strings.rooms.categoryDeleted("Direcção", 1)).toContain("A sala")
    expect(strings.rooms.mergeCategoryConfirm("Arquivo", 2)).toContain("salas")
    expect(strings.rooms.categoryDeleted("Arquivo", 2)).toContain("salas")
  })

  it("o que se esconde por baixo de uma categoria dobrada são salas", () => {
    expect(strings.sidebar.hiddenRooms(1)).toBe("1 sala escondida")
    expect(strings.sidebar.hiddenRooms(4)).toBe("4 salas escondidas")
  })

  it("as salas de voz são salas — mover alguém é mudá-lo de sala", () => {
    expect(strings.sidebar.voiceCount(1)).toContain("sala")
    expect(strings.voiceMove.personTitle("Ana")).toContain("sala de voz")
    // Since 2/11/2026 move is send, like Discord: the phrase says what happened.
    expect(strings.voiceMove.moved("Ana", "Estúdio")).toBe("Ana moveu-te para Estúdio.")
  })

  it("o `+` do cabeçalho continua a criar uma COMUNIDADE: são gestos diferentes", () => {
    // Proof that this is not a blind word swap. The two entries live in the same
    // sidebar and create things at different levels.
    expect(strings.sidebar.createRoom).toBe("Criar comunidade")
    expect(strings.sidebar.newRoom).toBe("Nova sala")
  })
})

/**
 * The name of the PLACE and the name of the THING are now the same word.
 *
 * On August 20, 2026 the rail began to read **Me · Communities · Feed ·
 * Friends**, and for a while the vocabulary did not follow: the encrypted group
 * was still a "canal". In 12/2026 the owner closed it: the group is
 * "comunidade" everywhere in pt-PT, in the rail and in every sentence.
 *
 * The tests below lock it in both directions: no visible pt-PT sentence (and
 * no error sentence) says "canal" or "canais", and the gestures on the group
 * say "comunidade".
 *
 * They stay in this suite, not another, because they are exactly the same
 * matter as the tests above: what the UI TEACHES those who read it.
 */
describe("terminologia — o carril nomeia o sítio, o vocabulário nomeia a coisa", () => {
  it("os destinos chamam-se assim, e é o carril que os diz", () => {
    expect(strings.rail.profile).toBe("Eu")
    expect(strings.rail.chat).toBe("Comunidades")
    expect(strings.rail.social).toBe("Feed")
    expect(strings.rail.people).toBe("Amigos")
    expect(strings.rail.settings).toBe("Configurações")
    // The phone tab is the same destination, with the same name (option B, 20/11/2026).
    expect(strings.telemovel.comunidades).toBe(strings.rail.chat)
  })

  it("a coluna que o botão abre repete o nome do botão, e não inventa outro", () => {
    // At 60px apart. Two names for the same destination at a glance's distance is
    // the cheapest way to teach the backwards model.
    expect(strings.sidebar.headerProfile).toBe(strings.rail.profile)
    expect(strings.sidebar.headerChat).toBe(strings.rail.chat)
    expect(strings.sidebar.headerSocial).toBe(strings.rail.social)
    expect(strings.sidebar.headerSettings).toBe(strings.rail.settings)
    // And the `h1` of the Friends destination, the third place the name appears.
    expect(strings.people.title).toBe(strings.rail.people)
  })

  it('o grupo chama-se "comunidade": nenhuma frase pt-PT diz "canal" ou "canais"', () => {
    // The product has no other meaning of "canal" (no TV, no OS notification
    // channel in pt-PT text), so there are no exceptions. Error sentences count
    // too: they reach the screen through `translateError`.
    const comCanal = [...frasesComCaminho(pt), ...frasesComCaminho(errosPt, "erros")]
      .filter(({ frase }) => /\bcana(l|is)\b/i.test(frase))
      .map(({ caminho, frase }) => `${caminho}: ${frase.slice(0, 90)}`)
    expect(comCanal, `"canal" no texto pt-PT. O grupo cifrado chama-se comunidade:\n${comCanal.join("\n")}`).toEqual([])
  })

  it('one spelling in pt-PT, the one with the silent consonant: "acções", "activar", "actual" (C-9)', () => {
    const outra = /(?<![\p{L}])(aç(ão|ões)|(des|re|in)?ativ[aeo]\p{L}*|atua(l|is|liz)\p{L}*|sele(ção|ções|cion)\p{L}*|direção|direções|dire(to|ta|tos|tas|tamente)|proje(to|tos)|objeto\p{L}*|coleç\p{L}*|proteç\p{L}*|corre(ção|ções)|exceç\p{L}*|receç\p{L}*|deteç\p{L}*)(?![\p{L}])/iu
    const erradas = [...frasesComCaminho(pt), ...frasesComCaminho(errosPt, "erros")]
      .filter(({ frase }) => outra.test(frase))
      .map(({ caminho, frase }) => `${caminho}: ${frase.slice(0, 90)}`)
    expect(erradas, erradas.join("\n")).toEqual([])
  })

  it("e o que se cria, se larga e se elimina lá dentro é uma comunidade", () => {
    // The `+` lives in the "Comunidades" header and what it makes is a
    // community: the place and the thing now share the name.
    expect(strings.sidebar.createRoom).toBe("Criar comunidade")
    expect(strings.menu.leave).toBe("Sair da comunidade")
    expect(strings.menu.remove).toBe("Eliminar comunidade")
  })

  it("e o carril não importou a palavra que este produto recusa", () => {
    // "Communities" was chosen because it is not "Servers". The server here is the
    // homeserver, and it is the piece we want ignorant. See the `English
    // terminology` in `linguas/catalogo.test.ts`, which keeps the same on that
    // side.
    for (const nome of Object.values(strings.rail)) {
      if (typeof nome === "string") expect(nome.toLowerCase()).not.toMatch(/\bservidor(es)?\b/)
    }
  })
})

/** The same phrases, but with the path taken to get there. */
function frasesComCaminho(raiz: unknown = strings, prefixo = ""): { caminho: string; frase: string }[] {
  const saida: { caminho: string; frase: string }[] = []
  const visitar = (valor: unknown, caminho: string): void => {
    if (typeof valor === "string") {
      saida.push({ caminho, frase: valor })
      return
    }
    if (typeof valor === "function") {
      try {
        const feita: unknown = (valor as (...args: unknown[]) => unknown)("x", 2, ["x"])
        if (typeof feita === "string") saida.push({ caminho, frase: feita })
      } catch {
        // See the twin note in `frasesVisiveis`.
      }
      return
    }
    if (valor && typeof valor === "object") {
      for (const [chave, dentro] of Object.entries(valor)) {
        visitar(dentro, caminho ? `${caminho}.${chave}` : chave)
      }
    }
  }
  visitar(raiz, prefixo)
  return saida
}

/** Every phrase that reaches the screen, with functions called with an example. */
function frasesVisiveis(...catalogos: unknown[]): string[] {
  const saida: string[] = []
  const visitar = (valor: unknown): void => {
    if (typeof valor === "string") {
      saida.push(valor)
      return
    }
    if (typeof valor === "function") {
      // A phrase that builds still is a phrase. The arguments here are just to make
      // it exist: none of them inspect them.
      try {
        const feita: unknown = (valor as (...args: unknown[]) => unknown)("x", 2, ["x"])
        if (typeof feita === "string") saida.push(feita)
      } catch {
        // A phrase that does not build with these arguments is not tested here.
      }
      return
    }
    if (valor && typeof valor === "object") for (const dentro of Object.values(valor)) visitar(dentro)
  }
  for (const catalogo of catalogos.length > 0 ? catalogos : [strings]) visitar(catalogo)
  return saida
}

describe("terminologia — um termo por coisa (STE100)", () => {
  it('o programa chama-se "app" em todo o catálogo, e nunca "aplicação"', () => {
    expect(frasesVisiveis(pt, errosPt).filter((frase) => /aplicaç/i.test(frase))).toEqual([])
  })

  it('o inglês diz quem é, em vez de "whoever"', () => {
    expect(frasesVisiveis(en, errosEn).filter((frase) => /\bwhoever\b/i.test(frase))).toEqual([])
  })

  it("os erros falam do aparelho principal, e não do computador nem da chave da conta", () => {
    expect(frasesVisiveis(errosPt).filter((frase) => /computador|chave da conta/i.test(frase))).toEqual([])
    expect(frasesVisiveis(errosEn).filter((frase) => /\bcomputer\b|account key/i.test(frase))).toEqual([])
  })
})

describe("terminologia — mensagem privada", () => {
  /*
   * The rule: "direct message" becomes "private
   * message" in everything users see. The code still says `directa`/`dm`; only
   * the text changed, and this test holds the text in place.
   */
  it('o que se vê diz "privada", em pt e em en', () => {
    expect(pt.people.directsTitle).toBe("Mensagens privadas")
    expect(pt.settings.somTipos.directa).toBe("Mensagem privada")
    expect(en.people?.directsTitle).toBe("Private messages")
    expect(en.settings?.somTipos?.directa).toBe("Private message")
  })

  it('nenhuma string visível volta a dizer "mensagem directa"', () => {
    const tudo = JSON.stringify([pt, en]).toLowerCase()
    expect(tudo).not.toMatch(/mensage(m|ns) directas?|direct messages?/)
  })
})
