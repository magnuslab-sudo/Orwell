import { buildServer } from "./app.js"
import { RelogioDoArranque } from "./arranque.js"
import { loadConfig } from "./config.js"
import { DatabaseNewerThanCode } from "./db.js"

// One line per startup phase, so every deploy shows where its time went (1.3.26).
// `modulos` is everything before this line: Node itself and the imports.
const relogio = new RelogioDoArranque((linha) => void process.stderr.write(`${linha}\n`))
relogio.registar("modulos", performance.now())

const config = loadConfig()
// A database migrated by a newer server stops this one with one clear line and exit
// code 1, before anything is written (1.4.7, part of U7). See `SCHEMA_VERSION` in db.ts.
const enclave = await buildServer(config, { relogio }).catch((error: unknown) => {
  if (!(error instanceof DatabaseNewerThanCode)) throw error
  process.stderr.write(`enclave: refused to start: ${error.message}\n`)
  process.exit(1)
})

await relogio.faseAssincrona("porta", () => enclave.app.listen({ host: config.bindHost, port: config.bindPort }))
relogio.pronto()

process.stdout.write(
  [
    `enclave homeserver  ${config.serverName}`,
    `  listening         http://${config.bindHost}:${config.bindPort}`,
    `  gateway           ws://${config.bindHost}:${config.bindPort}/_enclave/gateway`,
    `  database          ${config.databasePath}`,
    `  retention         ${config.retentionDays === 0 ? "none (delivery only)" : `${config.retentionDays} days`}`,
    `  federation        ${config.allowlist.length ? `allowlist: ${config.allowlist.join(", ")}` : "open"}`,
    "",
  ].join("\n"),
)

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void enclave.close().then(() => process.exit(0))
  })
}
