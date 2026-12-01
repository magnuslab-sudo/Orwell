// "Did you know?" on the web startup (1.3.40), measured in a real Chromium.
//
// Serves a built `dist` with `vite preview` on 127.0.0.1, opens it in fresh
// profiles (no account: the app stops on the gate and never contacts a
// homeserver), on a desktop window and a phone window, with and without reduced
// motion, and checks:
//
//   1. the FIRST paint already shows "Sabias que…" and one tip (the HTML splash,
//      tip picked by `lingua-cedo.ts`), and React keeps the same tip;
//   2. after the gate is ready below, the tip stays about 5 s longer
//      (`DICA_EXTRA_MS`), and the ring keeps turning (reduced motion included);
//   3. a tap skips that wait; a key press too;
//   4. starts in a row on one device never show the same tip twice in a row;
//   5. nothing scrolls sideways on the phone;
//   6. (1.3.42) the tips alternate while the opening shows: at least two
//      different tips during one opening, in each of three themes (escuro,
//      claro, aurora), with reduced motion too, and no sideways scroll at 390 px
//      while they change.
//
// Usage: node scripts/provar-dicas-abertura.mjs [--dist apps/web/dist] [--saida <folder for screenshots>]
import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const REPO = fileURLToPath(new URL("..", import.meta.url))
const argumento = (nome, omissao) => {
  const i = process.argv.indexOf(nome)
  return i >= 0 ? process.argv[i + 1] : omissao
}
const DIST = resolve(argumento("--dist", join(REPO, "apps/web/dist")))
const SAIDA = argumento("--saida", null)
if (SAIDA) mkdirSync(SAIDA, { recursive: true })
const PORTO = 5396
const URL_DA_APP = `http://127.0.0.1:${PORTO}/app/?lingua=pt`

const previa = spawn("npx", ["vite", "preview", "--outDir", DIST, "--port", String(PORTO), "--strictPort", "--host", "127.0.0.1"], {
  cwd: join(REPO, "apps/web"),
  stdio: ["ignore", "pipe", "pipe"],
})
await new Promise((pronto, falhou) => {
  const t = setTimeout(() => falhou(new Error("vite preview não arrancou")), 20_000)
  previa.stdout.on("data", (d) => {
    if (String(d).includes(String(PORTO))) {
      clearTimeout(t)
      pronto()
    }
  })
  previa.on("exit", (c) => falhou(new Error(`vite preview saiu com ${c}`)))
})

/** In the page, from the first script: when the veil goes up and comes down. */
function vigiar() {
  const registo = { primeiraDica: null, veuSobe: null, veuDesce: null, aneis: 0, dicas: [], largura: 0 }
  window.__dicas = registo
  const ver = () => {
    const visivel = [...document.querySelectorAll(".abertura-texto")].map((p) =>
      [...p.childNodes].map((n) => (n.nodeType === 1 ? (getComputedStyle(n).display === "none" ? "" : n.textContent) : n.textContent)).join(""),
    )
    if (registo.primeiraDica === null && visivel[0]) registo.primeiraDica = visivel[0]
    // Every tip seen during this opening, in order, and the widest the page got.
    const agora = visivel.find(Boolean)
    if (agora && registo.dicas.at(-1) !== agora) registo.dicas.push(agora)
    registo.largura = Math.max(registo.largura, document.documentElement.scrollWidth)
    const veu = document.querySelector(".abertura-veu")
    if (veu && registo.veuSobe === null) registo.veuSobe = performance.now()
    if (!veu && registo.veuSobe !== null && registo.veuDesce === null) registo.veuDesce = performance.now()
    if (veu) registo.aneis = veu.getAnimations({ subtree: true }).filter((a) => a.animationName?.startsWith("abertura-gira") && a.playState === "running").length
    requestAnimationFrame(ver)
  }
  requestAnimationFrame(ver)
}

const falhas = []
const verificar = (nome, ok, detalhe = "") => {
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`)
  if (!ok) falhas.push(nome)
}

const browser = await chromium.launch({ headless: true })
try {
  for (const [rotulo, vista, movimento, tema] of [
    ["computador", { width: 1280, height: 800 }, "no-preference", "escuro"],
    ["telefone", { width: 390, height: 844 }, "no-preference", "escuro"],
    ["telefone, movimento reduzido", { width: 390, height: 844 }, "reduce", "escuro"],
    ["telefone, tema claro", { width: 390, height: 844 }, "no-preference", "claro"],
    ["telefone, tema aurora", { width: 390, height: 844 }, "no-preference", "aurora"],
  ]) {
    const contexto = await browser.newContext({ viewport: vista, reducedMotion: movimento, hasTouch: rotulo.startsWith("telefone") })
    // The theme as the device keeps it (`enclave.prefs`), read by the head script before the first frame.
    await contexto.addInitScript((t) => {
      try {
        if (!localStorage.getItem("enclave.prefs")) localStorage.setItem("enclave.prefs", JSON.stringify({ tema: t }))
      } catch {}
    }, tema)
    await contexto.addInitScript(vigiar)
    const pagina = await contexto.newPage()

    // 1 and 2: the whole startup, no skip.
    await pagina.goto(URL_DA_APP)
    await pagina.waitForFunction(() => window.__dicas?.veuSobe !== null, null, { timeout: 30_000 })
    const comVeu = await pagina.evaluate(() => ({
      titulo: document.querySelector(".abertura-veu .abertura-dica-titulo")?.textContent,
      dica: document.querySelector(".abertura-veu .abertura-texto")?.textContent,
      dataDica: document.documentElement.dataset.dica,
      largura: document.documentElement.scrollWidth,
    }))
    if (SAIDA) await pagina.screenshot({ path: join(SAIDA, `dica-${rotulo.replace(/\W+/g, "-")}.png`) })
    await pagina.waitForFunction(() => window.__dicas?.veuDesce !== null, null, { timeout: 15_000 })
    const r = await pagina.evaluate(() => window.__dicas)
    verificar(`${rotulo}: o primeiro quadro já traz a dica`, Boolean(r.primeiraDica), r.primeiraDica ?? "")
    verificar(`${rotulo}: o React mantém a dica do HTML`, r.primeiraDica === comVeu.dica, comVeu.dica ?? "")
    verificar(`${rotulo}: título "Sabias que…"`, comVeu.titulo === "Sabias que…")
    const segurou = r.veuDesce - r.veuSobe
    verificar(`${rotulo}: a dica fica cerca de 5 s depois de pronto`, segurou >= 5000 && segurou < 7000, `${Math.round(segurou)} ms`)
    verificar(`${rotulo}: o anel gira durante a espera`, r.aneis > 0)
    verificar(`${rotulo}: nada passa da largura`, comVeu.largura <= vista.width, `${comVeu.largura}px`)
    // 6: the tips alternate during this one opening, and none pushes the page sideways.
    verificar(`${rotulo}: pelo menos duas dicas diferentes numa abertura`, new Set(r.dicas).size >= 2, r.dicas.map((d) => d.slice(0, 24)).join(" | "))
    verificar(`${rotulo}: nunca a mesma dica duas vezes seguidas durante a abertura`, r.dicas.every((d, i) => i === 0 || d !== r.dicas[i - 1]))
    verificar(`${rotulo}: nada passa da largura enquanto as dicas mudam`, r.largura <= vista.width, `${r.largura}px`)
    verificar(`${rotulo}: tema ${tema}`, (await pagina.evaluate(() => document.documentElement.dataset.theme)) === tema)

    // 4: the next starts on this device show another tip each time.
    const vistas = [comVeu.dataDica]
    for (let i = 0; i < 4; i += 1) {
      await pagina.reload()
      vistas.push(await pagina.evaluate(() => document.documentElement.dataset.dica))
    }
    verificar(`${rotulo}: nunca a mesma dica duas vezes seguidas`, vistas.every((d, i) => i === 0 || d !== vistas[i - 1]), vistas.join(","))

    // 3: a tap (or a click) skips the wait, a key too.
    for (const modo of ["toque", "tecla"]) {
      await pagina.reload()
      await pagina.waitForFunction(() => window.__dicas?.veuSobe !== null, null, { timeout: 30_000 })
      await pagina.waitForTimeout(300)
      const antes = await pagina.evaluate(() => performance.now())
      if (modo === "tecla") await pagina.keyboard.press("Space")
      else if (rotulo.startsWith("telefone")) await pagina.touchscreen.tap(vista.width / 2, vista.height / 2)
      else await pagina.mouse.click(vista.width / 2, vista.height / 2)
      await pagina.waitForFunction(() => window.__dicas?.veuDesce !== null, null, { timeout: 3_000 }).catch(() => {})
      const fim = await pagina.evaluate(() => window.__dicas.veuDesce)
      const saiu = fim === null ? null : fim - antes
      verificar(`${rotulo}: ${modo} salta a espera`, saiu !== null && saiu < 1000, saiu === null ? "não saiu" : `${Math.round(saiu)} ms`)
    }
    await contexto.close()
  }
} finally {
  await browser.close()
  previa.kill()
}
if (falhas.length) {
  console.error(`\n${falhas.length} falha(s)`)
  process.exit(1)
}
console.log("\ntudo certo")
