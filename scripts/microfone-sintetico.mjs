/** The synthetic microphone of the voice batteries, shared (from e2e-voz-cbr.mjs). */

/**
 * Synthetic microphone. Runs before the app, in the page world. Four sources in
 * rotation, each with its own gain; `window.__definirSom(tipo, db)` turns one on
 * and the others off. Factory default is all silent.
 */
export const MICROFONE_SINTETICO = () => {
  const TAXA = 48000
  const rmsPara = (x, db, conta = () => true) => {
    let soma = 0
    let n = 0
    for (let i = 0; i < x.length; i++) if (conta(i)) (soma += x[i] * x[i]), n++
    const escala = 10 ** (db / 20) / Math.sqrt(soma / Math.max(1, n))
    for (let i = 0; i < x.length; i++) x[i] *= escala
    return x
  }
  function voz(segundos) {
    const n = Math.round(segundos * TAXA)
    const formantes = [[700, 1220, 2600], [300, 2300, 3000], [500, 1000, 2500], [400, 1700, 2400], [600, 900, 2200]]
    const estado = [[0, 0], [0, 0], [0, 0]]
    const x = new Float32Array(n)
    let fase = 0
    for (let i = 0; i < n; i++) {
      const t = i / TAXA
      // Syllables of different duration and pitch, so variable bitrate has to follow.
      const silaba = 0.18 + 0.12 * ((Math.floor(t / 0.3) * 7) % 5) / 4
      const f0 = 110 + 40 * Math.sin(2 * Math.PI * 0.4 * t) + 10 * Math.sin(2 * Math.PI * 5 * t)
      fase += f0 / TAXA
      if (fase >= 1) fase -= 1
      const fonte = (fase < 0.4 ? Math.sin((Math.PI * fase) / 0.4) : 0) - 0.25
      // Fricatives: noise between syllables, sometimes.
      const fricativa = Math.floor(t / silaba) % 3 === 2 ? (Math.random() * 2 - 1) * 0.3 : 0
      const F = formantes[Math.floor(t / silaba) % formantes.length]
      let y = 0
      for (let j = 0; j < 3; j++) {
        const largura = 80 + 40 * j
        const r = Math.exp((-Math.PI * largura) / TAXA)
        const a1 = 2 * r * Math.cos((2 * Math.PI * F[j]) / TAXA)
        const a2 = -r * r
        const e = estado[j]
        const v = (fonte + fricativa) * (1 - r) + a1 * e[0] + a2 * e[1]
        e[1] = e[0]
        e[0] = v
        y += v / (j + 1)
      }
      const emFala = t % 2 < 1.4
      const envelope = emFala ? Math.pow(Math.sin(Math.PI * ((t % silaba) / silaba)), 0.6) : 0
      x[i] = y * envelope
    }
    return rmsPara(x, -20, (i) => (i / TAXA) % 2 < 1.4)
  }
  function tom(segundos) {
    const n = Math.round(segundos * TAXA)
    const x = new Float32Array(n)
    let fase = 0
    for (let i = 0; i < n; i++) {
      const t = i / TAXA
      const f = 300 + 1700 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.25 * t))
      fase += f / TAXA
      x[i] = Math.sin(2 * Math.PI * fase) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 3 * t))
    }
    return rmsPara(x, -20)
  }
  function ruido(segundos) {
    const n = Math.round(segundos * TAXA)
    const x = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = i / TAXA
      x[i] = (Math.random() * 2 - 1) * (t % 0.7 < 0.4 ? 1 : 0.08)
    }
    return rmsPara(x, -25)
  }

  let grafo = null
  const montar = () => {
    if (grafo) return grafo
    const ctx = new AudioContext({ sampleRate: TAXA })
    const saida = ctx.createGain()
    const ganhos = {}
    for (const [nome, gerar] of [["voz", voz], ["tom", tom], ["ruido", ruido]]) {
      const buffer = ctx.createBuffer(1, 8 * TAXA, TAXA)
      buffer.copyToChannel(gerar(8), 0)
      const fonte = ctx.createBufferSource()
      fonte.buffer = buffer
      fonte.loop = true
      const ganho = ctx.createGain()
      ganho.gain.value = 0
      fonte.connect(ganho)
      ganho.connect(saida)
      fonte.start()
      ganhos[nome] = ganho
    }
    grafo = { ctx, saida, ganhos }
    window.__definirSom(window.__som ?? "silencio", window.__somDb ?? 0)
    return grafo
  }
  /** `tipo` is voice, tone, noise or silence; `db` adjusts from the factory level of each source. */
  window.__definirSom = (tipo, db = 0) => {
    window.__som = tipo
    window.__somDb = db
    if (!grafo) return
    for (const [nome, ganho] of Object.entries(grafo.ganhos)) ganho.gain.value = nome === tipo ? 10 ** (db / 20) : 0
  }
  const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  const falso = async (pedido) => {
    if (!pedido?.audio) return original(pedido)
    const { ctx, saida } = montar()
    await ctx.resume().catch(() => {})
    const destino = ctx.createMediaStreamDestination()
    destino.channelCount = 1
    saida.connect(destino)
    const faixas = [...destino.stream.getAudioTracks()]
    if (pedido.video) faixas.push(...(await original({ video: pedido.video })).getVideoTracks())
    return new MediaStream(faixas)
  }
  Object.defineProperty(MediaDevices.prototype, "getUserMedia", { value: falso, configurable: true, writable: true })
  try {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: falso, configurable: true, writable: true })
  } catch {}
}
