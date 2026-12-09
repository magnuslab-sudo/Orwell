import { createServer, type Server } from "node:http"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { build } from "vite"
// @ts-expect-error plain JavaScript module, no declarations: it also runs alone (`npm run homepage`).
import { render } from "../homepage/build.mjs"
// @ts-expect-error plain JavaScript module, no declarations: main.js imports it in the browser.
import { phoneOf } from "../homepage/platform.js"

/**
 * The homepage v2 (December 2026), built the way production builds it.
 *
 * `pagina.test.ts` and `linguas.test.ts` read the source pages. This file builds the whole site
 * with Vite into a temporary folder and checks what would be served: both languages build, every
 * link and fragment resolves, the E2E line is there once, and nothing scrolls sideways
 * on a 390 px phone (Chromium, with and without JavaScript).
 */
const pasta = fileURLToPath(new URL("..", import.meta.url))
const ler = (nome: string): string => readFileSync(join(pasta, nome), "utf8")

/** Paths that other volumes serve in production (infra/Caddyfile), not this build. */
const DE_OUTROS = [/^\/app\//, /^\/transferencias\/$/, /^\/pt\/transferencias\/$/]

const LINHA_E2E = {
  en: "E2E with post-quantum encryption before it was cool.",
  pt: "E2E com cifra pós-quântica antes de estar na moda.",
} as const

const textoDe = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<head>[\s\S]*?<\/head>/, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")

describe("o gerador da homepage", () => {
  it("as páginas no repositório são as que homepage/build.mjs escreve", () => {
    // index.html and pt/index.html are generated: an edit by hand would be lost on the next run,
    // and an edit to the template that was not run would never reach the site.
    const { pages, css } = render() as { pages: Record<string, string>; css: string }
    expect(ler("index.html") === pages["index.html"], "corre: npm run homepage -w @enclave/site").toBe(true)
    expect(ler("pt/index.html") === pages["pt/index.html"], "corre: npm run homepage -w @enclave/site").toBe(true)
    expect(ler("homepage/generated.css") === css, "corre: npm run homepage -w @enclave/site").toBe(true)
  })

  it("o texto segue a grafia da aplicação: inglês britânico e português europeu", () => {
    // The same rules as packages/ui/src/linguas/variantes.test.ts, plus the pt-PT spelling the app
    // keeps ("acção", "projecto", "directo", "actual").
    const en = textoDe(ler("index.html"))
    const pt = textoDe(ler("pt/index.html"))
    for (const americano of [/\bcolors?\b/i, /\borganiz(e|es|ed|ing|ation|er|ers)\b/i, /\bcenters?\b/i, /\bcancel(ed|ing)\b/i, /\bbehaviors?\b/i, /\bfavorites?\b/i, /\blicenses?\b/i, /\bgray\b/i, /\banalyz(e|es|ed|ing)\b/i, /\bcatalogs?\b/i]) {
      expect(en).not.toMatch(americano)
    }
    for (const outra of [/\bvocês?\b/i, /\busuári[oa]s?\b/i, /\barquivos?\b/i, /\btelas?\b/i, /\bcelular(es)?\b/i, /\bsenhas?\b/i, /\bbaix(ar|e|a|ou|ado|ada)\b/i, /\bcontatos?\b/i, /\bregistros?\b/i, /\b(estou|está|estás|estamos|estão)\s+[a-zà-ú]+ndo\b/i]) {
      expect(pt).not.toMatch(outra)
    }
    for (const acordo of [/\ba[çc][ãa]o\b/i, /\ba[çc][õo]es\b/i, /\bprojetos?\b/i, /\bdiret[oa]s?\b/i, /\batua(l|is)\b/i, /\bativ[oa]s?\b/i, /\bótim[oa]s?\b/i, /\bexat[oa]s?\b/i, /\b(?:l|v)eem\b/i, /\bdire[çc][ãa]o\b/i]) {
      expect(pt).not.toMatch(acordo)
    }
  })
})

/**
 * Install Orwell on a phone (December 2026). It replaced the screenshot carousel ("The real app").
 * The labels are the ones the person sees: Safari and Chrome menus, and the app's own card
 * (`propostaDeAvisos` in packages/ui/src/linguas/en.ts and pt.ts).
 */
const INSTALAR = {
  en: {
    ficheiro: "index.html",
    titulos: ["iPhone and iPad", "Android"],
    ios: ["Safari", "orwell.pt/app/", '"Share"', '"Add to Home Screen"', "new icon", "other device", '"Turn on"', "iOS 16.4"],
    android: ["Chrome", "orwell.pt/app/", "three dots", '"Install app"', '"Add to Home screen"', "sign in"],
    botao: "Open orwell.pt/app/",
    nota: "On an iPhone, notifications only work in the app on the Home Screen.",
    velho: "The real app.",
  },
  pt: {
    ficheiro: "pt/index.html",
    titulos: ["iPhone e iPad", "Android"],
    ios: ["Safari", "orwell.pt/app/", '"Partilhar"', '"Adicionar ao ecrã principal"', "ícone novo", "outro aparelho", '"Ligar"', "iOS 16.4"],
    android: ["Chrome", "orwell.pt/app/", "três pontos", '"Instalar app"', '"Adicionar ao ecrã principal"', "entra"],
    botao: "Abrir orwell.pt/app/",
    nota: "Num iPhone, os avisos só funcionam na app do ecrã principal.",
    velho: "A app verdadeira.",
  },
} as const

describe.each(Object.entries(INSTALAR))("instalar no telemóvel (%s)", (_lingua, v) => {
  const html = ler(v.ficheiro)
  const seccao = /<section class="sec[^"]*" id="phone"[\s\S]*?<\/section>/.exec(html)?.[0] ?? ""
  const passos = (id: string): string => textoDe(new RegExp(`<ol class="inst-steps" id="${id}"[\\s\\S]*?<\\/ol>`).exec(seccao)?.[0] ?? "")

  it("a secção das capturas saiu, com as imagens e o carrossel", () => {
    expect(textoDe(html)).not.toContain(v.velho)
    expect(html).not.toMatch(/car-track|class="slide|<img\b/)
  })

  it("está entre os bots e as perguntas, com um título e uma lista ordenada por sistema", () => {
    expect(seccao).not.toBe("")
    expect(html.indexOf('id="phone"')).toBeGreaterThan(html.indexOf('id="bots"'))
    expect(html.indexOf('id="phone"')).toBeLessThan(html.indexOf('id="faq"'))
    expect(seccao).toMatch(/<h2\b[^>]*data-dx/)
    const h3 = [...seccao.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => textoDe(m[1] ?? "").trim())
    expect(h3.map((t) => t.split(/\s{2,}| in | no /)[0])).toEqual(v.titulos)
    expect(seccao.match(/<ol class="inst-steps"/g)).toHaveLength(2)
  })

  it("diz os passos do iPhone e do Android com as palavras do ecrã", () => {
    for (const p of v.ios) expect(passos("steps-ios")).toContain(p)
    for (const p of v.android) expect(passos("steps-android")).toContain(p)
    // The app, not the homepage: Home Screen apps keep their own data and must open /app/.
    expect(passos("steps-ios")).not.toMatch(/orwell\.pt(?!\/app\/)/)
  })

  it("tem o botão directo para a app e a nota dos avisos", () => {
    expect(seccao).toContain(`<a class="btn btn-p inst-open" href="/app/">${v.botao}</a>`)
    expect(textoDe(seccao)).toContain(v.nota)
  })

  it("só usa desenhos simples, sem logótipos de marcas", () => {
    expect(seccao).not.toMatch(/<img\b|apple|google|android\.svg|chrome\.svg|safari\.svg/i)
  })
})

describe.each([
  ["index.html", "What you see vs what the server sees.", "The same chat, twice."],
  ["pt/index.html", "O que tu vês e o que o servidor vê.", "A mesma conversa, duas vezes."],
])("a legenda do herói (%s)", (nome, legenda, velha) => {
  it("é só a frase curta", () => {
    const fig = /<figcaption class="stage-cap">([\s\S]*?)<\/figcaption>/.exec(ler(nome))?.[1] ?? ""
    expect(/<p>([^<]*)<\/p>/.exec(fig)?.[1]).toBe(legenda)
    expect(textoDe(ler(nome))).not.toContain(velha)
  })
})

describe("o sistema do telemóvel", () => {
  it.each([
    ["iPhone", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 }, "ios"],
    ["iPad em modo de secretária", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 }, "ios"],
    ["Android", { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 7) Mobile", platform: "Linux armv8l", maxTouchPoints: 5 }, "android"],
    ["Mac", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 }, null],
    ["Windows", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", platform: "Win32", maxTouchPoints: 0 }, null],
  ] as const)("reconhece %s", (_caso, pistas, esperado) => {
    expect(phoneOf(pistas)).toBe(esperado)
  })
})

describe("o que a homepage diz", () => {
  it.each(["index.html", "pt/index.html"])("%s: seis grupos em \"Cada grupo tem o seu lugar\" (3 + 3 no computador)", (nome) => {
    const cartoes = [...ler(nome).matchAll(/<li class="bub b(\d)">/g)].map((m) => m[1])
    expect(cartoes).toEqual(["1", "2", "3", "4", "5", "6"])
  })

  it.each(["index.html", "pt/index.html"])("%s: o Linux aparece, desligado e sem link", (nome) => {
    const tile = /<div class="plat plat-soon" aria-disabled="true">[\s\S]*?<\/div>/.exec(ler(nome))?.[0] ?? ""
    expect(textoDe(tile)).toMatch(nome === "index.html" ? /Linux\s*Coming soon/ : /Linux\s*Em breve/)
    expect(tile).not.toMatch(/<a\b|\shref="(?!#)/)
  })

  it.each(["index.html", "pt/index.html"])("%s: o Explorar só torna público o cartão, e os bots não lêem mensagens", (nome) => {
    const texto = textoDe(ler(nome))
    // Listed communities stay end-to-end encrypted; only the official public community is read by the server.
    expect(texto).not.toMatch(/listings in Explore are|listagens públicas do Explorar|anyone can read them|qualquer pessoa as pode ler/i)
    expect(texto).toMatch(nome === "index.html" ? /The shop window is public, the house is not\./ : /A montra é pública, a casa não\./)
    // The bot manifests (packages/protocol/src/officialBots.ts): RSS, GitHub and Uptime read nothing.
    expect(texto).not.toMatch(/It reads only what a member reads|Só lê o que um membro lê/)
    expect(texto).toMatch(nome === "index.html" ? /The official bots do not read your conversations\./ : /Os bots oficiais não lêem as vossas conversas\./)
  })
})

describe("o site construído", () => {
  let dist = ""
  let servidor: Server
  let base = ""

  beforeAll(async () => {
    dist = mkdtempSync(join(tmpdir(), "orwell-site-"))
    await build({
      root: pasta,
      configFile: join(pasta, "vite.config.ts"),
      logLevel: "silent",
      build: { outDir: dist, emptyOutDir: true },
    })
    // Caddy's routes for the site: a folder serves its index.html; other volumes answer a stub.
    servidor = createServer((pedido, resposta) => {
      let caminho = decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname)
      if (DE_OUTROS.some((r) => r.test(caminho))) return void resposta.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>outro</title>")
      if (caminho.endsWith("/")) caminho += "index.html"
      const ficheiro = normalize(join(dist, caminho))
      if (!ficheiro.startsWith(dist) || !existsSync(ficheiro) || statSync(ficheiro).isDirectory()) return void resposta.writeHead(404).end()
      const tipos: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2" }
      resposta.writeHead(200, { "content-type": tipos[extname(ficheiro)] ?? "application/octet-stream" }).end(readFileSync(ficheiro))
    })
    await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto))
    const endereco = servidor.address()
    base = `http://127.0.0.1:${typeof endereco === "object" && endereco ? endereco.port : 0}`
  }, 60_000)

  afterAll(() => {
    servidor?.close()
    if (dist) rmSync(dist, { recursive: true, force: true })
  })

  const paginasConstruidas = (): string[] => {
    const html: string[] = []
    const andar = (dir: string): void => {
      for (const nome of readdirSync(join(dist, dir))) {
        const relativo = dir ? `${dir}/${nome}` : nome
        if (statSync(join(dist, relativo)).isDirectory()) andar(relativo)
        else if (nome.endsWith(".html")) html.push(relativo)
      }
    }
    andar("")
    return html.sort()
  }

  it.each(["index.html", "pt/index.html"])("%s constrói-se, com o guião e a folha com impressão, sem marcadores por trocar", (nome) => {
    const html = readFileSync(join(dist, nome), "utf8").replace(/<!--[\s\S]*?-->/g, "")
    expect(html).toMatch(nome === "index.html" ? /^<!doctype html>\n<html lang="en">/ : /^<!doctype html>\n<html lang="pt-PT">/)
    expect(html).toMatch(/<script type="module" crossorigin src="\/assets\/main-[\w-]+\.js"><\/script>/)
    expect(html).toMatch(/<link rel="stylesheet" crossorigin href="\/assets\/main-[\w-]+\.css">/)
    expect(html).not.toMatch(/%[A-Z_]+%/)
    expect(html).not.toContain("homepage/")
    expect(html).not.toContain("packages/ui")
  })

  it("continua a dar à página de transferências o guião e a folha que ela pede", () => {
    // scripts/publicar-instaladores.mjs writes the downloads page against `sistema-<hash>.js` and
    // `estilo-<hash>.css` of this build.
    const assets = readdirSync(join(dist, "assets"))
    expect(assets.filter((n) => /^sistema-[\w-]+\.js$/.test(n))).toHaveLength(1)
    expect(assets.filter((n) => /^estilo-[\w-]+\.css$/.test(n))).toHaveLength(1)
  })

  it("todos os links e recursos internos existem, e todos os fragmentos têm destino", () => {
    const paginas = paginasConstruidas()
    expect(paginas).toHaveLength(8)
    const falhas: string[] = []
    for (const pagina of paginas) {
      const html = readFileSync(join(dist, pagina), "utf8").replace(/<!--[\s\S]*?-->/g, "")
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
      for (const [, atributo, valor] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
        if (!valor || /^(https?:|mailto:)/.test(valor)) continue
        if (valor.startsWith("#")) {
          if (!ids.has(valor.slice(1))) falhas.push(`${pagina}: ${atributo}="${valor}" sem destino`)
          continue
        }
        const url = new URL(valor, `http://x/${pagina}`)
        if (DE_OUTROS.some((r) => r.test(url.pathname))) continue
        const caminho = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname
        if (!existsSync(join(dist, caminho))) falhas.push(`${pagina}: ${atributo}="${valor}" não existe`)
      }
    }
    expect(falhas).toEqual([])
  })

  it.each([
    ["index.html", LINHA_E2E.en],
    ["pt/index.html", LINHA_E2E.pt],
  ])("%s tem a linha do E2E, à letra, uma vez", (nome, linha) => {
    const texto = textoDe(readFileSync(join(dist, nome), "utf8"))
    expect(texto.split(linha).length - 1).toBe(1)
  })

  it.each(["/", "/pt/"])("%s: os cartões dos bots têm tudo lá dentro, frente e verso, de 320 a 1600 px", async (caminho) => {
    // Every line, marker and icon of the 4 bot cards (front and back) and of "And much more" sits
    // inside its card; the "where it runs" icon keeps its size and never shrinks into a dot.
    const { chromium } = await import("playwright")
    const browser = await chromium.launch()
    try {
      for (const largura of [320, 390, 768, 1280, 1600]) for (const colorScheme of ["dark", "light"] as const) for (const javaScriptEnabled of [true, false]) {
        const contexto = await browser.newContext({ viewport: { width: largura, height: 900 }, colorScheme, javaScriptEnabled, reducedMotion: "reduce" })
        const pagina = await contexto.newPage()
        await pagina.goto(base + caminho, { waitUntil: "load" })
        await pagina.evaluate(() => document.fonts.ready)
        await pagina.evaluate(() => document.querySelectorAll(".bot").forEach((b) => b.setAttribute("aria-expanded", "true")))
        await pagina.waitForTimeout(900)
        const m = await pagina.evaluate(() => {
          const fora: string[] = []
          for (const cartao of document.querySelectorAll(".bot .face, .bot-more")) {
            const c = cartao.getBoundingClientRect()
            for (const e of cartao.querySelectorAll("*")) {
              const r = e.getBoundingClientRect()
              if (!r.width || !r.height) continue
              if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5)
                fora.push(`${e.tagName} ${Math.round(r.left)}..${Math.round(r.right)} / ${Math.round(c.left)}..${Math.round(c.right)}`)
            }
            if (getComputedStyle(cartao).opacity === "0") fora.push("uma face invisível")
          }
          const icones = [...document.querySelectorAll(".back .dev svg")].map((s) => Math.round(s.getBoundingClientRect().width))
          return { fora, icones, marcadores: [...document.querySelectorAll("#bots li")].map((li) => getComputedStyle(li).listStyleType) }
        })
        const onde = `${caminho} ${largura} ${colorScheme} JS ${javaScriptEnabled}`
        expect(m.fora, onde).toEqual([])
        for (const i of m.icones) expect(i, onde).toBeGreaterThanOrEqual(18)
        for (const t of m.marcadores) expect(t, onde).toBe("none")
        await contexto.close()
      }
    } finally {
      await browser.close()
    }
  }, 120_000)

  it.each(["/", "/pt/"])("%s: a linha do E2E cabe numa só linha, de 320 a 1600 px", async (caminho) => {
    const { chromium } = await import("playwright")
    const browser = await chromium.launch()
    try {
      for (const largura of [320, 390, 768, 1280, 1600]) {
        const contexto = await browser.newContext({ viewport: { width: largura, height: 900 }, reducedMotion: "reduce" })
        const pagina = await contexto.newPage()
        await pagina.goto(base + caminho, { waitUntil: "load" })
        await pagina.evaluate(() => document.fonts.ready)
        const m = await pagina.evaluate(() => {
          const linha = document.querySelector(".hero .pq > span") as HTMLElement
          const r = linha.getBoundingClientRect(), p = (linha.parentElement as HTMLElement).getBoundingClientRect()
          const cs = getComputedStyle(linha)
          return { altura: r.height, letra: parseFloat(cs.fontSize), alturaDaLinha: parseFloat(cs.lineHeight), direita: r.right, limite: p.right, largura: document.documentElement.scrollWidth, janela: document.documentElement.clientWidth }
        })
        const onde = `${caminho} a ${largura} px: ${JSON.stringify(m)}`
        expect(m.altura, onde).toBeLessThan(m.alturaDaLinha * 1.5)
        expect(m.direita, onde).toBeLessThanOrEqual(m.limite + 0.5)
        expect(m.largura, onde).toBeLessThanOrEqual(m.janela)
        // Readable: at least 12 px from 390 px up; at 320 px it shrinks to fit.
        if (largura >= 390) expect(m.letra, onde).toBeGreaterThanOrEqual(12)
        await contexto.close()
      }
    } finally {
      await browser.close()
    }
  }, 60_000)

  it.each(["/", "/pt/"])("%s não rola de lado num telemóvel de 390 px, com e sem JavaScript", async (caminho) => {
    const { chromium } = await import("playwright")
    const browser = await chromium.launch()
    try {
      for (const javaScriptEnabled of [true, false]) {
        const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, javaScriptEnabled })
        const pagina = await contexto.newPage()
        const erros: string[] = []
        pagina.on("pageerror", (e) => erros.push(String(e)))
        await pagina.goto(base + caminho, { waitUntil: "load" })
        await pagina.waitForTimeout(400)
        const medida = await pagina.evaluate(() => ({ largura: document.documentElement.scrollWidth, janela: document.documentElement.clientWidth }))
        expect(medida.largura, `JavaScript ${javaScriptEnabled ? "ligado" : "desligado"}`).toBeLessThanOrEqual(medida.janela)
        expect(erros).toEqual([])
        await contexto.close()
      }
    } finally {
      await browser.close()
    }
  }, 60_000)
})
