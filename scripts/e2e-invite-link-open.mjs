/**
 * Join ONLY by opening the invite link (1.4.11, 08/12), on a throwaway server.
 *   npm run build
 *   node scripts/e2e-invite-link-open.mjs            (web, then the desktop app)
 *   E2E_SO=web node scripts/e2e-invite-link-open.mjs     (or E2E_SO=desktop)
 *
 * Ana (this core, in Node) founds communities and makes their invite links, then goes
 * offline: nobody is online when the link is opened.
 *
 *  (a) Web, a FRESH browser profile: open `/l/<channel>#<id>.<secret>` (the root form,
 *      which the front redirects to `/app/l/...` like Caddy). The secret leaves the
 *      address bar before the gate. The HTTPS browser matrix checks the app
 *      choice, remembered launch and browser fallback. On the local HTTP
 *      homeserver, the person joins as soon as the account is created.
 *  (b) Desktop (the built `apps/client/out`, real main process, preload and renderer,
 *      through `secretaria.mjs`): the main process receives the link the way the
 *      system hands it, `open-url` (macOS) and `second-instance` with argv (Windows,
 *      Linux). Since 1.4.17 the app asks "Entrar nesta comunidade?" first: nothing joins
 *      before the answer, "Cancelar" joins nothing, "Entrar" joins. The scheme is NOT
 *      registered: the app is not packaged.
 *
 * Both: the secret never appears in a console line or a main-process log line.
 * One browser at a time. Local by construction (`servidor-descartavel.mjs`).
 */
import { chromium, webkit } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { criarConta, passarOFicheiroDaConta } from "./conta.mjs"
import { verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const SO = process.env.E2E_SO ?? "ambos"
const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8788), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8789) }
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

/** The community names are this script's data (given to `createSpace`), not interface text. */
const NOMES = { cafe: "Café", adega: "Adega", lagar: "Lagar", recusada: "Recusada" }
const naApp = (page, nome) => page.getByText(nome, { exact: true }).first().waitFor({ timeout: 90_000 }).then(() => true, () => false)

/** The secret part of a link: what must never be logged or left in the address bar. */
const segredoDe = (link) => new URL(link).hash.split(".")[1] ?? "?"

const srv = await levantarServidor({ ...PORTS, etiqueta: "invite-link-open" })
const sessoes = []
let ana = null

async function conta(nome) {
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(srv.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  sessoes.push(session)
  await session.updateProfile({ displayName: nome, donations: [] })
  return { session, address: identity.address }
}

/** Ana founds a community and makes its link, then goes offline. */
async function comunidadeComLigacao(nome) {
  await ana.session.connect().catch(() => {})
  await until(() => ana.session.connected !== false, 10_000)
  const canal = moradaDeSala(srv.NOME)
  await ana.session.createSpace(canal, [], nome)
  await until(() => ana.session.founderOf(canal) === ana.address, 30_000)
  const link = await ana.session.inviteLinks().create(canal, { origin: `http://${srv.NOME}/app` })
  // The first card is published right after the link: give it a moment before leaving.
  await wait(1_500)
  ana.session.disconnect()
  return { canal, link }
}

/** Ana comes back and counts the members. */
async function membrosVistosPelaAna(canal, quantos) {
  await ana.session.connect().catch(() => {})
  const ok = await until(() => ana.session.membersOf(canal).length >= quantos, 60_000)
  ana.session.disconnect()
  return ok
}

/** Ana comes back, waits a little, and counts exactly: nobody joined. */
async function aAnaContinuaSozinha(canal) {
  await ana.session.connect().catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 4_000))
  const quantos = ana.session.membersOf(canal).length
  ana.session.disconnect()
  return quantos === 1
}

/**
 * Present the disposable front under a test HTTPS origin without a certificate.
 * Every request is fulfilled by the local front or blocked. The browser handles
 * the real DOM click, which the test intercepts before it reaches the system.
 */
async function provarEscolhaDaApp(link) {
  const origin = "https://orwell-invite.test"
  const convite = new URL(link)
  const segredo = segredoDe(link)
  const httpsLink = origin + convite.pathname + convite.hash
  const esquema = httpsLink.replace("https:", "orwell:")
  for (const motor of [chromium, webkit]) {
    const browser = await motor.launch()
    try {
      for (const width of [1280, 390]) {
        const cenario = `${motor.name()} ${width}px`
        const contexto = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" })
        try {
          await contexto.route("**/*", async (route) => {
            const pedido = new URL(route.request().url())
            if (pedido.origin !== origin) return route.abort()
            const resposta = await route.fetch({
              url: `http://${srv.NOME}${pedido.pathname}${pedido.search}`,
              maxRedirects: 0,
            })
            await route.fulfill({ response: resposta })
          })
          await contexto.addInitScript(() => {
            localStorage.setItem("enclave.lingua", "pt")
            window.tentativasDaApp = []
            document.addEventListener("click", (evento) => {
              const ligacao = evento.target instanceof Element && evento.target.closest('a[href^="orwell:"]')
              if (!ligacao) return
              window.tentativasDaApp.push(ligacao.href)
              evento.preventDefault()
            }, { capture: true })
          })
          const page = await contexto.newPage()
          let segredoEmPedido = false
          page.on("request", (pedido) => { segredoEmPedido ||= pedido.url().includes(segredo) })
          const abrirNaApp = page.getByRole("link", { name: "Abrir na app do Orwell" })
          const continuar = page.getByRole("button", { name: "Continuar no browser" })
          const abrirSempre = page.getByRole("checkbox", { name: "Abrir sempre as ligações de convite na app" })
          const abrir = () => page.goto(httpsLink, { waitUntil: "domcontentloaded" })
          const tentativas = () => page.evaluate(() => window.tentativasDaApp)

          await abrir()
          check(`${cenario}: a primeira visita oferece as duas escolhas`,
            await abrirNaApp.getAttribute("href") === esquema && await continuar.isVisible())
          check(`${cenario}: oferece a transferência`,
            await page.getByRole("link", { name: "Obter a app do Orwell" }).getAttribute("href") === "/pt/transferencias/")
          check(`${cenario}: sem escolha guardada não abre a app`, (await tentativas()).length === 0)
          await abrirSempre.check()
          await abrirNaApp.click()

          await abrir()
          await page.getByText("A abrir a app do Orwell...", { exact: true }).waitFor()
          check(`${cenario}: a escolha guardada abre a app uma vez`,
            JSON.stringify(await tentativas()) === JSON.stringify([esquema]))
          check(`${cenario}: pode continuar no browser durante a abertura`, await continuar.isVisible())
          await page.locator(".gate-convite").filter({ hasText: "Abriste um link de convite" }).waitFor()
          check(`${cenario}: volta ao portão de entrada do browser`, !(await continuar.isVisible()))
          check(`${cenario}: nenhum pedido contém o segredo`, !segredoEmPedido)
        } finally {
          await contexto.close()
        }
      }
    } finally {
      await browser.close()
    }
  }
}

try {
  ana = await conta("Ana")

  // ------------------------------------------------------------------ (a) web
  if (SO !== "desktop") {
    console.log("\n=== (a) web, perfil novo ===")
    const { canal, link } = await comunidadeComLigacao(NOMES.cafe)
    check("a ligação tem a forma /app/l/<comunidade>#<id>.<segredo>", /\/app\/l\/[^/#]+#[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(link))
    await provarEscolhaDaApp(link)
    const segredo = segredoDe(link)
    const raiz = link.replace("/app/l/", "/l/")
    const browser = await chromium.launch()
    try {
      const contexto = await browser.newContext()
      // The language only: the scripts read Portuguese (`criarConta`). Nothing else is stored before.
      await contexto.addInitScript(() => {
        try {
          if (!localStorage.getItem("enclave.lingua")) localStorage.setItem("enclave.lingua", "pt")
        } catch {}
      })
      const page = await contexto.newPage()
      const consola = []
      page.on("console", (m) => consola.push(m.text()))
      page.on("pageerror", (e) => consola.push(e.message))
      await page.goto(raiz, { waitUntil: "domcontentloaded" })
      await page.locator(".gate").first().waitFor({ timeout: 60_000 })
      const barra = await page.evaluate(() => ({ caminho: location.pathname, fragmento: location.hash, endereco: location.href }))
      check("o /l/ da raiz chega à app em /app/", barra.caminho === "/app/", barra.caminho)
      check("o segredo saiu da barra de endereço antes do portão", barra.fragmento === "" && !barra.endereco.includes(segredo))
      /*
        `.gate` is already on screen during the opening (the splash with its tips sits in
        the same wrapper), so the line is not there yet when `.gate` first appears: wait
        for it, with the real gate, instead of reading it at that instant (1.4.15).
      */
      const linha = page.getByText("Abriste um link de convite para uma comunidade.", { exact: false }).first()
      const linhaVista = await linha.waitFor({ state: "visible", timeout: 30_000 }).then(() => true, () => false)
      // 1.4.16 F10a: with a link waiting, the gate opens on "Criar conta" (the link already joins with no question, so no box).
      check("o portão diz que há um link à espera", linhaVista && (await page.getByRole("form", { name: "Criar conta" }).isVisible()) && (await linha.getAttribute("role")) === "status")
      check("(1.4.16) e o primeiro ecrã é o de criar conta, com \"Já tenho conta\"", (await page.getByRole("button", { name: "Já tenho conta" }).count()) === 1 && (await page.locator('input[name="entrar-no-convite"]').count()) === 0)
      check("o HTTP não oferece o esquema orwell://", await page.locator('a[href^="orwell:"]').count() === 0)

      const antes = Date.now()
      await criarConta(page, { nome: "Dora", servidor: srv.NOME, canalOficial: false })
      const entrou = await naApp(page, NOMES.cafe)
      check(`a Dora é membro logo, sem ninguém online (${Date.now() - antes} ms desde o registo)`, entrou)
      check("a Ana, ao voltar, vê a Dora", await membrosVistosPelaAna(canal, 2))
      check("não há botão nem campo para colar um link", (await page.locator("button.join-link").count()) === 0 && (await page.getByRole("button", { name: /Entrar com um link/i }).count()) === 0)
      const depois = await page.evaluate(() => location.href)
      check("o endereço no fim não tem o segredo", !depois.includes(segredo) && !depois.includes("#"), depois)
      const armazenado = await page.evaluate(() => sessionStorage.getItem("enclave.ligacao-pendente"))
      check("o separador esqueceu a ligação depois de entrar", armazenado === null)
      check("o segredo não aparece na consola", !consola.some((linha) => linha.includes(segredo)))
      await contexto.close()
    } finally {
      await browser.close()
    }
  }

  // -------------------------------------------------------------- (b) desktop
  if (SO !== "web") {
    console.log("\n=== (b) aplicação instalada: open-url e second-instance ===")
    const { abrirSecretaria } = await import("./secretaria.mjs")
    const app = await abrirSecretaria({ rotulo: "secretaria" })
    try {
      const { page } = app
      // The account file is saved by a system dialog here, not a download: "later".
      await criarConta(page, { nome: "Edu", servidor: srv.NOME, canalOficial: false, ficheiro: false })
      await passarOFicheiroDaConta(page, { guardar: false })
      await page.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })
      check("a app instalada não tem botão para colar um link", (await page.locator("button.join-link").count()) === 0)

      /** The question of a link from the system (1.4.17). */
      const pergunta = page.getByRole("alertdialog").filter({ hasText: "Abriste uma ligação de convite para uma comunidade" })

      // A link the person refuses: nothing joins, and Ana still sees one member.
      const recusada = await comunidadeComLigacao(NOMES.recusada)
      await app.app.evaluate(({ app: electronApp }, url) => {
        electronApp.emit("open-url", { preventDefault() {} }, url)
      }, recusada.link.replace(/^https?:/, "orwell:"))
      check("(1.4.17) uma ligação do sistema pergunta antes de entrar", await pergunta.waitFor({ timeout: 30_000 }).then(() => true, () => false))
      await pergunta.getByRole("button", { name: "Cancelar", exact: true }).click()
      await pergunta.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {})
      check("(1.4.17) Cancelar: a Ana, ao voltar, continua sozinha na comunidade", await aAnaContinuaSozinha(recusada.canal))

      const porOpenUrl = await comunidadeComLigacao(NOMES.adega)
      const orwellA = porOpenUrl.link.replace(/^https?:/, "orwell:")
      await app.app.evaluate(({ app: electronApp }, url) => {
        electronApp.emit("open-url", { preventDefault() {} }, url)
      }, orwellA)
      await pergunta.waitFor({ timeout: 30_000 })
      check("(1.4.17) antes do sim, a Ana continua sozinha na comunidade", await aAnaContinuaSozinha(porOpenUrl.canal))
      await pergunta.getByRole("button", { name: "Entrar", exact: true }).click()
      check("open-url (macOS): a app entra na comunidade", await naApp(page, NOMES.adega))
      check("open-url: a Ana, ao voltar, vê o Edu", await membrosVistosPelaAna(porOpenUrl.canal, 2))

      const porSegunda = await comunidadeComLigacao(NOMES.lagar)
      const orwellB = porSegunda.link.replace(/^https?:/, "orwell:")
      await app.app.evaluate(({ app: electronApp }, url) => {
        electronApp.emit("second-instance", { preventDefault() {} }, ["/caminho/da/Orwell", "--allow-file-access-from-files", url], "/")
      }, orwellB)
      await pergunta.waitFor({ timeout: 30_000 })
      await pergunta.getByRole("button", { name: "Entrar", exact: true }).click()
      check("second-instance (Windows, Linux): a app entra na comunidade", await naApp(page, NOMES.lagar))
      check("second-instance: a Ana, ao voltar, vê o Edu", await membrosVistosPelaAna(porSegunda.canal, 2))

      const segredos = [segredoDe(porOpenUrl.link), segredoDe(porSegunda.link)]
      check("nenhum segredo nos registos do processo principal nem da janela", !app.registo.some((linha) => segredos.some((s) => linha.includes(s))))
    } finally {
      await app.fechar()
    }
  }
} finally {
  for (const s of sessoes.splice(0)) s.disconnect()
  await srv.fechar()
}

process.exit(resumo() ? 0 : 1)
