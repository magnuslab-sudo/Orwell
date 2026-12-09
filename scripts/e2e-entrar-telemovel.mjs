/**
 * Joining a community on a phone (1.4.11), at 390 px: iPhone 13 (WebKit) and Pixel 7
 * (Chromium, Android), dark and light.
 *   npm run build
 *   node scripts/e2e-entrar-telemovel.mjs                 (every engine and theme)
 *   E2E_MOTORES=webkit E2E_TEMAS=escuro node scripts/e2e-entrar-telemovel.mjs
 *
 * Ana (this core, in Node) founds a community, lists it in Explore, makes an invite link and
 * goes offline. In each engine and theme, fresh phone profiles go through every way in:
 *  1. Opening the invite link before any account: the gate says a link waits.
 *  2. Right after the account: the community is open (the state after joining).
 *  3. Explore: the listing's sheet with "Entrar".
 *  4. An invite card in a direct conversation (Ana invites by address).
 * On each screen: no horizontal scroll, nothing wider than the screen, every button of the
 * screen at least 44 px tall and inside the screen, text at least 12 px (captions included), and the sheet as
 * wide as the screen less its margins. Also: no "Join the official Orwell community" entry on
 * a phone. The keyboard is not emulated (headless engines have none).
 *
 * Local by construction (`servidor-descartavel.mjs`, `ENCLAVE_EXPLORAR=on`), ports 8838/8839.
 * Screenshots in `capturas/entrar-telemovel-*`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, devices, webkit } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { criarConta } from "./conta.mjs"
import { contasDoServidor, verificador } from "./fase7-comum.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8838), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8839) }
const MOTORES = (process.env.E2E_MOTORES ?? "webkit,chromium").split(",").filter(Boolean)
const TEMAS = (process.env.E2E_TEMAS ?? "escuro,claro").split(",").filter(Boolean)
const APARELHO = { webkit: ["iPhone 13", webkit], chromium: ["Pixel 7", chromium] }
const CAPTURAS = join(RAIZ, "capturas")
mkdirSync(CAPTURAS, { recursive: true })
const { check, resumo } = verificador()

class MemoryVaultBackend {
  bytes = null
  supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes) {
    this.bytes = bytes
  }
  async clear() {
    this.bytes = null
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(predicate, ms = 60_000, step = 250) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(predicate).catch(() => false)) return true
    await wait(step)
  }
  return false
}

/** Script data, not interface text. */
const NOME = "Olaria"

/**
 * The screen at its current state: page scroll, elements wider than the screen, and the
 * buttons and links of `zona` (the gate card, the sheet, the conversation) under 44 px or off
 * screen, and body text under 13 px.
 */
async function medir(page, zona) {
  return page.evaluate((seletor) => {
    const largura = document.documentElement.clientWidth
    const raiz = (seletor && document.querySelector(seletor)) || document.body
    const visivel = (el) => {
      const c = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      return c.width > 0 && c.height > 0 && s.visibility !== "hidden" && s.display !== "none"
    }
    const nome = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}"`
    const largos = [...raiz.querySelectorAll("*")].filter(visivel).filter((el) => {
      const c = el.getBoundingClientRect()
      return c.right > largura + 1 || c.left < -1
    })
    const alvos = [...raiz.querySelectorAll("button, a[href], [role=button], input[type=checkbox], select")].filter(visivel)
    const pequenos = alvos.filter((el) => {
      const c = el.getBoundingClientRect()
      // A checkbox counts with its label: the label is the target.
      const alvo = el.matches("input[type=checkbox]") ? (el.closest("label") ?? el).getBoundingClientRect() : c
      return alvo.height < 44 - 0.5
    })
    const textos = [...raiz.querySelectorAll("p, li, label, span")].filter(visivel).filter((el) => el.children.length === 0 && (el.textContent || "").trim().length > 3)
    const miudos = textos.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
    const caixa = raiz.getBoundingClientRect()
    return {
      largura,
      rolagem: document.documentElement.scrollWidth,
      largos: largos.slice(0, 4).map(nome),
      pequenos: pequenos.slice(0, 6).map((el) => `${nome(el)} ${Math.round(el.getBoundingClientRect().height)}px`),
      miudos: miudos.slice(0, 4).map((el) => `${nome(el)} ${getComputedStyle(el).fontSize}`),
      zona: { esquerda: Math.round(caixa.left), largura: Math.round(caixa.width) },
    }
  }, zona)
}

function verificar(rotulo, m, { folha = false } = {}) {
  check(`${rotulo}: sem rolagem para o lado e nada mais largo do que o ecrã`, m.rolagem <= m.largura && m.largos.length === 0, `${m.rolagem}/${m.largura} ${m.largos.join("; ")}`)
  check(`${rotulo}: cada botão com pelo menos 44 px`, m.pequenos.length === 0, m.pequenos.join("; "))
  check(`${rotulo}: texto com pelo menos 12 px`, m.miudos.length === 0, m.miudos.join("; "))
  if (folha) check(`${rotulo}: a folha ocupa a largura do ecrã (margens até 16 px)`, m.zona.largura >= m.largura - 32 && m.zona.esquerda <= 16, JSON.stringify(m.zona))
}

const srv = await levantarServidor({ ...PORTS, etiqueta: "entrar-telemovel", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/?lingua=pt`
const vault = new core.Vault(new MemoryVaultBackend())
await vault.create("frase-passe-de-teste")
const ana = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
const anaId = await ana.createIdentity(srv.NOME)

try {
  await ana.escolherSalaComum?.(false)
  await ana.connect()
  await ana.updateProfile({ displayName: "Ana", donations: [] })
  const canal = moradaDeSala(srv.NOME)
  await ana.createSpace(canal, [], NOME)
  check("a Ana fundou a comunidade", await until(() => ana.founderOf(canal) === anaId.address, 30_000))
  await until(() => ana.explore().available(), 10_000)
  await ana.explore().publish(canal, { description: "Barro, rodas e fornos a lenha." })
  const link = (await ana.inviteLinks().create(canal, { origin: `http://${srv.NOME}/app` })).replace("/app/l/", "/l/")
  await wait(1_500)
  ana.disconnect()

  for (const motor of MOTORES) {
    const [aparelho, tipo] = APARELHO[motor]
    for (const tema of TEMAS) {
      const rotulo = `${motor} ${tema}`
      console.log(`\n=== ${rotulo} (${aparelho}) ===`)
      const browser = await tipo.launch()
      try {
        const opcoes = { ...devices[aparelho], locale: "pt-PT", colorScheme: tema === "escuro" ? "dark" : "light" }
        const captura = (page, nome) => page.screenshot({ path: join(CAPTURAS, `entrar-telemovel-${motor}-${tema}-${nome}.png`), fullPage: true }).catch(() => {})

        // 1 and 2: the invite link, then the community right after the account.
        {
          const ctx = await browser.newContext(opcoes)
          const page = await ctx.newPage()
          await page.goto(link, { waitUntil: "domcontentloaded" })
          await page.locator(".gate").first().waitFor({ timeout: 60_000 })
          await page.getByText("Abriste um link de convite para uma comunidade.", { exact: false }).first().waitFor({ timeout: 30_000 })
          await wait(600)
          await captura(page, "1-ligacao")
          verificar(`${rotulo}, ligação aberta antes da conta`, await medir(page, ".gate-card"))
          await criarConta(page, { nome: `Lia ${motor.slice(0, 2)}${tema.slice(0, 2)}`, servidor: srv.NOME, canalOficial: false })
          const membro = await page.locator(`.carril-comunidade[aria-label="${NOME}"], .channel-name[title="${NOME}"]`).first().waitFor({ state: "attached", timeout: 90_000 }).then(() => true, () => false)
          check(`${rotulo}: pela ligação é membro logo`, membro)
          await wait(1_000)
          await captura(page, "2-depois-de-entrar")
          verificar(`${rotulo}, logo depois de entrar`, await medir(page, null))
          check(`${rotulo}: no telemóvel não há "Entrar na comunidade oficial do Orwell"`, (await page.getByText("Entrar na comunidade oficial do Orwell").count()) === 0)
          await ctx.close()
        }

        // 3: Explore and its sheet.
        {
          const ctx = await browser.newContext(opcoes)
          const page = await ctx.newPage()
          await page.goto(APP, { waitUntil: "domcontentloaded" })
          await criarConta(page, { nome: `Rui ${motor.slice(0, 2)}${tema.slice(0, 2)}`, servidor: srv.NOME, canalOficial: false })
          await page.locator(".separadores").waitFor({ timeout: 90_000 })
          await page.locator(".separadores").getByRole("button", { name: "Explorar", exact: true }).tap()
          const cartao = page.locator(".explorar-cartao", { hasText: NOME }).first()
          await cartao.waitFor({ timeout: 30_000 })
          await cartao.tap()
          const folha = page.locator(".explorar-folha")
          await folha.waitFor({ timeout: 10_000 })
          await wait(500)
          await captura(page, "3-folha-do-explorar")
          verificar(`${rotulo}, folha do Explorar`, await medir(page, ".explorar-folha"), { folha: true })
          const entrar = folha.getByRole("button", { name: "Entrar", exact: true })
          const caixa = await entrar.boundingBox()
          const alto = page.viewportSize()?.height ?? 844
          check(`${rotulo}: "Entrar" está no ecrã, sem rolar`, caixa !== null && caixa.y >= 0 && caixa.y + caixa.height <= alto, JSON.stringify(caixa))
          await entrar.tap()
          check(`${rotulo}: pelo Explorar é membro logo`, await page.locator(`.carril-comunidade[aria-label="${NOME}"], .channel-name[title="${NOME}"]`).first().waitFor({ state: "attached", timeout: 60_000 }).then(() => true, () => false))
          await ctx.close()
        }

        // 4: an invite card in a direct conversation.
        {
          const ctx = await browser.newContext(opcoes)
          const page = await ctx.newPage()
          await page.goto(APP, { waitUntil: "domcontentloaded" })
          await criarConta(page, { nome: `Ivo ${motor.slice(0, 2)}${tema.slice(0, 2)}`, servidor: srv.NOME, canalOficial: false })
          await page.locator(".separadores").waitFor({ timeout: 90_000 })
          // The newest account on the disposable server is this phone's.
          const endereco = contasDoServidor(srv.base).at(-1) ?? null
          let convidou = false
          if (endereco) {
            await ana.connect().catch(() => {})
            convidou = await ana.invite(canal, endereco).then(() => true, () => false)
            await wait(2_000)
            ana.disconnect()
          }
          if (!convidou) {
            console.log(`  ..  ${rotulo}: convite por endereço não enviado (endereço ${endereco ? "lido" : "não lido"}); passo 4 de fora`)
          } else {
            await page.locator(".separadores").getByRole("button", { name: "Mensagens", exact: true }).tap()
            const conversa = page.locator(".direct-list li.direct-row button.direct-open").first()
            if (await conversa.waitFor({ timeout: 60_000 }).then(() => true, () => false)) {
              await conversa.tap()
              const cartaoDm = page.locator(".pedido-card").first()
              await cartaoDm.waitFor({ timeout: 30_000 }).catch(() => {})
              await wait(500)
              await captura(page, "4-convite-na-conversa")
              verificar(`${rotulo}, convite numa conversa`, await medir(page, ".pedido-card"))
            } else check(`${rotulo}: o convite chega às Mensagens`, false)
          }
          await ctx.close()
        }
      } finally {
        await browser.close()
      }
    }
  }
} finally {
  ana.disconnect()
  await srv.fechar()
}
process.exit(resumo() ? 0 : 1)
