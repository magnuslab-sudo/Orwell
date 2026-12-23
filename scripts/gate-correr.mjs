/**
 * Runs one command of the release gate with a time limit.
 *
 * The command gets its own process group, so the limit stops all of it: a
 * test runner starts workers, and a hung worker would otherwise keep the
 * machine-wide turn (`scripts/vez.mjs`) for ever.
 */
import { spawn } from "node:child_process"
import { createWriteStream } from "node:fs"

/**
 * `comando` is `[program, ...arguments]`. Output goes to the file `log`.
 * After `limiteMs` the group gets SIGTERM, and SIGKILL `graca` ms later.
 * Resolves to `{ codigo, ms, excedeu }`; `codigo` is never 0 when the limit
 * was passed.
 */
export function correrComLimite(comando, { cwd, log, limiteMs, graca = 10_000 }) {
  const t0 = Date.now()
  return new Promise((resolve) => {
    const saida = createWriteStream(log)
    const filho = spawn(comando[0], comando.slice(1), { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true })
    filho.stdout.pipe(saida, { end: false })
    filho.stderr.pipe(saida, { end: false })
    let excedeu = false
    const matar = (sinal) => {
      try {
        process.kill(-filho.pid, sinal)
      } catch {
        // The group is already gone.
      }
    }
    let aMatar = null
    const relogio = setTimeout(() => {
      excedeu = true
      saida.write(`\n[gate] time limit of ${Math.round(limiteMs / 1000)} s passed: stopping\n`)
      matar("SIGTERM")
      aMatar = setTimeout(() => matar("SIGKILL"), graca)
    }, limiteMs)
    filho.on("error", (erro) => saida.write(`\n[gate] ${erro.message}\n`))
    filho.on("close", (codigo, sinal) => {
      clearTimeout(relogio)
      clearTimeout(aMatar)
      // Whatever the command left running in its group goes with it.
      if (excedeu) matar("SIGKILL")
      saida.end(`\n[gate] exit ${codigo ?? sinal}\n`, () => resolve({ codigo: excedeu ? (codigo || 1) : (codigo ?? 1), ms: Date.now() - t0, excedeu }))
    })
  })
}
