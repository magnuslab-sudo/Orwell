import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, type Browser, type Page } from "playwright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { EnclaveBridge, Profile } from "../../bridge.js"
import { CallPanel } from "../call/CallPanel.js"
import { MemberPanel } from "./MemberPanel.js"

/**
 * The call in a voice room, measured in a real Chromium (1.4.3, from the owner).
 *
 * On a wide screen the members column stays on the right of the call, as beside
 * a text room: 224 px, against the window's right edge, top to bottom. The call
 * keeps a 12 px gutter (--space-4) from the communities bar side, from the top
 * and from the column. At 1100 px and below the column is a drawer, so the room
 * is the call alone; on the phone the call keeps no gutter.
 *
 * The shell is the app's (`.app` > rail, sidebar, `.main.com-sala`, the same
 * classes `App` and `ChatScreen` give it), with the real `CallPanel` and
 * `MemberPanel` inside, and the sheet is the app's own (`styles.css` and its
 * imports, and `styles-aurora.css` after it on Aurora, as `folha-da-aurora.ts`
 * loads it).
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

const EU = "@vera:s"
const PESSOAS = [EU, "@ana:s", "@rui:s"]
const NOMES: Record<string, string> = { "@vera:s": "Vera", "@ana:s": "Ana", "@rui:s": "Rui" }
const nameFor = (m: string): string => NOMES[m] ?? m
const directory = new Map<string, Profile>()

const call = { on: () => () => {}, setMuted: () => {}, setCameraOff: () => {} } as unknown as EnclaveBridge["call"]

const chamada = renderToStaticMarkup(
  <CallPanel
    call={call}
    channel="!lagar:s"
    participants={[{ address: "@ana:s", connected: true, stream: null, video: false }] as never}
    localStream={null}
    selfLabel="Vera"
    selfProfile={{ displayName: "Vera" } as Profile}
    selfAddress={EU}
    nameFor={nameFor}
    directory={directory}
    onLeave={() => {}}
    modo="sala"
    titulo="voz"
  />,
)

const membros = renderToStaticMarkup(
  <MemberPanel
    channel="!lagar:s"
    open={false}
    onClose={() => {}}
    members={PESSOAS}
    state="ready"
    onRetry={() => {}}
    me={EU}
    directory={directory}
    nameFor={nameFor}
    onInvite={() => {}}
    onUserMenu={() => {}}
    onOpenProfile={() => {}}
    presenceFor={() => "active"}
  />,
)

type Tema = "escuro" | "claro" | "aurora"

function pagina(largura: number, tema: Tema): string {
  const telemovel = largura < 600
  const atributo = tema === "claro" ? ' data-theme="claro"' : tema === "aurora" ? ' data-theme="aurora"' : ""
  const estilos = `<style>${folha}</style>${tema === "aurora" ? `<style>${folhaAurora}</style>` : ""}`
  const app = `<div class="app${telemovel ? " telemovel" : ""}"><nav class="rail"></nav><aside class="sidebar"></aside><main class="main with-members com-sala">${chamada}${membros}</main></div>`
  return `<!doctype html><html${atributo}><head><meta name="viewport" content="width=device-width">${estilos}</head><body style="margin:0">${app}</body></html>`
}

/** Waits for every finite animation (the `main` rises in as it appears), then one frame more. */
async function assentar(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finitas = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
    await Promise.all(finitas.map((a) => a.finished.catch(() => undefined)))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

async function medir(page: Page) {
  return page.evaluate(() => {
    const caixa = (seletor: string) => {
      const el = document.querySelector(seletor) as HTMLElement
      const r = el.getBoundingClientRect()
      return { display: getComputedStyle(el).display, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }
    }
    return {
      membros: caixa("aside.members"),
      chamada: caixa("section.call.call-sala"),
      cabeca: caixa(".call-head"),
      barra: caixa(".sidebar"),
      main: caixa(".main"),
      padding: getComputedStyle(document.querySelector("section.call.call-sala")!).padding,
      transborda: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })
}

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
}, 60_000)
afterAll(async () => {
  await browser?.close()
})

async function abrir(largura: number, altura: number, tema: Tema): Promise<{ page: Page; fechar: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: largura, height: altura } })
  const page = await ctx.newPage()
  await page.setContent(pagina(largura, tema))
  await assentar(page)
  if (process.env.CAPTURAS_DIR) {
    mkdirSync(process.env.CAPTURAS_DIR, { recursive: true })
    await page.screenshot({ path: join(process.env.CAPTURAS_DIR, `chamada-${largura}-${tema}.png`) })
  }
  return { page, fechar: () => ctx.close() }
}

const TEMAS: Tema[] = ["escuro", "claro", "aurora"]

describe("the call in a voice room, measured", () => {
  it.each(TEMAS)("1280 x 860, %s: the members column on the right, the call with a 12 px gutter", async (tema) => {
    const { page, fechar } = await abrir(1280, 860, tema)
    try {
      const m = await medir(page)
      expect(m.transborda).toBe(false)
      // The column: shown, 224 px, top to bottom of the main area, against the
      // window's right edge. Aurora's shell keeps its own 12 px around every
      // panel, the column of a text room included, so there it ends at 1268.
      const margemDaConcha = tema === "aurora" ? 12 : 0
      expect(m.membros.display).toBe("flex")
      expect(m.membros.width).toBe(224)
      expect(m.membros.right).toBe(1280 - margemDaConcha)
      expect(m.membros.top).toBe(m.main.top)
      expect(m.membros.bottom).toBe(m.main.bottom)
      // The call's head keeps 12 px from the sidebar side, from the window's
      // top and from the column, in every theme.
      expect(m.cabeca.left - m.barra.right).toBe(12)
      expect(m.cabeca.top).toBe(12)
      expect(m.membros.left - m.cabeca.right).toBe(12)
    } finally {
      await fechar()
    }
  }, 60_000)

  it.each(TEMAS)("1000 x 800, %s: the column is a drawer, so the room is the call alone", async (tema) => {
    const { page, fechar } = await abrir(1000, 800, tema)
    try {
      const m = await medir(page)
      expect(m.transborda).toBe(false)
      expect(m.membros.display).toBe("none")
      expect(m.chamada.right).toBe(m.main.right)
    } finally {
      await fechar()
    }
  }, 60_000)

  it.each(TEMAS)("390 x 844, %s: the phone, the call alone and without a gutter", async (tema) => {
    const { page, fechar } = await abrir(390, 844, tema)
    try {
      const m = await medir(page)
      expect(m.membros.display).toBe("none")
      expect(m.padding).toBe("0px")
    } finally {
      await fechar()
    }
  }, 60_000)
})
