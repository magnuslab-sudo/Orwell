import { afterEach, describe, expect, it } from "vitest"
import { en as enParcial } from "../../linguas/en.js"
import { pt } from "../../linguas/pt.js"
import { CHAVE_DAS_DICAS, dicaDestaAbertura, proximaDica } from "./dicas.js"

/** The English catalog is typed as an overlay; it is complete (`catalogo.test.ts`). */
const en = { gate: { dicas: enParcial.gate!.dicas! } }

/**
 * "Did you know?": a shuffle bag per device (1.3.40). Random order,
 * every tip once per cycle, never the same tip twice in a row, also across a
 * reshuffle; storage failure falls back to a plain random pick.
 */
function armazem(): Storage & { dados: Map<string, string> } {
  const dados = new Map<string, string>()
  return {
    dados,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
  } as unknown as Storage & { dados: Map<string, string> }
}

/** A seeded random source, so a failure can be replayed. */
function semente(n: number): () => number {
  let x = n
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

describe("o saco das dicas", () => {
  it("cada ciclo mostra todas as dicas uma vez, e nunca a mesma duas vezes seguidas", () => {
    for (const total of [2, 3, 7, 27]) {
      for (let s = 1; s <= 40; s += 1) {
        const guardado = armazem()
        const aleatorio = semente(s)
        const vistas: number[] = []
        for (let i = 0; i < total * 6; i += 1) vistas.push(proximaDica(total, guardado, aleatorio))
        for (let ciclo = 0; ciclo < 6; ciclo += 1) {
          const deste = vistas.slice(ciclo * total, (ciclo + 1) * total)
          expect(new Set(deste).size).toBe(total)
        }
        for (let i = 1; i < vistas.length; i += 1) expect(vistas[i]).not.toBe(vistas[i - 1])
      }
    }
  })

  it("a ordem é baralhada: duas sementes dão ordens diferentes", () => {
    const ordem = (s: number): number[] => {
      const guardado = armazem()
      const aleatorio = semente(s)
      return Array.from({ length: 27 }, () => proximaDica(27, guardado, aleatorio))
    }
    expect(ordem(1)).not.toEqual(ordem(2))
    expect(ordem(1)).not.toEqual(Array.from({ length: 27 }, (_, i) => i))
  })

  it("uma dica nova na lista deita o saco fora e baralha outra vez, sem repetir a última", () => {
    const guardado = armazem()
    const aleatorio = semente(9)
    const ultima = proximaDica(3, guardado, aleatorio)
    const seguinte = proximaDica(4, guardado, aleatorio)
    expect(seguinte).not.toBe(ultima)
    expect(JSON.parse(guardado.dados.get(CHAVE_DAS_DICAS)!).total).toBe(4)
  })

  it("um saco estragado não parte nada", () => {
    const guardado = armazem()
    guardado.dados.set(CHAVE_DAS_DICAS, "{estragado")
    const dica = proximaDica(5, guardado, semente(3))
    expect(dica).toBeGreaterThanOrEqual(0)
    expect(dica).toBeLessThan(5)
  })

  it("sem armazenamento, ou com um que rebenta: escolha aleatória simples", () => {
    expect(proximaDica(5, null, () => 0.99)).toBe(4)
    const rebenta = { getItem: () => { throw new Error("bloqueado") }, setItem: () => {} }
    expect(proximaDica(5, rebenta, () => 0.5)).toBe(2)
  })
})

describe("a dica desta abertura", () => {
  afterEach(() => {
    delete document.documentElement.dataset["dica"]
    localStorage.clear()
  })

  it("é a mesma em todos os splashes da página, e fica escrita no <html>", () => {
    const primeira = dicaDestaAbertura(27)
    expect(document.documentElement.dataset["dica"]).toBe(String(primeira))
    expect(dicaDestaAbertura(27)).toBe(primeira)
  })

  it("a que o guião do index.html escreveu vale", () => {
    document.documentElement.dataset["dica"] = "11"
    expect(dicaDestaAbertura(27)).toBe(11)
  })
})

describe("as dicas nos catálogos", () => {
  it("inglês e português têm o mesmo número de dicas, todas com texto, e nenhum título (1.4.5)", () => {
    expect(en.gate.dicas.length).toBe(pt.gate.dicas.length)
    // 28 since 12/2026: the support tip.
    expect(pt.gate.dicas.length).toBe(28)
    for (const dica of [...en.gate.dicas, ...pt.gate.dicas]) expect(dica.trim().length).toBeGreaterThan(10)
    expect("dicaTitulo" in enParcial.gate!).toBe(false)
    expect("dicaTitulo" in pt.gate).toBe(false)
  })

  it("the support tip (12/2026) is one tip like the others: once in each language, at the same place, plain text", () => {
    const EN = "Orwell has no ads. It runs on the people who support it."
    const PT = "O Orwell não tem anúncios. Vive de quem o apoia."
    expect(en.gate.dicas.filter((d) => d === EN)).toHaveLength(1)
    expect(pt.gate.dicas.filter((d) => d === PT)).toHaveLength(1)
    expect(en.gate.dicas.indexOf(EN)).toBe(pt.gate.dicas.indexOf(PT))
    // No link and no button on the splash: the tip is text only.
    for (const d of [EN, PT]) expect(d).not.toMatch(/https?:|ko-fi|<|\[/i)
  })

  it("aspas direitas, sem travessões", () => {
    for (const dica of [...en.gate.dicas, ...pt.gate.dicas]) expect(dica).not.toMatch(/[«»“”—]/)
  })

  it("os números que as dicas afirmam batem com o código", async () => {
    const { APARELHOS_POR_CONTA } = await import("@enclave/protocol")
    expect(en.gate.dicas.some((d) => d.includes(`up to ${APARELHOS_POR_CONTA} devices`))).toBe(true)
    expect(pt.gate.dicas.some((d) => d.includes(`até ${APARELHOS_POR_CONTA} aparelhos`))).toBe(true)
  })
})
