import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations: it is run by
// `node scripts/publicar-instaladores.mjs` and isn't part of any build.
import { CAMINHOS, FICHEIROS, paginaDeTransferencias } from "../../../scripts/pagina-de-transferencias.mjs"
import { sistemaDe } from "../src/telefone.js"

/**
 * The downloads page in both languages.
 *
 * Since November 3, 2026 English lives at `/transferencias/` and Portuguese
 * at `/pt/transferencias/`, like the other pages (`linguas.test.ts`). The
 * page is generated when installers are published, so it does not live in the
 * site folder: we generate it here with test data and verify the output.
 * Same rules as other pages: `lang`, `hreflang`, `canonical`, the selector,
 * links in the same language, no dashes and no untranslated text.
 */
const caddyfile = readFileSync(fileURLToPath(new URL("../../../infra/Caddyfile", import.meta.url)), "utf8")

const DADOS = {
  versao: "1.0.8",
  versaoCurta: "1.0",
  nomeDaVersao: "Arca",
  folha: "estilo-ensaio.css",
  guiao: "telefone-ensaio.js",
  folhaDoTelefone: "telefone-ensaio.css",
  simbolos: '<symbol id="i-marca" viewBox="0 0 24 24"><path d="M0 0h1" /></symbol>',
  ficheiros: [
    { nome: "Orwell-1.0.8-macos-universal.dmg", sistema: "macOS", bytes: 200 * 1024 * 1024, soma: "a".repeat(64) },
    { nome: "Orwell-1.0.8-windows-x64.exe", sistema: "Windows", bytes: 120 * 1024 * 1024, soma: "b".repeat(64) },
  ],
}

type Lingua = "en" | "pt"
type Botoes = { macOS: string; Windows: string }
const VERSOES: { lingua: Lingua; inicio: string; legais: string[]; botoes: Botoes; nota: string; emBreve: string }[] = [
  {
    lingua: "en",
    inicio: "/",
    legais: ["/privacy.html", "/terms.html", "/ambassadors.html"],
    botoes: { macOS: "Download for macOS", Windows: "Download for Windows" },
    nota: "This page runs a single script, from this origin, to put the file for your system first.",
    emBreve: "Coming soon",
  },
  {
    lingua: "pt",
    inicio: "/pt/",
    legais: ["/pt/privacidade.html", "/pt/termos.html", "/pt/embaixadores.html"],
    botoes: { macOS: "Descarregar para macOS", Windows: "Descarregar para Windows" },
    nota: "Esta página corre um só guião, desta origem, para pôr primeiro o ficheiro do teu sistema.",
    emBreve: "Em breve",
  },
]

/** The text readers see: no comments, no images, no `<head>` (except title and
 *  description), and nothing marked with a different `lang`. */
function textoVisivel(html: string, lingua: Lingua): string {
  const cabeca = /<head>[\s\S]*?<\/head>/.exec(html)?.[0] ?? ""
  const titulo = /<title>([^<]*)<\/title>/.exec(cabeca)?.[1] ?? ""
  const descricao = /<meta\s+name="description"\s+content="([^"]*)"/.exec(cabeca)?.[1] ?? ""
  const corpo = (/<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/g, " ")
    .replace(new RegExp(`<(a|span|p)\\b[^>]*\\blang="(?!${lingua})[^"]*"[^>]*>[\\s\\S]*?<\\/\\1>`, "g"), " ")
  return [titulo, descricao, corpo.replace(/<[^>]+>/g, " ")].join(" ").replace(/\s+/g, " ")
}

describe.each(VERSOES)("a página de transferências ($lingua)", (versao) => {
  const html: string = paginaDeTransferencias(versao.lingua, DADOS)
  const cabeca = /<head>[\s\S]*?<\/head>/.exec(html)?.[0] ?? ""
  const topo = /<header class="topo">[\s\S]*?<\/header>/.exec(html)?.[0] ?? ""
  const rodape = /<footer class="rodape">[\s\S]*?<\/footer>/.exec(html)?.[0] ?? ""
  const aqui: string = CAMINHOS[versao.lingua]

  it("grava-se no sítio que o Caddy serve", () => {
    expect(FICHEIROS[versao.lingua]).toBe(versao.lingua === "en" ? "index.html" : "pt/index.html")
    expect(CAMINHOS).toEqual({ en: "/transferencias/", pt: "/pt/transferencias/" })
  })

  it("diz a língua certa no `<html lang>` e no `og:locale`", () => {
    expect(html).toMatch(new RegExp(`^<!doctype html>\\n<html lang="${versao.lingua === "en" ? "en" : "pt-PT"}">`))
    const [lingua, outra] = versao.lingua === "en" ? ["en_GB", "pt_PT"] : ["pt_PT", "en_GB"]
    expect(cabeca).toContain(`<meta property="og:locale" content="${lingua}" />`)
    expect(cabeca).toContain(`<meta property="og:locale:alternate" content="${outra}" />`)
  })

  it("declara o par hreflang, com o inglês por omissão, e o canonical é ela própria", () => {
    expect(cabeca).toContain(`<link rel="canonical" href="https://orwell.pt${aqui}" />`)
    expect(cabeca).toContain('<link rel="alternate" hreflang="en" href="https://orwell.pt/transferencias/" />')
    expect(cabeca).toContain('<link rel="alternate" hreflang="pt" href="https://orwell.pt/pt/transferencias/" />')
    expect(cabeca).toContain('<link rel="alternate" hreflang="x-default" href="https://orwell.pt/transferencias/" />')
  })

  it('tem o selector "EN · PT" só no rodapé, a levar à outra língua', () => {
    // Same as the other pages.
    expect(topo).not.toBe("")
    expect(topo).not.toContain('class="linguas"')
    expect(topo).not.toMatch(/hreflang=/)
    expect(html.match(/<nav class="linguas"/g)).toHaveLength(1)
    const selector = /<nav class="linguas"[\s\S]*?<\/nav>/.exec(rodape)?.[0] ?? ""
    expect(selector).not.toBe("")
    const en = /<a href="([^"]+)" hreflang="en"[^>]*>EN<\/a>/.exec(selector)
    const pt = /<a href="([^"]+)" hreflang="pt"[^>]*>PT<\/a>/.exec(selector)
    expect(en?.[1]).toBe("/transferencias/")
    expect(pt?.[1]).toBe("/pt/transferencias/")
    const [actual, outra] = versao.lingua === "en" ? [en?.[0], pt?.[0]] : [pt?.[0], en?.[0]]
    expect(actual).toContain('aria-current="page"')
    expect(outra).toContain(`lang="${versao.lingua === "en" ? "pt" : "en"}"`)
    expect(selector.indexOf(">EN<")).toBeLessThan(selector.indexOf(">PT<"))
  })

  it("tem o topo das outras páginas: a marca, que leva à página de entrada da mesma língua, e o Entrar", () => {
    // "Home" moved to the footer, like on the other pages (direction "02 Editorial").
    expect(html).toContain('<body class="editorial">')
    expect(topo).toContain(`<a class="marca" href="${versao.inicio}">`)
    expect(topo).toContain(`<a class="topo-entrar" href="/app/">${versao.lingua === "en" ? "Sign in" : "Entrar"}</a>`)
    expect(rodape).toContain(`<a href="${versao.inicio}">${versao.lingua === "en" ? "Home" : "Início"}</a>`)
  })

  it("não tem o estilo antigo: nem céu, nem selo, nem cartões numerados", () => {
    expect(html).not.toContain('class="ceu"')
    expect(html).not.toContain("cabeca-selo")
    expect(html).not.toContain('class="passos"')
    expect(html).not.toContain('class="descargas"')
    expect(html).not.toContain('class="topo-links"')
  })

  it("o rodapé tem os mesmos links das outras páginas, com o Apoiar", () => {
    const nav = /<nav class="rodape-links">[\s\S]*?<\/nav>/.exec(rodape)?.[0] ?? ""
    const links = [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1])
    expect(links).toEqual([
      versao.inicio,
      aqui,
      ...versao.legais,
      "https://ko-fi.com/orwell_eu",
      "mailto:orwell.eu@proton.me",
    ])
  })

  it("os links do site ficam na mesma língua, fora o selector e os instaladores", () => {
    const semSelector = html.replace(/<nav class="linguas"[\s\S]*?<\/nav>/g, "").replace(/<!--[\s\S]*?-->/g, "")
    const links = [...semSelector.matchAll(/<a\b[^>]*\bhref="(\/[^"]*)"/g)]
      .map((m) => m[1] as string)
      .filter((href) => !href.startsWith("/app/") && !/^\/transferencias\/[^/]+\.(dmg|exe|AppImage|deb)$/.test(href))
      // Third-party notices are one file, in both languages (1.2.1).
      .filter((href) => href !== "/terceiros.txt")
    expect(links.length).toBeGreaterThan(0)
    for (const href of links) {
      if (versao.lingua === "pt") expect(href, href).toMatch(/^\/pt\//)
      else expect(href, href).not.toMatch(/^\/pt\b|\/(embaixadores|privacidade|termos)\.html/)
    }
    for (const legal of versao.legais) expect(rodape).toContain(`href="${legal}"`)
  })

  it("os instaladores e as somas são os mesmos nas duas línguas", () => {
    for (const f of DADOS.ficheiros) {
      expect(html).toContain(`href="/transferencias/${f.nome}"`)
      expect(html).toContain(`<span class="descarga-rotulo">SHA-256</span>${f.soma}</code>`)
    }
    expect(html).toContain(`>${versao.lingua === "en" ? "Version" : "Versão"} 1.0.8<`)
    expect(html).toContain('Orwell 1.0 "Arca"')
    expect(cabeca).toContain('<link rel="stylesheet" href="/assets/estilo-ensaio.css" />')
  })

  it("the page links the sums of this version in another place, the GitHub release (1.4.20)", () => {
    expect(html).toContain('href="https://github.com/magnuslab-sudo/orwell/releases/download/v1.0.8/somas-sha256.txt"')
  })

  it("cada instalador é um botão com o sistema no nome, e por baixo a versão, o tamanho e a soma", () => {
    // The button is the site's main focus.
    const instaladores = /<ul class="instaladores">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? ""
    const itens = [...instaladores.matchAll(/<li class="instalador instalador-(\w+)">([\s\S]*?)<\/li>/g)]
    expect(itens.map((m) => m[1])).toEqual(["macos", "windows"])
    for (const [i, f] of DADOS.ficheiros.entries()) {
      const item = itens[i]?.[2] ?? ""
      const botao = `<a class="botao botao-forte botao-instalador" href="/transferencias/${f.nome}">${versao.botoes[f.sistema as keyof Botoes]} <span aria-hidden="true">→</span></a>`
      expect(item).toContain(botao)
      const meta = /<p class="instalador-meta">([\s\S]*?)<\/p>/.exec(item)?.[1] ?? ""
      expect(meta.replace(/<[^>]+>/g, "")).toBe(
        `${versao.lingua === "en" ? "Version" : "Versão"} 1.0.8 · ${f.bytes / 1024 / 1024} MB · ${f.nome}`,
      )
      // Order inside the card: button, then metadata, then total.
      const posBotao = item.indexOf(botao)
      expect(posBotao).toBeGreaterThan(-1)
      expect(item.indexOf('class="instalador-meta"')).toBeGreaterThan(posBotao)
      expect(item.indexOf(f.soma)).toBeGreaterThan(item.indexOf('class="instalador-meta"'))
    }
    // The old card with just "Download" is gone.
    expect(html).not.toMatch(/class="botao[^"]*"[^>]*>(Download|Descarregar)<\/a>/)
  })

  it("Linux aparece depois dos instaladores, desligado: sem ligação nem soma, com «Em breve» (como a homepage)", () => {
    const instaladores = /<ul class="instaladores">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? ""
    const linux = /<li class="instalador instalador-linux instalador-em-breve" aria-disabled="true">([\s\S]*?)<\/li>/.exec(instaladores)?.[1]
    expect(linux).toBeDefined()
    expect(linux).toContain('<span class="botao-instalador" aria-disabled="true">Linux</span>')
    expect(linux).toContain(`<p class="instalador-meta">${versao.emBreve}</p>`)
    expect(linux).not.toMatch(/<a\b|href=|SHA-256|<code/)
    // Last: the files the visitor can take come first.
    expect(instaladores.lastIndexOf("<li")).toBe(instaladores.indexOf('<li class="instalador instalador-linux'))
  })

  it("um sistema sem botão faz falhar a página, em vez de a escrever sem rótulo", () => {
    const ficheiros = [{ nome: "Orwell.pkg", sistema: "Haiku", bytes: 1, soma: "c".repeat(64) }]
    expect(() => paginaDeTransferencias(versao.lingua, { ...DADOS, ficheiros })).toThrow(/Haiku/)
    expect(() => paginaDeTransferencias(versao.lingua, { ...DADOS, guiao: "" })).toThrow(/guião/)
  })

  it("põe primeiro o botão do sistema de quem visita, pelo guião do site e pela folha", () => {
    expect(cabeca).toContain('<script type="module" src="/assets/telefone-ensaio.js"></script>')
    expect(cabeca).toContain('<link rel="stylesheet" href="/assets/telefone-ensaio.css" />')
    const folha = readFileSync(fileURLToPath(new URL("../src/estilo.css", import.meta.url)), "utf8")
    expect(folha).toMatch(
      /:root\[data-sistema="windows"\] \.instalador-windows,\s*:root\[data-sistema="macos"\] \.instalador-macos \{\s*order: -1;/,
    )
    expect(folha).toMatch(/\.instaladores \{\s*display: grid;/)
  })

  it("mantém a promessa do rodapé: um só guião, desta origem, e nenhum pedido a mais ninguém", () => {
    const guioes = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[0])
    expect(guioes).toEqual(['<script type="module" src="/assets/telefone-ensaio.js"></script>'])
    expect(html).not.toMatch(/\sstyle="|<style\b/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(rodape.replace(/\s+/g, " ")).toContain(versao.nota)
    const politica = /http-equiv="Content-Security-Policy"\s*content="([^"]+)"/.exec(html)?.[1] ?? ""
    expect(politica).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    )
    // A `src` and a `<link href>` are the browser fetching on its own; an `<a href>`
    // is a person choosing to follow a link (the "Support" footer link to Ko-fi),
    // as in `pagina.test.ts`.
    expect(html).not.toMatch(/\bsrc="https?:\/\/(?!orwell\.pt\/)/)
    expect(html).not.toMatch(/<link\b[^>]*\bhref="https?:\/\/(?!orwell\.pt\/)/)
  })

  it("não tem travessões no texto que se lê", () => {
    expect(textoVisivel(html, versao.lingua)).not.toMatch(/[—–]/)
  })

  it("não ficou texto da outra língua por traduzir", () => {
    const texto = textoVisivel(html, versao.lingua)
    if (versao.lingua === "en") {
      expect(texto).not.toMatch(/[ãõçáàâéêíóôú]/i)
      expect(texto).not.toMatch(/\b(não|que|para|com|uma|um|os|tu|teu|tua|está|são|mais|nós|página)\b/i)
    } else {
      expect(texto).not.toMatch(/\b(the|and|you|your|with|this|that|is|are|of|we|our|for)\b/i)
    }
  })
})

describe("o Caddyfile, para as transferências", () => {
  const blocoDe = (nome: string): string => new RegExp(`@${nome} \\{([\\s\\S]*?)\\n\\t\\}`).exec(caddyfile)?.[1] ?? ""
  const raiz = blocoDe("primeiraVisitaPt")
  const transferencias = blocoDe("primeiraVisitaPtTransferencias")
  const linha = (bloco: string, inicio: string): string =>
    bloco.split("\n").find((l) => l.trim().startsWith(inicio))?.trim() ?? ""

  it("serve a portuguesa em /pt/transferencias/, a partir do volume dos instaladores", () => {
    const bloco = /handle \/pt\/transferencias\/ \{([\s\S]*?)\n\t\}/.exec(caddyfile)?.[1] ?? ""
    expect(bloco).toContain("root * /srv")
    expect(bloco).toContain("rewrite * /transferencias/pt/index.html")
    expect(bloco).toContain("file_server")
  })

  it("escolhe a língua da primeira visita com a mesma regra da raiz, e com 302", () => {
    // The same pattern and the same exception for visitors from the site itself:
    // the 14 cases in `linguas.test.ts` apply here too.
    expect(transferencias).toContain("path /transferencias/\n")
    expect(linha(transferencias, "header_regexp")).not.toBe("")
    expect(linha(transferencias, "header_regexp")).toBe(linha(raiz, "header_regexp"))
    expect(linha(transferencias, "not expression")).toBe(linha(raiz, "not expression"))
    expect(caddyfile).toContain("redir @primeiraVisitaPtTransferencias /pt/transferencias/ 302")
    expect(caddyfile).toMatch(/@transferencias path \/transferencias\/\n\theader @transferencias Vary "Accept-Language, Referer"/)
  })

  it("não redirecciona os instaladores nem os manifestos, só a página", () => {
    // `path /transferencias/` is the exact path: `versao.json` and `.dmg` files
    // stay outside, and the installed app still finds them.
    expect(transferencias).not.toMatch(/path \/transferencias\/\*/)
  })

  it("dá um endereço só à página portuguesa", () => {
    expect(caddyfile).toContain("redir /pt/transferencias /pt/transferencias/ 301")
    expect(caddyfile).toContain("@transferenciasPtNoDisco path /transferencias/pt /transferencias/pt/ /transferencias/pt/index.html")
    expect(caddyfile).toContain("redir @transferenciasPtNoDisco /pt/transferencias/ 301")
  })
})

/*
  Every in-page link of the downloads page lands on something (1.4.11). The mobile item
  pointed at "/#telemovel" while the homepage section is "phone": the visitor landed at
  the top. Each "<page>#<id>" must name an id on the built homepage of that language.
*/
describe("the downloads page's links to the homepage land on a section", () => {
  const inicio = (lingua: Lingua): string =>
    readFileSync(fileURLToPath(new URL(lingua === "en" ? "../index.html" : "../pt/index.html", import.meta.url)), "utf8")

  for (const { lingua, inicio: raiz } of VERSOES) {
    it(`${lingua}: every #id it links to exists on ${raiz}`, () => {
      const html = paginaDeTransferencias(lingua, DADOS)
      const ancoras = [...html.matchAll(/href="([^"]*)#([^"]+)"/g)].map(([, pagina, id]) => ({ pagina, id }))
      expect(ancoras.length).toBeGreaterThan(0)
      const idsDe = (texto: string): Set<string> => new Set([...texto.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id!))
      const naPropria = idsDe(html)
      const noInicio = idsDe(inicio(lingua))
      for (const { pagina, id } of ancoras) {
        // "#x" is on this page (the symbols); "<homepage>#x" is a section of the homepage.
        if (pagina === "") {
          expect(naPropria.has(id!), `#${id} has no such id on this page`).toBe(true)
          continue
        }
        expect(pagina, `#${id} points at ${pagina}`).toBe(raiz)
        expect(noInicio.has(id!), `${raiz}#${id} has no such id`).toBe(true)
      }
    })
  }

  it("the mobile item gives one line per platform with its key step, en-GB and pt-PT", () => {
    const en = paginaDeTransferencias("en", DADOS)
    expect(en).toContain("iPhone: Safari › orwell.pt/app/ › Share › Add to Home Screen.")
    expect(en).toContain("Android: Chrome › orwell.pt/app/ › menu › Install app.")
    const pt = paginaDeTransferencias("pt", DADOS)
    expect(pt).toContain("iPhone: Safari › orwell.pt/app/ › Partilhar › Adicionar ao ecrã principal.")
    expect(pt).toContain("Android: Chrome › orwell.pt/app/ › menu › Instalar aplicação.")
  })
})

/*
  The phone install steps (09/12/2026): on the downloads page, in a section `#phone`,
  moved from the homepage. The same steps and labels as the screens say them; the visitor's
  phone first (by the page's one script), iPhone first without it.
*/
const TELEFONE = {
  en: {
    titulos: ["iPhone and iPad", "Android"],
    ios: ["Safari", "orwell.pt/app/", '"Share"', '"Add to Home Screen"', "new icon", "other device", '"Turn on"', "iOS 16.4"],
    android: ["Chrome", "orwell.pt/app/", "three dots", '"Install app"', '"Add to Home screen"', "sign in"],
    botao: "Open orwell.pt/app/",
    nota: "On an iPhone, notifications only work in the app on the Home Screen.",
  },
  pt: {
    titulos: ["iPhone e iPad", "Android"],
    ios: ["Safari", "orwell.pt/app/", '"Partilhar"', '"Adicionar ao ecrã principal"', "ícone novo", "outro aparelho", '"Ligar"', "iOS 16.4"],
    android: ["Chrome", "orwell.pt/app/", "três pontos", '"Instalar app"', '"Adicionar ao ecrã principal"', "entra"],
    botao: "Abrir orwell.pt/app/",
    nota: "Num iPhone, os avisos só funcionam na app do ecrã principal.",
  },
} as const

describe.each(Object.entries(TELEFONE))("the phone section of the downloads page (%s)", (lingua, v) => {
  const html = paginaDeTransferencias(lingua, DADOS)
  const seccao = /<section\b[^>]*\sid="phone"[\s\S]*?<\/section>/.exec(html)?.[0] ?? ""
  const texto = (bloco: string): string => bloco.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
  const passos = (id: string): string => texto(new RegExp(`<ol\\b[^>]*id="${id}"[\\s\\S]*?<\\/ol>`).exec(seccao)?.[0] ?? "")

  it("is there, after the installers, with a heading and one ordered list per system, iPhone first", () => {
    expect(seccao).not.toBe("")
    expect(html.indexOf('id="phone"')).toBeGreaterThan(html.indexOf('class="instaladores"'))
    const h3 = [...seccao.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => texto(m[1] ?? "").trim())
    expect(h3.map((t) => t.split(/ in | no /)[0])).toEqual(v.titulos)
    expect(seccao.match(/<ol\b/g)).toHaveLength(2)
    expect(seccao.indexOf('id="passos-ios"')).toBeLessThan(seccao.indexOf('id="passos-android"'))
  })

  it("says the steps with the words on the screen", () => {
    for (const p of v.ios) expect(passos("passos-ios")).toContain(p)
    for (const p of v.android) expect(passos("passos-android")).toContain(p)
    expect(passos("passos-ios")).not.toMatch(/orwell\.pt(?!\/app\/)/)
  })

  it("has the button to the app and the note about iPhone notifications", () => {
    expect(seccao).toMatch(new RegExp(`<a class="botao botao-forte[^"]*" href="/app/">${v.botao}</a>`))
    expect(texto(seccao)).toContain(v.nota)
  })

  it("the one-line Android and iOS item points to #phone on this same page", () => {
    const caminhos = /<ul class="caminhos">[\s\S]*?<\/ul>/.exec(html)?.[0] ?? ""
    expect(caminhos).toContain('href="#phone"')
    expect(caminhos).not.toMatch(/href="\/(pt\/)?#phone"/)
  })
})

describe("the phone section's script and stylesheet", () => {
  const ler = (nome: string): string => readFileSync(fileURLToPath(new URL(`../src/${nome}`, import.meta.url)), "utf8")
  it("put the visitor's phone first, and draw 44 px targets", () => {
    const folha = ler("telefone.css")
    expect(folha).toMatch(/:root\[data-telefone="android"\] #telefone-android\s*\{\s*order: -1;/)
    expect(folha).toMatch(/min-height: 44px/)
    expect(ler("telefone.ts")).toMatch(/dataset\.telefone/)
  })
})


/*
  Linux on the downloads page: optional per version. With its two files the page has one button
  (the .deb), the AppImage below it, how to open each, and the sums. Without them, "Coming soon"
  (tested above), and with one alone the page is not written.
*/
const LINUX = [
  { nome: "Orwell-1.0.8-linux-x86_64.AppImage", sistema: "Linux", formato: "AppImage", bytes: 130 * 1024 * 1024, soma: "c".repeat(64) },
  { nome: "Orwell-1.0.8-linux-amd64.deb", sistema: "Linux", formato: "deb", bytes: 90 * 1024 * 1024, soma: "d".repeat(64) },
]
const COM_LINUX = { ...DADOS, ficheiros: [...DADOS.ficheiros, ...LINUX] }
const FRASES = {
  en: { botao: "Download for Linux", outro: "Download the AppImage file", som: "On Linux, when you share your screen, the others do not hear the sound of your computer." },
  pt: { botao: "Descarregar para Linux", outro: "Descarregar o ficheiro AppImage", som: "No Linux, quando partilhas o ecrã, os outros não ouvem o som do teu computador." },
} as const

describe.each(VERSOES)("Linux on the downloads page ($lingua)", ({ lingua, emBreve }) => {
  const html: string = paginaDeTransferencias(lingua, COM_LINUX)
  const [appImage, deb] = LINUX as [(typeof LINUX)[0], (typeof LINUX)[0]]
  const itens = [...(/<ul class="instaladores">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "").matchAll(/<li class="instalador instalador-(\w+)">([\s\S]*?)<\/li>/g)]
  const item = itens.find((m) => m[1] === "linux")?.[2] ?? ""
  const seccao = /<section\b[^>]*\sid="linux"[\s\S]*?<\/section>/.exec(html)?.[0] ?? ""

  it("comes after macOS and Windows, with one button, the .deb, and the AppImage as a link", () => {
    expect(itens.map((m) => m[1])).toEqual(["macos", "windows", "linux"])
    expect(html).not.toContain(emBreve)
    expect(item.match(/class="botao /g)).toHaveLength(1)
    expect(item).toContain(`href="/transferencias/${deb.nome}">${FRASES[lingua].botao} <span`)
    expect(item).toContain(`<a href="/transferencias/${appImage.nome}">${FRASES[lingua].outro}</a>`)
    expect(item).toMatch(/Ubuntu, Debian (and|e) Mint/)
  })

  it("gives the sum of each file under its own name", () => {
    const ordem = [deb.nome + "</span>", deb.soma, appImage.nome + "</span>", appImage.soma].map((x) => item.indexOf(x))
    expect(ordem.every((i) => i > 0)).toBe(true)
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem)
    expect(html).toContain("sha256sum ")
  })

  it("says how to open each, with the real file names, and that screen sharing has no computer sound", () => {
    expect(item).toContain('href="#linux"')
    expect(seccao.match(/<ol\b/g)).toHaveLength(2)
    for (const comando of [`chmod +x ${appImage.nome}`, `./${appImage.nome}`, `sudo apt install ./${deb.nome}`]) {
      expect(seccao).toContain(`<code class="descarga-soma">${comando}</code>`)
    }
    expect(seccao).toContain("x86-64")
    // An AppImage does not open on Ubuntu 24.04 as it comes: those systems are sent to the .deb.
    expect(seccao).toMatch(/On Ubuntu, Debian and Mint, take the \.deb file|No Ubuntu, no Debian e no Mint, usa o ficheiro \.deb/)
    expect(seccao).toContain(FRASES[lingua].som)
    // The .deb has no update of its own: the page says it before the person chooses.
    expect(seccao).toMatch(/The AppImage updates itself\. With the \.deb file, Orwell tells you|O AppImage actualiza-se sozinho\. Com o ficheiro \.deb, o Orwell avisa/)
  })

  it("keeps the page's rules: no dash, no text of the other language, no inline style", () => {
    const texto = textoVisivel(html, lingua)
    expect(texto).not.toMatch(/[—–]/)
    if (lingua === "en") expect(texto).not.toMatch(/[ãõçáàâéêíóôú]/i)
    else expect(texto).not.toMatch(/\b(the|and|you|your|with|this|that|is|are|of|we|our|for)\b/i)
    expect(html).not.toMatch(/\sstyle="|<style\b/i)
  })

  it("is not written with one of the two files: a dead link or half a choice", () => {
    for (const so of LINUX) expect(() => paginaDeTransferencias(lingua, { ...DADOS, ficheiros: [...DADOS.ficheiros, so] })).toThrow(/AppImage e do \.deb/)
  })

  it("without the files, nothing on the page is about opening them", () => {
    const sem: string = paginaDeTransferencias(lingua, DADOS)
    expect(sem).not.toMatch(/id="linux"|#linux|AppImage|\.deb|sha256sum/)
  })
})

describe("the visitor's system on the downloads page (telefone.ts)", () => {
  const LINUX_X64 = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
  const CROS = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
  it.each([
    ["Linux, Firefox", { agente: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0", plataforma: "Linux x86_64", toques: 0 }, "linux"],
    ["Linux, Chrome", { agente: LINUX_X64, plataforma: "Linux", maquina: "Linux x86_64", movel: false, toques: 0 }, "linux"],
    ["Linux with a touch screen", { agente: LINUX_X64, plataforma: "Linux", maquina: "Linux x86_64", movel: false, toques: 10 }, "linux"],
    ["ChromeOS, by the user agent", { agente: CROS, plataforma: "Linux x86_64", toques: 0 }, undefined],
    ["ChromeOS, by userAgentData", { agente: "", plataforma: "Chrome OS", maquina: "Linux x86_64", movel: false, toques: 0 }, undefined],
    ["Android phone", { agente: "Mozilla/5.0 (Linux; Android 15; Pixel 7) Mobile", plataforma: "Linux armv8l", toques: 5 }, "telemovel"],
    ["Android tablet", { agente: "Mozilla/5.0 (Linux; Android 15; SM-X910)", plataforma: "Android", maquina: "Linux armv8l", movel: false, toques: 5 }, "telemovel"],
    ["Android asked for the desktop site", { agente: LINUX_X64, plataforma: "Linux", maquina: "Linux armv81", movel: false, toques: 5 }, undefined],
    ["Linux on ARM, no file for it", { agente: "Mozilla/5.0 (X11; Linux aarch64; rv:145.0) Gecko/20100101 Firefox/145.0", plataforma: "Linux aarch64", toques: 0 }, undefined],
    ["a television", { agente: "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36", plataforma: "Linux", toques: 0 }, undefined],
    ["Windows", { agente: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", plataforma: "Win32", toques: 0 }, "windows"],
    ["Mac", { agente: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", plataforma: "MacIntel", toques: 0 }, "macos"],
    ["iPad in desktop mode", { agente: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", plataforma: "MacIntel", toques: 5 }, "telemovel"],
  ] as const)("%s", (_caso, pistas, esperado) => {
    expect(sistemaDe(pistas)).toBe(esperado)
  })

  it("the Linux files come first for Linux, never the switched-off item", () => {
    const folha = readFileSync(fileURLToPath(new URL("../src/telefone.css", import.meta.url)), "utf8")
    expect(folha).toMatch(/:root\[data-sistema="linux"\] \.instalador-linux:not\(\.instalador-em-breve\) \{\s*order: -1;/)
  })
})
