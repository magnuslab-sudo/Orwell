import { mostrarFaixa } from "./faixa.js"
import { pararPelaVersaoNova } from "./versao-nova.js"
import { definirPerfilDeMemoria, marcarArranque } from "@enclave/client-core"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App, arrancarLingua, keepDocumentLanguage, CONSULTA_DO_TELEMOVEL, ErrorBoundary, folhaDaAuroraPronta, noteStart, onReloadLoop, OutroSeparador, ReloadLoopCard, reloadPage, Splash, strings, TextoDeErro, tocarSomDeActualizacao, translateError } from "@enclave/ui"
import "@enclave/ui/styles.css"
import { createBrowserBridge, ouvirBloqueios, type PonteDoBrowser } from "./bridge.js"
import { armazenamentoDoSeparador, lerAmigoDeArranque, lerConviteDeArranque, lerEmparelhamentoDeArranque, lerLigacaoDeArranque } from "./convite-arranque.js"
import { capacidadesDoBrowser, criarPosse, type EstadoDaPosse } from "./posse-do-separador.js"
import { aoEsconderAPagina, aoMostrarAPagina } from "./pagina-escondida.js"
import { DB_NAME, type MotivoDaPerda } from "./vault-backend.js"
import { browserStorageBlocked, erroDaFicha, STORAGE_BLOCKED } from "./storage-check.js"
import { versaoMudou, versaoMudouAoRetomar, watchForNewVersion } from "./version-watch.js"

/*
  The invite, BEFORE everything else: before `#root`, language, the bridge and any
  `await`. An invite link carries a secret in the fragment after the `#`, and every
  moment it sits in the address bar is a moment it can end up in history and tab sync.
  Reading and clearing it is the first thing this page does. See `convite-arranque.ts`.
  */
const conviteDeArranque = lerConviteDeArranque({
  location: window.location,
  history: window.history,
  storage: armazenamentoDoSeparador(),
  base: import.meta.env.BASE_URL,
})
// And the pairing link, by the same path and for the same reason: a secret
// in the fragment, read and cleared before anything else.
const emparelhamentoDeArranque = lerEmparelhamentoDeArranque({
  location: window.location,
  history: window.history,
  storage: armazenamentoDoSeparador(),
  base: import.meta.env.BASE_URL,
})
// And the friend link, by the same three steps: read, clear, store in the tab.
const amigoDeArranque = lerAmigoDeArranque({
  location: window.location,
  history: window.history,
  storage: armazenamentoDoSeparador(),
  base: import.meta.env.BASE_URL,
})
// And the invite link of 1.4.9 and later (`/app/l/...`, 1.4.11): a secret in the
// fragment, read and cleared by the same three steps.
const ligacaoDeArranque = lerLigacaoDeArranque({
  location: window.location,
  history: window.history,
  storage: armazenamentoDoSeparador(),
  base: import.meta.env.BASE_URL,
})

/*
  The memory budget of this tab (A-082), chosen once, after the three startup
  links and before anything keeps bytes: the phone profile by the same test as
  the phone layout.
*/
definirPerfilDeMemoria(typeof window.matchMedia === "function" && window.matchMedia(CONSULTA_DO_TELEMOVEL).matches ? "telemovel" : "computador")

// The bundle has loaded and runs: the first startup mark (see `marcasDeArranque.ts`).
// After the three startup links, which are read and cleared before anything else.
marcarArranque("bundle")

const root = document.getElementById("root")
if (!root) throw new Error("missing #root")

/*
  The language, decided before there is a screen.

  Here and not inside `@enclave/ui`: running detection at module load caught
  also the jsdom in tests, where `navigator` says "en-US", and ran
  two thousand seven hundred assertions written for Portuguese text
  against English. The package defaults to Portuguese; detection is the job of whoever
  has a browser in front, which is this file.

  Before `render` because the first frame has to come out right: changing the
  language afterwards is fine and works, but a startup screen in Portuguese
  turning to English half a second later is a flicker nobody asked for.

  The `<html lang>` goes next, and it is not decoration: it is how a screen reader
  chooses its voice, and it tells the browser what language the page it offered
  to translate is in.
*/
arrancarLingua()
// en-GB or pt-PT, and again on each language switch (see `documentLanguage.ts`).
keepDocumentLanguage(document.documentElement)

/*
  The bridge is born only in the tab that owns the account.
  
  Creating it no longer opens the vault, but the `App` that receives it does: the
  gate reads the IndexedDB and connects to the server. A waiting tab cannot do either,
  so neither the bridge nor the `App` exist while it waits. See `posse-do-separador.ts`.
  */
let bridge: PonteDoBrowser | null = null
/** The tab noticed the new version: it does not take over the account, even if offered. */
let versaoVelha = false
/** It was waiting for another tab. It could be open for hours, running old code. */
let esperou = false

/*
  The Service Worker, which exists for one thing only: notifications on Android, where
  Chrome does not let a page create a system notification on its own. It does not
  intercept requests or cache code (`public/sw.js` explains why, and
  `pwa.test.ts` locks it down), so `watchForNewVersion` below keeps seeing the
  real `index.html`.

  Production only: on the dev server a registration survived the session and
  stayed attached to `127.0.0.1:5173` for the next project. `updateViaCache:
  "none"` tells the browser to always fetch the script from the network. Fails silently:
  without a Service Worker the app works fully, it just does not notify on Android.
*/
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: "none" })
    .catch(() => {})
}

// The new version banner and the old tab writing: see `faixa.ts`.

/*
  A new build does not reach an already open tab. Two different versions fail to
  negotiate with each other (calls included), and an old version WRITING breaks the
  state of others: on October 18, 2026 an old tab published commits in past epochs
  and broke the common room.

  So the old tab stops writing the moment it notices the new version: it releases
  ownership (disconnects, saves what it had, seals the vault) and goes read-only.
  Reloading is up to the user, and the banner tells them. The text comes from the
  catalog, short and direct.
*/
function bloquearPorVersao(): void {
  if (versaoVelha) return
  versaoVelha = true
  // The "Update available" sound, following the rules of the other sounds
  // (Busy, Away, the pause). Once: `versaoVelha` does not allow repeats.
  tocarSomDeActualizacao()
  /*
    With a call open, the tab stops writing when the call ends (1.4.17): see
    `versao-nova.ts`. The banner says which of the two it is, and the one of a
    tab that waits gives way to the other when the tab stops.
  */
  let faixa: HTMLElement | null = null
  pararPelaVersaoNova({
    emChamada: () => bridge?.emChamada() ?? false,
    avisar: (aEspera) => {
      faixa?.remove()
      faixa = mostrarFaixa(
        aEspera ? strings.actualizacao.webTextoEmChamada : strings.actualizacao.webTexto,
        { rotulo: strings.actualizacao.webRecarregar, aoCarregar: () => reloadPage("update-banner") },
        aEspera ? strings.actualizacao.webDetalheEmChamada : strings.actualizacao.webDetalhe,
      )
    },
    parar: () => void posse.largar(),
  })
}

// The Aurora sheet follows the theme from here on (`folha-da-aurora.ts`). On
// Aurora the head script already wrote it before the first paint, and a module
// runs only after the sheets above it loaded. No `await` in this file (the
// invite rule, `convite-arranque.test.ts`): in dev, where the head has no
// address for it, Aurora's first frame can come before its sheet.
void folhaDaAuroraPronta()

const raiz = createRoot(root)
/*
  The startup screen, now. Until the tab lock decides ("undecided"), and
  until the ownership record and version check answer, the root stayed
  empty: a background with nothing, then the gate splash appearing. Now the
  first frame is the splash from `index.html` (`abertura-no-html.ts`), this one
  takes its place at the same point in the cycle, and the gate replaces it with the same.
*/
raiz.render(<Splash />)

/*
  The loop breaker (`lib/reloadPage.ts` in the UI package). Phones were seen
  reloading by themselves, opening the account, and reloading again.
  - At start, before the lock, the vault or the server: the third page in ten
    minutes whose last page died on screen in the same phase (or showed the
    crash card) shows the loop card, and nothing connects until the person
    taps "Reload".
  - Later, the fourth automatic reload in two minutes is not done: the same card
    takes the root.
*/
const emLacoNoArranque = noteStart().loop
if (emLacoNoArranque) raiz.render(<ReloadLoopCard />)
onReloadLoop((reason) => {
  raiz.render(<ReloadLoopCard bridge={bridge ?? undefined} connection={bridge ? "online" : "offline"} reason={reason} />)
})

/** The lock name and the account channel: one vault, one owner. */
const NOME_DA_CONTA = `orwell:conta:${DB_NAME}`

const posse = criarPosse({
  nome: NOME_DA_CONTA,
  ...capacidadesDoBrowser(),
  pararDeEscrever: (modo) => bridge?.pararDeEscrever(modo) ?? Promise.resolve(),
})

// "Lock now" in another tab erases the key from this tab's cache. See `avisarBloqueio`.
ouvirBloqueios(NOME_DA_CONTA)

/*
  The vault refused a write from this tab. It stops without saving in both cases:
  someone else is already writing, and saving now would overwrite.

  - `outro-dono`: the record is from another tab. This happens to an owner that was
    frozen and had ownership taken by force. It reloads, like one who gave way.
  - `outro-escritor`: a tab running code from BEFORE this version wrote
    the vault underneath. That tab does not know the lock and will keep writing, so
    reloading does not fix it: tell the user to close it.
*/
let avisouOutroEscritor = false
/** This browser has no Web Locks and no BroadcastChannel: no tab can tell another that it opened. */
function semProteccaoEntreSeparadores(): boolean {
  return posse.estado.t === "dono" && posse.estado.via === "nenhuma"
}

function perdeuAFicha(motivo: MotivoDaPerda): void {
  const parado = bridge?.pararDeEscrever({ gravar: false }) ?? Promise.resolve()
  /*
    With protection, the reload puts this tab in the queue behind the new owner.
    Without it (R1-42) there is no queue: a reload would claim the record again,
    the other tab would lose it at its next write and reload, and so on forever.
    So this tab stops and says so, with the notice of the other-writer case.
  */
  if (motivo === "outro-dono" && !semProteccaoEntreSeparadores()) {
    void parado.then(() => reloadPage("outro-dono"))
    return
  }
  if (avisouOutroEscritor) return
  avisouOutroEscritor = true
  void parado.then(() =>
    mostrarFaixa(strings.separadores.outroEscritor, {
      rotulo: strings.actualizacao.webRecarregar,
      aoCarregar: () => reloadPage("outro-escritor-banner"),
    }),
  )
}

/**
 * The IndexedDB refused the ownership record. Without a record the app does not open:
 * opening would be writing with no defense against another tab. The screen is the same
 * one the gate shows when storage fails (`GateError`), with "Try again". Written here
 * because `GateError` does not leave the UI package.
 */
function mostrarFalhaDaFicha(erro: unknown, tentarOutraVez: () => void): void {
  // With its code, and naming the space when the device is full (A-047).
  const chave = erroDaFicha(erro)
  raiz.render(
    <div className="gate">
      <div className="gate-card">
        <p className="gate-lead">{chave ? <TextoDeErro texto={translateError(chave)} /> : strings.errors.boot}</p>
        <button type="button" className="primary" onClick={tentarOutraVez}>
          {strings.common.retry}
        </button>
      </div>
    </div>,
  )
}

function desenharAplicacao(ponte: PonteDoBrowser): void {
  raiz.render(
    <StrictMode>
      <App
        bridge={ponte}
        startupInvite={conviteDeArranque}
        startupPairing={emparelhamentoDeArranque}
        startupFriend={amigoDeArranque}
        startupLink={ligacaoDeArranque}
        lotePorQuadro
      />
    </StrictMode>,
  )
}

/**
 * The browser blocks site storage (UX-11): the app cannot keep the account, so
 * it says that, with its code, instead of failing at unlock with Error 901.
 */
function mostrarArmazenamentoBloqueado(): void {
  raiz.render(
    <div className="gate">
      <div className="gate-card">
        <p className="gate-lead">
          <TextoDeErro texto={translateError(STORAGE_BLOCKED)} />
        </p>
      </div>
    </div>,
  )
}

function abrirAplicacao(): void {
  if (versaoVelha) return
  if (browserStorageBlocked()) {
    mostrarArmazenamentoBloqueado()
    return
  }
  const nova = !bridge
  bridge ??= createBrowserBridge({ aoPerderPosse: perdeuAFicha, canalDaConta: NOME_DA_CONTA })
  const ponte = bridge
  if (!nova) {
    desenharAplicacao(ponte)
    return
  }
  /*
    The ownership record BEFORE the gate reads the vault. It is what stops writes
    from an old owner that wakes up after this, and from a tab running old code.
    Without it there is never a write: a refusal shows the failure and lets you try again.

    Also with no protection between tabs (`via` "nenhuma", R1-42): the record needs
    neither Web Locks nor BroadcastChannel. There nothing tells the older tab that
    this one opened; its next write is refused by the record, and it stops.
    */
  const tentar = (): void => {
    void ponte.assumirPosse(posse.id).then(
      () => desenharAplicacao(ponte),
      (erro: unknown) => mostrarFalhaDaFicha(erro, tentar),
    )
  }
  tentar()
}

/*
  A tab that waited may be running old code: ask before opening the vault. With
  `then` not `await`: `convite-arranque.test.ts` reads this file and forbids
  any `await`, so nothing gets ahead of reading the invite.
*/
function arrancarComoDono(): void {
  if (!esperou || bridge) {
    abrirAplicacao()
    return
  }
  void versaoMudou().then((mudou) => (mudou ? bloquearPorVersao() : abrirAplicacao()))
}

/*
  Back from the back-forward cache without a reload (21/11/2026).

  iOS fires `pagehide` with `persisted` on every screen lock and app switch, on a
  page that stays in memory. It used to release ownership for good and reload on
  return: the installed app restarted every time, and long work (the history
  between devices) started over and never finished. Now the page suspends
  (`posse.suspender`: saves, stops writing, pauses the socket) and keeps the
  account: the lock stays with it (P-00, 1.3.42), so a hidden tab does not take
  over while the phone is locked. Back in view, it checks the account is still
  its own, and resumes writing only if it still owns the vault and nobody wrote
  it meanwhile (`retomarEscrita`); the paused socket then resumes with a check
  only (A-046). In every other case it reloads, as before, which puts it back in
  the queue with fresh state:
  - another tab took the account ("Use this tab", or the browser dropped the
    lock) and this one waits (`espera`), or the bridge refuses (another tab owned
    and wrote the vault meanwhile, or a writer with old code did);
  - a new version came out while it was away: reloading brings it.
*/
let aRetomar = false
/**
 * A suspend's save is still running (1.3.26 review, finding 2). iOS can show the
 * page again before it ends; the resume then waits for the save inside `posse`
 * instead of being dropped, which left the page on screen with its vault sealed.
 */
let aSuspender = false
function retomarDaCache(): void {
  if (versaoVelha) return
  if (posse.estado.t !== "suspenso" && !aSuspender) return
  aRetomar = true
  posse.retomar()
}

function acabarDeRetomar(): void {
  aRetomar = false
  const ponte = bridge
  if (!ponte) {
    // Suspended before the app ever opened: nothing in memory to keep.
    reloadPage("retomar-sem-ponte")
    return
  }
  void versaoMudouAoRetomar()
    .then((mudou) => (mudou ? false : ponte.retomarEscrita(posse.id)))
    .then(
      (retomou) => {
        // Hidden again meanwhile (`suspenso`): nothing to do now, the next return tries again.
        if (!retomou && posse.estado.t === "dono") reloadPage("retomar-recusado")
      },
      () => reloadPage("retomar-falhou"),
    )
}

function desenhar(estado: EstadoDaPosse): void {
  // The start-up loop card stays: no vault, no connection, until the person taps.
  if (emLacoNoArranque) return
  if (aRetomar) {
    if (estado.t === "dono") acabarDeRetomar()
    // Another tab owns the vault now: this memory is stale. The reload joins the queue.
    else if (estado.t === "espera") reloadPage("espera-ao-retomar")
    return
  }
  switch (estado.t) {
    case "dono":
      arrancarComoDono()
      if (estado.via === "nenhuma") mostrarFaixa(strings.separadores.semProteccao)
      return
    case "espera":
      esperou = true
      // Outside `App`, so behind its own crash card (1.3.27): never an empty root.
      raiz.render(
        <ErrorBoundary>
        <OutroSeparador
          aPedir={estado.aPedir}
          semResposta={estado.semResposta}
          temConvite={Boolean(conviteDeArranque.invite) || Boolean(ligacaoDeArranque.link)}
          temEmparelhamento={Boolean(emparelhamentoDeArranque.link)}
          // Old, the tab does not take over: the button reloads, which brings the new code.
          onUsar={() => (versaoVelha ? reloadPage("outro-separador") : posse.pedir())}
          onForcar={() => (versaoVelha ? reloadPage("outro-separador") : posse.pedir({ forcar: true }))}
        />
        </ErrorBoundary>,
      )
      return
    case "cedido":
      /*
        Another tab took over. This one already stopped writing, and its memory is
        a copy that will age: it reloads. On return, the page joins the lock queue
        and shows the screen of the other tab. This tab's vault and key (`sessionStorage`)
        stay: if the other closes, this one takes over without asking for the password again.
        */
      reloadPage("cedido")
      return
    case "a-decidir":
    case "largado":
    case "suspenso":
      // Undecided lasts less than half a second. Hung keeps what is on screen, and so does suspended.
      return
  }
}

posse.aoMudar(desenhar)
/*
  Leaving for the navigation cache (`persisted`) the page does not die: it suspends,
  keeping the account. On return, `retomarDaCache` resumes it (see above).
*/
window.addEventListener("pagehide", (evento) => {
  // With a call open the ownership stays: see `pagina-escondida.ts`.
  const decisao = aoEsconderAPagina({ persisted: evento.persisted, emChamada: bridge?.emChamada() ?? false })
  if (decisao === "suspender") {
    aSuspender = true
    void posse.suspender().finally(() => {
      aSuspender = false
    })
  }
  else if (decisao === "fechar") posse.fechar()
})
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return
  /*
    iOS can fire `pagehide` with `persisted` (which suspends ownership) and then
    never fire the `pageshow`. The page comes back to view suspended: resume here.
  */
  if (posse.estado.t === "suspenso" || aSuspender) {
    retomarDaCache()
    return
  }
  posse.ficouVisivel()
})
/*
  A page that comes back from the navigation cache (back button) asks the ownership
  question again, without a reload: by then the vault may belong to another tab.
  Not with a call open: see `aoMostrarAPagina`. Running after `visibilitychange`
  did the same is harmless: `retomarDaCache` only acts while suspended or suspending.
*/
window.addEventListener("pageshow", (evento) => {
  if (aoMostrarAPagina({ persisted: evento.persisted, emChamada: bridge?.emChamada() ?? false }) === "retomar") retomarDaCache()
})

watchForNewVersion(bloquearPorVersao)
