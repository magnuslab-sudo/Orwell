import { describe, expect, it, vi } from "vitest"
import { preVisualizarLink } from "./link-preview.js"

/** A 1×1 PNG, which is what a thumbnail server returns. */
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])

/** A fake `fetch` that responds based on the address and logs everything. */
function fetchFalso(respostas: Record<string, Response>): {
  impl: typeof fetch
  pedidos: string[]
} {
  const pedidos: string[] = []
  const impl = vi.fn(async (entrada: RequestInfo | URL) => {
    const url = String(entrada)
    pedidos.push(url)
    const resposta = respostas[url]
    if (!resposta) return new Response("não existe", { status: 404 })
    return resposta.clone()
  }) as unknown as typeof fetch
  return { impl, pedidos }
}

describe("preVisualizarLink — um vídeo do YouTube", () => {
  const VIDEO = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"

  it("vai ao oEmbed e à miniatura, e nunca à página do vídeo", async () => {
    // The YouTube page declares Open Graph at byte 691,000, way beyond the download
    // limit: through the generic path this process would pull 256 KB from Google's
    // cookie domain, from the IP address of whoever is writing, and end up without
    // title and without thumbnail anyway. Since video preview is automatic, that
    // cost is now paid just by writing a link, and that's why this path exists.
    const { impl, pedidos } = fetchFalso({
      "https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Daqz-KE-bpKQ&format=json":
        new Response(JSON.stringify({ title: "Big Buck Bunny", author_name: "Blender" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg": new Response(PNG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    })

    const lida = await preVisualizarLink(VIDEO, { fetchImpl: impl })

    expect(lida.title).toBe("Big Buck Bunny")
    expect(lida.siteName).toBe("Blender")
    expect(lida.image?.startsWith("data:image/jpeg;base64,")).toBe(true)
    expect(pedidos.some((p) => p.includes("/watch?v="))).toBe(false)
  })

  it("desce na qualidade da miniatura em vez de ficar sem nenhuma", async () => {
    // `maxresdefault` doesn't exist for all videos and responds 404.
    const { impl, pedidos } = fetchFalso({
      "https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg": new Response(PNG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    })

    const lida = await preVisualizarLink(VIDEO, { fetchImpl: impl })

    expect(lida.image?.startsWith("data:image/jpeg;base64,")).toBe(true)
    expect(pedidos).toContain("https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg")
  })

  it("um oEmbed que não responde não leva a miniatura consigo", async () => {
    const { impl } = fetchFalso({
      "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg": new Response(PNG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    })

    const lida = await preVisualizarLink(VIDEO, { fetchImpl: impl })

    expect(lida.title).toBeUndefined()
    expect(lida.image?.startsWith("data:image/")).toBe(true)
  })
})

describe("preVisualizarLink — o resto da Internet", () => {
  it("continua a ler a página e a etiqueta que ela declara", async () => {
    const pagina = `<html><head>
      <meta property="og:title" content="Um artigo">
      <meta property="og:image" content="https://exemplo.pt/capa.png">
    </head><body></body></html>`
    const { impl, pedidos } = fetchFalso({
      "https://exemplo.pt/artigo": new Response(pagina, { status: 200, headers: { "content-type": "text/html" } }),
      "https://exemplo.pt/capa.png": new Response(PNG, { status: 200, headers: { "content-type": "image/png" } }),
    })

    const lida = await preVisualizarLink("https://exemplo.pt/artigo", { fetchImpl: impl })

    expect(lida.title).toBe("Um artigo")
    expect(lida.image?.startsWith("data:image/png;base64,")).toBe(true)
    expect(pedidos[0]).toBe("https://exemplo.pt/artigo")
  })

  it("um domínio que só se parece com o YouTube segue o caminho normal", async () => {
    // Compared by equality, never by "contains": otherwise a URL chosen by the
    // writer would send this process to an oEmbed that isn't Google's.
    const { impl, pedidos } = fetchFalso({
      "https://youtube.com.exemplo.pt/watch?v=aqz-KE-bpKQ": new Response("<html><head></head></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    })

    await preVisualizarLink("https://youtube.com.exemplo.pt/watch?v=aqz-KE-bpKQ", { fetchImpl: impl })

    expect(pedidos).toEqual(["https://youtube.com.exemplo.pt/watch?v=aqz-KE-bpKQ"])
  })

  it("não vai buscar cookies nem diz de onde veio", async () => {
    // This is not a visit: the page that matters is the one anyone would see, and
    // the site has nothing to do with the product the request came from.
    const opcoes: RequestInit[] = []
    const impl = vi.fn(async (_entrada: RequestInfo | URL, init?: RequestInit) => {
      opcoes.push(init ?? {})
      return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } })
    }) as unknown as typeof fetch

    await preVisualizarLink("https://exemplo.pt/artigo", { fetchImpl: impl })

    expect(opcoes[0]?.credentials).toBe("omit")
    expect(opcoes[0]?.referrerPolicy).toBe("no-referrer")
  })
})

/**
 * The page is read as a stream, to a ceiling (1.4.17).
 *
 * `resposta.text()` read the whole answer into the memory of the main process,
 * which holds the vault and the MLS state, and only then cut it. A link to a
 * large file, or to an answer that never ends, filled that memory. Since the
 * cards are automatic, pasting the link was enough.
 */
describe("preVisualizarLink: bounded reading (R1-10)", () => {
  /** A body that never ends: 64 KB of filler per pull, and a count of what was asked. */
  function corpoSemFim(cabeca = ""): { corpo: ReadableStream<Uint8Array>; lidos: () => number; cancelado: () => boolean } {
    let lidos = 0
    let cancelado = false
    let primeira = true
    const corpo = new ReadableStream<Uint8Array>({
      pull(controlador) {
        const parte = new TextEncoder().encode(primeira ? cabeca.padEnd(64 * 1024, " ") : " ".repeat(64 * 1024))
        primeira = false
        lidos += parte.byteLength
        controlador.enqueue(parte)
      },
      cancel() {
        cancelado = true
      },
    })
    return { corpo, lidos: () => lidos, cancelado: () => cancelado }
  }

  it("a page with no end is cancelled at the ceiling, and what was read before it still counts", async () => {
    const pagina = corpoSemFim('<html><head><meta property="og:title" content="Um título"></head>')
    const buscar = vi.fn(async () => new Response(pagina.corpo, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }))
    const lida = await preVisualizarLink("https://exemplo.pt/sem-fim", { fetchImpl: buscar as unknown as typeof fetch })
    expect(lida.title).toBe("Um título")
    expect(pagina.cancelado()).toBe(true)
    // The ceiling is 256 KB: a few pulls past it at most, never megabytes.
    expect(pagina.lidos()).toBeLessThanOrEqual(512 * 1024)
  })

  it("an answer that is not a page is not read at all", async () => {
    const video = corpoSemFim()
    const buscar = vi.fn(async () => new Response(video.corpo, { status: 200, headers: { "content-type": "video/mp4" } }))
    await expect(preVisualizarLink("https://exemplo.pt/filme.mp4", { fetchImpl: buscar as unknown as typeof fetch })).rejects.toThrow("the page is not a web page")
    expect(video.lidos()).toBeLessThanOrEqual(64 * 1024)
    expect(video.cancelado()).toBe(true)
  })

  it("an image that declares more than the ceiling is not read; one that lies about it is cancelled at the ceiling", async () => {
    const pagina = '<html><head><meta property="og:title" content="T"><meta property="og:image" content="https://exemplo.pt/grande.png"></head></html>'
    const declarada = corpoSemFim()
    const buscarDeclarada = vi.fn(async (alvo: string) =>
      alvo.endsWith(".png")
        ? new Response(declarada.corpo, { status: 200, headers: { "content-type": "image/png", "content-length": String(50_000_000) } })
        : new Response(pagina, { status: 200, headers: { "content-type": "text/html" } }),
    )
    const comDeclarada = await preVisualizarLink("https://exemplo.pt/a", { fetchImpl: buscarDeclarada as unknown as typeof fetch })
    expect(comDeclarada).toEqual({ title: "T" })
    expect(declarada.lidos()).toBeLessThanOrEqual(64 * 1024)

    const mentirosa = corpoSemFim()
    const buscarMentirosa = vi.fn(async (alvo: string) =>
      alvo.endsWith(".png")
        ? new Response(mentirosa.corpo, { status: 200, headers: { "content-type": "image/png" } })
        : new Response(pagina, { status: 200, headers: { "content-type": "text/html" } }),
    )
    const comMentirosa = await preVisualizarLink("https://exemplo.pt/a", { fetchImpl: buscarMentirosa as unknown as typeof fetch })
    expect(comMentirosa).toEqual({ title: "T" })
    expect(mentirosa.cancelado()).toBe(true)
    expect(mentirosa.lidos()).toBeLessThanOrEqual(2_000_000 + 128 * 1024)
  })

  it("only http and https addresses up to 2 048 characters are asked for", async () => {
    const buscar = vi.fn(async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }))
    for (const endereco of ["file:///etc/hosts", "javascript:alert(1)", "ftp://exemplo.pt/a", "não é um endereço", `https://exemplo.pt/${"a".repeat(2100)}`, 42 as unknown as string]) {
      await expect(preVisualizarLink(endereco, { fetchImpl: buscar as unknown as typeof fetch })).rejects.toThrow("the address is not a web address")
    }
    expect(buscar).not.toHaveBeenCalled()
  })

  it("two requests at a time at most: a third is refused, and a place frees when one ends", async () => {
    const soltar: (() => void)[] = []
    const buscar = vi.fn(
      () =>
        new Promise<Response>((resolve) =>
          soltar.push(() => resolve(new Response("<html><head><title>x</title></head></html>", { status: 200, headers: { "content-type": "text/html" } }))),
        ),
    )
    const deps = { fetchImpl: buscar as unknown as typeof fetch }
    const primeira = preVisualizarLink("https://exemplo.pt/1", deps)
    const segunda = preVisualizarLink("https://exemplo.pt/2", deps)
    await expect(preVisualizarLink("https://exemplo.pt/3", deps)).rejects.toThrow("too many link previews at once")
    expect(buscar).toHaveBeenCalledTimes(2)
    soltar.splice(0).forEach((fazer) => fazer())
    await Promise.all([primeira, segunda])
    const quarta = preVisualizarLink("https://exemplo.pt/4", deps)
    await new Promise((resolve) => setTimeout(resolve, 0))
    soltar.splice(0).forEach((fazer) => fazer())
    await expect(quarta).resolves.toBeTruthy()
  })
})
