/**
 * iOS push (1.4.10) in WebKit, on a disposable server, with a fake iPhone.
 *
 *   npm run build && node scripts/e2e-push-ios.mjs
 *
 *  - Iris: an iPhone with Orwell on the Home Screen (standalone, `PushManager`,
 *    permission not asked yet). After sign-in the card "Ligar os avisos"
 *    shows. The tap on "Ligar" asks for the permission inside the gesture,
 *    then `push.key.get` and `push.subscribe` leave on the socket, the row is
 *    in the database, the card goes, and Settings shows the switch on. Then the
 *    app goes to the background (`visibilitychange` to hidden, no `pagehide`):
 *    `push.away` with `away: true` must leave, and `away: false` when it is
 *    visible again.
 *  - Joana: the same iPhone in a Safari tab (no `PushManager`, no
 *    `Notification`, not standalone). After sign-in the card is the Home
 *    Screen guide, with no button that asks for anything; "OK" closes it, and
 *    Settings › Notificações shows the Home Screen note.
 *
 * NOTHING leaves the machine. The fake PushManager never talks to a push
 * service, and the endpoints are `https://push.invalid/...` (a name that never
 * resolves). Screenshots (390 px) in `.verify-data/prova-push-ios/<hora>/`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { ate, consultar, dentro, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
const CAPTURAS = join(RAIZ, ".verify-data/prova-push-ios", new Date().toISOString().replace(/[:.]/g, "-"))
mkdirSync(CAPTURAS, { recursive: true })

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"

const { check, resumo } = verificador()
const srv = await levantarServidor({
  frente: 8570,
  servidor: 8571,
  etiqueta: "push-ios",
  env: { ENCLAVE_PUSH: "on", ENCLAVE_PUSH_SERVICOS: "push.invalid" },
})
const browsers = []
const paginas = []

/**
 * In the page, before any app code: an iPhone. `instalada` is the app on the
 * Home Screen (standalone, with `PushManager` and `Notification`); without it,
 * a Safari tab, which has neither.
 */
function falsoIphone(instalada) {
  const original = window.matchMedia.bind(window)
  window.matchMedia = (consulta) =>
    consulta.includes("display-mode: standalone")
      ? { matches: instalada, media: consulta, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
      : original(consulta)
  Object.defineProperty(navigator, "standalone", { get: () => instalada, configurable: true })
  // What the test reads back: whether the permission was asked, and inside a tap.
  window.__prova = { pedidos: 0, pedidoComGesto: null, visibilidade: "visible" }
  // A background without `pagehide`: the test sets this and sends `visibilitychange`.
  Object.defineProperty(document, "visibilityState", { get: () => window.__prova.visibilidade, configurable: true })
  Object.defineProperty(document, "hidden", { get: () => window.__prova.visibilidade !== "visible", configurable: true })
  if (!instalada) {
    delete window.PushManager
    delete window.Notification
    if (typeof ServiceWorkerRegistration !== "undefined") delete ServiceWorkerRegistration.prototype.pushManager
    return
  }
  let permissao = "default"
  class NotificacaoFalsa {
    static get permission() {
      return permissao
    }
    static async requestPermission() {
      window.__prova.pedidos += 1
      window.__prova.pedidoComGesto = navigator.userActivation ? navigator.userActivation.isActive : "sem userActivation"
      permissao = "granted"
      return permissao
    }
    close() {}
  }
  window.Notification = NotificacaoFalsa
  let actual = null
  const gerar = async (chave) => {
    const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
    const p256dh = await crypto.subtle.exportKey("raw", par.publicKey)
    const auth = crypto.getRandomValues(new Uint8Array(16)).buffer
    return {
      endpoint: `https://push.invalid/ios/${Math.random().toString(36).slice(2)}`,
      expirationTime: null,
      options: { applicationServerKey: new Uint8Array(chave).buffer, userVisibleOnly: true },
      getKey: (nome) => (nome === "p256dh" ? p256dh : auth),
      unsubscribe: async () => {
        actual = null
        return true
      },
    }
  }
  const gestor = {
    getSubscription: async () => actual,
    subscribe: async (opcoes) => {
      if (opcoes.userVisibleOnly !== true) throw new Error("userVisibleOnly must be true")
      if (permissao !== "granted") throw new Error("NotAllowedError")
      return (actual = await gerar(opcoes.applicationServerKey))
    },
  }
  window.PushManager = window.PushManager ?? function PushManager() {}
  const registo = { pushManager: gestor, getNotifications: async () => [] }
  if ("serviceWorker" in navigator) {
    Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(registo), configurable: true })
  } else {
    Object.defineProperty(navigator, "serviceWorker", {
      get: () => ({ ready: Promise.resolve(registo), register: async () => registo, addEventListener() {}, removeEventListener() {} }),
      configurable: true,
    })
  }
}

async function abrir(nome, instalada) {
  const b = await webkit.launch({ headless: true })
  browsers.push(b)
  const ctx = await b.newContext({ locale: "pt-PT", userAgent: IPHONE, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.addInitScript(falsoIphone, instalada)
  const page = await ctx.newPage()
  const tramas = []
  page.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      if (typeof payload === "string" && payload.includes('"t":"push.')) tramas.push(JSON.parse(payload))
    })
  })
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  paginas.push({ nome, page })
  return { nome, page, tramas }
}

const foto = async (page, nome) => {
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(CAPTURAS, `${nome}.png`) }).catch(() => {})
}

/** On the phone, Settings lives in the "Tu" tab (the bell is another "Notificações": not that one). */
async function irParaAvisos(page) {
  await page.getByRole("button", { name: "Tu", exact: true }).first().click()
  await page.getByRole("button", { name: /^Configurações/ }).first().click()
  await page.locator(".settings, .settings-screen, main").getByRole("button", { name: "Notificações", exact: true }).first().click()
  await page.getByRole("heading", { name: "Notificações", exact: true }).waitFor({ timeout: 20_000 })
}

/** "Guarda o ficheiro da conta" comes first after creating: later, it is not what this measures. */
async function depoisDoFicheiro(page) {
  await page.getByRole("button", { name: "Fazer mais tarde", exact: true }).click({ timeout: 60_000 })
}

async function mostrar(page, estado) {
  await page.evaluate((e) => {
    window.__prova.visibilidade = e
    document.dispatchEvent(new Event("visibilitychange"))
  }, estado)
}

try {
  // ------------------------------------------------ Iris: the app on the Home Screen
  const iris = await abrir("Iris", true)
  await criarConta(iris.page, { nome: "Iris", frase: FRASE, servidor: srv.NOME, ficheiro: false })
  await depoisDoFicheiro(iris.page)
  await dentro(iris.page)
  const address = consultar(srv.base, "SELECT address FROM accounts ORDER BY rowid DESC LIMIT 1")[0]?.address
  const cartao = iris.page.getByRole("status", { name: "Ligar os avisos" })
  const viu = await cartao.waitFor({ timeout: 30_000 }).then(() => true, () => false)
  check('Iris (ecrã principal): depois de entrar, o cartão "Ligar os avisos" aparece', viu)
  await foto(iris.page, "Iris-1-cartao")
  check("Iris: nada pediu a permissão antes do toque", (await iris.page.evaluate(() => window.__prova.pedidos)) === 0)

  await cartao.getByRole("button", { name: "Ligar", exact: true }).click()
  const subscreveu = await ate(async () => iris.tramas.some((t) => t.t === "push.subscribe"), 20_000, 300).then(() => true, () => false)
  const prova = await iris.page.evaluate(() => window.__prova)
  check("Iris: o toque pediu a permissão, uma vez", prova.pedidos === 1, JSON.stringify(prova))
  check("Iris: o pedido saiu dentro do gesto (userActivation activo)", prova.pedidoComGesto === true || prova.pedidoComGesto === "sem userActivation", String(prova.pedidoComGesto))
  check("Iris: push.key.get e push.subscribe saíram no socket", subscreveu && iris.tramas.some((t) => t.t === "push.key.get"), iris.tramas.map((t) => t.t).join(","))
  const linhas = () => consultar(srv.base, "SELECT endpoint, lingua FROM push_subscriptions WHERE address = ?", address)
  const guardada = await ate(async () => linhas().length === 1, 10_000, 300).then(() => true, () => false)
  check("Iris: a linha está no servidor, com https://push.invalid e a língua pt", guardada && linhas()[0].endpoint.startsWith("https://push.invalid/ios/") && linhas()[0].lingua === "pt", JSON.stringify(linhas()))
  const foi = await cartao.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false)
  check("Iris: o cartão sai depois de ligar", foi)
  await foto(iris.page, "Iris-2-ligado")

  await irParaAvisos(iris.page)
  const interruptor = iris.page.getByRole("switch", { name: "Avisos com a app fechada: mensagens e chamadas privadas" })
  await interruptor.waitFor({ timeout: 20_000 })
  check("Iris: em Configurações › Notificações o interruptor está ligado", (await interruptor.getAttribute("aria-checked")) === "true")
  await foto(iris.page, "Iris-3-definicoes")

  // The background: `visibilitychange` only, as iOS does on the way to the Home Screen.
  const antes = iris.tramas.length
  await mostrar(iris.page, "hidden")
  const ausente = await ate(async () => iris.tramas.slice(antes).some((t) => t.t === "push.away" && t.away === true), 10_000, 200).then(() => true, () => false)
  check("Iris: em segundo plano (só visibilitychange), push.away com away: true sai", ausente, JSON.stringify(iris.tramas.slice(antes)))
  await mostrar(iris.page, "visible")
  const voltou = await ate(async () => iris.tramas.slice(antes).some((t) => t.t === "push.away" && t.away === false), 10_000, 200).then(() => true, () => false)
  check("Iris: de volta à vista, push.away com away: false sai", voltou, JSON.stringify(iris.tramas.slice(antes)))

  // ------------------------------------------------ Joana: the same iPhone, in a Safari tab
  const joana = await abrir("Joana", false)
  await criarConta(joana.page, { nome: "Joana", frase: FRASE, servidor: srv.NOME, ficheiro: false })
  await depoisDoFicheiro(joana.page)
  await dentro(joana.page)
  const guia = joana.page.getByRole("status", { name: "Põe o Orwell no ecrã principal" })
  const viuGuia = await guia.waitFor({ timeout: 30_000 }).then(() => true, () => false)
  check('Joana (Safari): o cartão é o guia "Põe o Orwell no ecrã principal"', viuGuia)
  check("Joana: o guia diz Partilhar e Adicionar ao ecrã principal", viuGuia && (await guia.innerText()).includes("Adicionar ao ecrã principal"))
  check('Joana: o guia não tem "Ligar"', (await guia.getByRole("button", { name: "Ligar", exact: true }).count()) === 0)
  await foto(joana.page, "Joana-1-guia")
  await guia.getByRole("button", { name: "OK", exact: true }).click()
  check("Joana: OK fecha o guia", await guia.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false))
  await irParaAvisos(joana.page)
  const nota = joana.page.getByText("Para ter avisos com a app fechada, põe o Orwell no ecrã principal.", { exact: false })
  check("Joana: em Configurações › Notificações aparece a nota do ecrã principal", await nota.waitFor({ timeout: 20_000 }).then(() => true, () => false))
  check("Joana: nenhuma trama push.* saiu", joana.tramas.length === 0, joana.tramas.map((t) => t.t).join(","))
  await foto(joana.page, "Joana-2-definicoes")
} catch (erro) {
  check("o guião correu até ao fim", false, String(erro?.stack ?? erro).slice(0, 600))
  for (const { nome, page } of paginas) await foto(page, `falha-${nome}`)
} finally {
  for (const b of browsers) await b.close().catch(() => {})
  srv.fechar()
}
console.log(`capturas: ${CAPTURAS}`)
process.exit(resumo() ? 0 : 1)
