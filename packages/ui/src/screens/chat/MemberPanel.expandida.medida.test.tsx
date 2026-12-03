// @vitest-environment node
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, type Browser, type Page } from "playwright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * The expanded member list of a big channel, measured in a real Chromium (1.4.4, from the owner).
 *
 * A channel over `MEMBROS_PARA_SO_LIGADOS` shows who is online and one line,
 * "+N people", that opens the rest. The owner saw a gap in the column once it
 * opened: the opened list was its own scroll box, capped at 60 % of the
 * window, so below it the column stayed empty down to the invite button, and
 * the rest of the people were hidden in a second scroll inside the first.
 *
 * What is measured: after "+N", there is one scroll in the column (the opened
 * list has none of its own), the rows fill the column down to the footer with
 * no empty band, the invite button sits right below the list at the bottom of
 * the column, and scrolling to the end shows the last person against the
 * footer. At 1280 px (the column beside the conversation), 1000 px (the
 * drawer) and 390 px (the phone's members screen), in the three themes.
 *
 * The panel is the real `MemberPanel`, mounted with React in the page (so the
 * "+N" click and the windowing run for real), inside the app's shell classes,
 * with the app's own sheet (`styles.css` and its imports, `styles-aurora.css`
 * after it on Aurora).
 *
 * `CAPTURAS_DIR=/some/dir` also writes one screenshot per case there.
 */

const AQUI = dirname(fileURLToPath(import.meta.url))
const ESTILOS = join(AQUI, "../..")
const ler = (nome: string): string => readFileSync(join(ESTILOS, nome), "utf8")
const importadas = (nome: string): string =>
  [...ler(nome).matchAll(/@import "\.\/styles\/([A-Za-z.]+)\.css"/g)].map((m) => ler(`styles/${m[1]}.css`)).join("\n")
const folha = importadas("styles.css")
const folhaAurora = importadas("styles-aurora.css")

/** 400 people, 6 online: the shape of the Orwell community. */
const ENTRADA = `
import { createRoot } from "react-dom/client"
import { MemberPanel } from "./MemberPanel.js"
const pessoas = Array.from({ length: 400 }, (_, i) => "@p" + String(i).padStart(3, "0") + ":s")
const nomes = new Map(pessoas.map((p, i) => [p, "Pessoa " + String(i).padStart(3, "0")]))
window.montar = (telemovel) => {
  createRoot(document.querySelector("#coluna")).render(
    <MemberPanel
      channel="!orwell:s"
      open
      onClose={() => {}}
      onVoltar={telemovel ? () => {} : undefined}
      members={pessoas}
      state="ready"
      onRetry={() => {}}
      me={pessoas[0]}
      directory={new Map()}
      nameFor={(m) => nomes.get(m) ?? m}
      onInvite={() => {}}
      podeConvidar
      onUserMenu={() => {}}
      onOpenProfile={() => {}}
      presenceFor={(m) => (pessoas.indexOf(m) < 6 ? "active" : "idle")}
    />,
  )
}
`

let codigo = ""
let browser: Browser
beforeAll(async () => {
  const saida = await build({
    stdin: { contents: ENTRADA, resolveDir: AQUI, loader: "tsx", sourcefile: "entrada.tsx" },
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
    // Vite's `?url` and `?worker` imports (the audio chain in the core) have no
    // part in a member list: an empty module stands in for each.
    plugins: [
      {
        name: "sem-recursos-do-vite",
        setup(construcao) {
          construcao.onResolve({ filter: /\?(url|worker|raw)$/ }, (pedido) => ({ path: pedido.path, namespace: "vazio" }))
          construcao.onLoad({ filter: /.*/, namespace: "vazio" }, () => ({ contents: "export default ''", loader: "js" }))
        },
      },
    ],
  })
  codigo = saida.outputFiles[0]!.text
  browser = await chromium.launch({ headless: true })
}, 120_000)
afterAll(async () => {
  await browser?.close()
})

type Tema = "escuro" | "claro" | "aurora"

function pagina(largura: number, tema: Tema): string {
  const telemovel = largura < 600
  const atributo = tema === "claro" ? ' data-theme="claro"' : tema === "aurora" ? ' data-theme="aurora"' : ""
  const estilos = `<style>${folha}</style>${tema === "aurora" ? `<style>${folhaAurora}</style>` : ""}`
  // `display: contents`: the mount point leaves the shell's grid as the app has it.
  const app = `<div class="app${telemovel ? " telemovel" : ""}"><nav class="rail"></nav><aside class="sidebar"></aside><main class="main with-members"><div class="timeline"></div><div id="coluna" style="display:contents"></div></main></div>`
  return `<!doctype html><html${atributo}><head><meta name="viewport" content="width=device-width">${estilos}</head><body style="margin:0">${app}</body></html>`
}

async function assentar(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finitas = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
    await Promise.all(finitas.map((a) => a.finished.catch(() => undefined)))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

/** Where things are in the column, now. */
async function medir(page: Page) {
  return page.evaluate(() => {
    const lista = document.querySelector("aside.members .member-list") as HTMLElement
    const janela = document.querySelector(".member-janela") as HTMLElement
    const rodape = document.querySelector(".members-footer") as HTMLElement
    const painel = document.querySelector("aside.members") as HTMLElement
    const caixaDaLista = lista.getBoundingClientRect()
    // The real rows of the opened list (the spacers have no button).
    const linhas = [...janela.querySelectorAll(":scope > li")].filter((li) => li.querySelector(".member-row"))
    const visiveis = linhas.map((li) => li.getBoundingClientRect()).filter((r) => r.bottom > caixaDaLista.top && r.top < caixaDaLista.bottom)
    // A list that scrolls on its own clips its rows at its own bottom edge.
    const corte = janela.scrollHeight > janela.clientHeight + 1 ? janela.getBoundingClientRect().bottom : Number.POSITIVE_INFINITY
    const fundoDasLinhas = Math.min(corte, Math.max(...visiveis.map((r) => r.bottom)))
    return {
      janelaRola: janela.scrollHeight > janela.clientHeight + 1,
      listaRola: lista.scrollHeight > lista.clientHeight + 1,
      vazioNoFundo: Math.max(0, caixaDaLista.bottom - fundoDasLinhas),
      rodapeColado: Math.abs(rodape.getBoundingClientRect().top - caixaDaLista.bottom),
      rodapeNoFim: Math.abs(painel.getBoundingClientRect().bottom - rodape.getBoundingClientRect().bottom),
      ultimaLinha: linhas.at(-1)?.textContent ?? "",
      fundoDaUltima: linhas.at(-1)?.getBoundingClientRect().bottom ?? 0,
      fundoDaLista: caixaDaLista.bottom,
      transborda: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })
}

async function abrir(largura: number, altura: number, tema: Tema): Promise<{ page: Page; fechar: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: largura, height: altura } })
  const page = await ctx.newPage()
  const erros: string[] = []
  page.on("pageerror", (erro) => erros.push(String(erro)))
  // A real origin, not `about:blank`: the app's modules read `localStorage`.
  await page.route("http://coluna.test/", (rota) => rota.fulfill({ contentType: "text/html", body: pagina(largura, tema) }))
  await page.goto("http://coluna.test/")
  await page.addScriptTag({ content: codigo })
  await page.evaluate((telemovel) => (window as unknown as { montar: (t: boolean) => void }).montar(telemovel), largura < 600)
  await page.waitForSelector(".member-mais", { timeout: 5000 }).catch(() => {
    throw new Error(`the panel did not mount: ${erros.join(" | ") || "no page error"}`)
  })
  await page.click(".member-mais")
  await page.waitForSelector(".member-janela .member-row")
  await assentar(page)
  return { page, fechar: () => ctx.close() }
}

const CASOS = ([
  [1280, 860],
  // A tall window: the old box stopped at 60 % of it, and the column below stayed empty.
  [1280, 1200],
  [1000, 800],
  [390, 844],
] as const).flatMap(([largura, altura]) => (["escuro", "claro", "aurora"] as const).map((tema) => ({ largura, altura, tema })))

describe("the expanded member list, measured", () => {
  it.each(CASOS)("$largura x $altura, $tema: one scroll, no gap, the invite button right below", async ({ largura, altura, tema }) => {
    const { page, fechar } = await abrir(largura, altura, tema)
    const captura = async (fase: string): Promise<void> => {
      if (!process.env.CAPTURAS_DIR) return
      mkdirSync(process.env.CAPTURAS_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.CAPTURAS_DIR, `membros-${largura}-${tema}-${fase}.png`) })
    }
    try {
      await captura("aberta")
      const m = await medir(page)
      expect(m.transborda).toBe(false)
      // The rows reach the bottom of the column: no empty band above the footer.
      expect(m.vazioNoFundo).toBeLessThanOrEqual(1)
      // The invite button sits right below the list, at the bottom of the column.
      expect(m.rodapeColado).toBeLessThanOrEqual(1)
      expect(m.rodapeNoFim).toBeLessThanOrEqual(1)

      // Half way and at the end, the window still covers the box.
      await page.evaluate(() => {
        const lista = document.querySelector("aside.members .member-list") as HTMLElement
        lista.scrollTop = lista.scrollHeight / 2
      })
      await assentar(page)
      await captura("meio")
      const meio = await medir(page)
      expect(meio.vazioNoFundo).toBeLessThanOrEqual(1)

      await page.evaluate(() => {
        const lista = document.querySelector("aside.members .member-list") as HTMLElement
        lista.scrollTop = lista.scrollHeight
      })
      await assentar(page)
      await captura("fim")
      const fim = await medir(page)
      expect(fim.ultimaLinha).toContain("Pessoa 399")
      expect(Math.abs(fim.fundoDaLista - fim.fundoDaUltima)).toBeLessThanOrEqual(16)
      // One scroll: the column's. The opened list is not a box of its own.
      expect(m.janelaRola).toBe(false)
      expect(m.listaRola).toBe(true)
    } finally {
      await fechar()
    }
  }, 60_000)
})
