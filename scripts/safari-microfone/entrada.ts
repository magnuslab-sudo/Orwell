/**
 * Safari probe for error 452 (no worklet heartbeat with a real microphone).
 * Real microphone -> CadeiaMontada (the call's chain) for 5 s: counts the
 * worklet's messages, reads the context state, and also runs the chain with no
 * microphone (an oscillator) as a control. Driven by safaridriver (`correr.mjs`).
 */
import { CadeiaMontada } from "../../packages/client-core/dist/audio/cadeia.js"
import { CONFIGURACAO_DO_PERFIL } from "../../packages/client-core/dist/audio/perfis.js"

async function medir(fonte: MediaStream, rotulo: string): Promise<Record<string, unknown>> {
  passo(`medir ${rotulo}`)
  const diag: string[] = []
  const motor: string[] = []
  const inicio = performance.now()
  const cadeia = await CadeiaMontada.montar(fonte, {
    config: CONFIGURACAO_DO_PERFIL.normal,
    aoMotor: (estado: unknown) => motor.push(String(estado)),
    aoDiagnosticar: (codigo: string, detalhe?: string) => diag.push(`${codigo} ${detalhe ?? ""}`),
  } as never)
  const montada = performance.now() - inicio
  passo(`montada ${rotulo} ${cadeia.contexto.state}`)
  const b0 = cadeia.ultimoBatimento
  const batidas: number[] = []
  let ultima = b0
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 100))
    if (i % 10 === 0) passo(`loop ${rotulo} ${i} ctx=${cadeia.contexto.state} bat=${Math.round(cadeia.ultimoBatimento)}`)
    if (cadeia.ultimoBatimento !== ultima) { ultima = cadeia.ultimoBatimento; batidas.push(i) }
  }
  const resultado = {
    rotulo,
    montadaMs: Math.round(montada),
    contexto: cadeia.contexto.state,
    taxa: cadeia.contexto.sampleRate,
    batidasEm5s: batidas.length,
    rebentou: cadeia.rebentou,
    motor,
    diag,
    faixa: fonte.getAudioTracks().map((t) => ({ readyState: t.readyState, muted: t.muted, rate: t.getSettings().sampleRate })),
    saida: cadeia.saida.getAudioTracks().map((t) => ({ readyState: t.readyState, muted: t.muted })),
  }
  cadeia.fechar()
  return resultado
}

const out: unknown[] = []
const passo = (texto: string): void => { out.push({ passo: texto, em: Math.round(performance.now()) }) }
;(globalThis as { progresso?: unknown[] }).progresso = out

async function correr(): Promise<unknown> {
  passo("inicio")
  // As in the app: no AudioContext before the call; a network wait between the click and the capture.
  if (location.hash.includes("comoaapp")) {
    await new Promise((r) => setTimeout(r, Number(new URLSearchParams(location.hash.slice(1)).get("espera") ?? 3000)))
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true }, video: false })
    out.push(await medir(mic, "microfone-como-a-app"))
    for (const t of mic.getTracks()) t.stop()
    return out
  }
  // Control: a synthetic source, no microphone.
  const ctx = new AudioContext()
  passo(`ctx ${ctx.state}`)
  await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 3000))])
  passo(`ctx resumed? ${ctx.state}`)
  const osc = ctx.createOscillator()
  const dest = ctx.createMediaStreamDestination()
  osc.connect(dest); osc.start()
  out.push(await medir(dest.stream, "oscilador"))
  osc.stop(); await ctx.close()
  try {
    passo("getUserMedia")
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true }, video: false })
    out.push(await medir(mic, "microfone"))
    for (const t of mic.getTracks()) t.stop()
  } catch (erro) {
    out.push({ rotulo: "microfone", erro: String(erro) })
  }
  return out
}

;(globalThis as { correrProva?: () => Promise<unknown> }).correrProva = correr
document.getElementById("go")!.addEventListener("click", () => {
  void correr().then(
    (r) => { document.getElementById("out")!.textContent = JSON.stringify(r, null, 1) },
    (e: unknown) => { document.getElementById("out")!.textContent = JSON.stringify({ erro: String(e), stack: (e as Error)?.stack, out }, null, 1) },
  )
})
