#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { abrirBot, ficheirosDoBot, iniciarBot } from "./bot.js"
import { PORTA_POR_OMISSAO, criarServidorLocal } from "./servidorLocal.js"

/**
 * `orwell-bot`: the command line.
 *
 *   orwell-bot init --invite <link> --name <name> [--dir <folder>] [--password-file <file>] [--registration-code <code>]
 *   orwell-bot run [--dir <folder>] [--port 8790] [--host 127.0.0.1] [--allow-network] [--password-file <file>]
 *
 * The vault password comes from `--password-file`, or `ORWELL_BOT_PASSWORD_FILE`,
 * or `ORWELL_BOT_PASSWORD`. Never from a flag: a flag stays in the shell history
 * and in the process list. The token comes from `<dir>/token`, or
 * `ORWELL_BOT_TOKEN`. See README.md.
 */

const AJUDA = `orwell-bot: posts into an Orwell channel what it receives on a local HTTP port.

  orwell-bot init --invite <link> --name <name> [--dir <folder>] [--password-file <file>]
                  [--registration-code <code>]
  orwell-bot run  [--dir <folder>] [--port ${PORTA_POR_OMISSAO}] [--host 127.0.0.1] [--allow-network]
                  [--password-file <file>]

The vault password: --password-file, ORWELL_BOT_PASSWORD_FILE or ORWELL_BOT_PASSWORD.
The default folder is ./orwell-bot. See README.md for the curl example.`

function palavraPasse(ficheiro: string | undefined): string {
  const caminho = ficheiro ?? process.env["ORWELL_BOT_PASSWORD_FILE"]
  if (caminho) return readFileSync(caminho, "utf8").replace(/\r?\n$/, "")
  const doAmbiente = process.env["ORWELL_BOT_PASSWORD"]
  if (doAmbiente) return doAmbiente
  throw new Error("no vault password: use --password-file, ORWELL_BOT_PASSWORD_FILE or ORWELL_BOT_PASSWORD")
}

async function principal(argumentos: string[]): Promise<number> {
  const [comando, ...resto] = argumentos
  const { values } = parseArgs({
    args: resto,
    options: {
      dir: { type: "string", default: "orwell-bot" },
      invite: { type: "string" },
      name: { type: "string" },
      "password-file": { type: "string" },
      "registration-code": { type: "string" },
      port: { type: "string" },
      host: { type: "string" },
      "allow-network": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    strict: true,
  })
  if (values.help || !comando || comando === "help") {
    console.log(AJUDA)
    return comando ? 0 : 1
  }
  const pasta = resolve(values.dir)

  if (comando === "init") {
    if (!values.invite || !values.name) throw new Error("init needs --invite <link> and --name <name>")
    const feito = await iniciarBot({
      pasta,
      convite: values.invite,
      nome: values.name,
      palavraPasse: palavraPasse(values["password-file"]),
      ...(values["registration-code"] ? { codigoDeRegisto: values["registration-code"] } : {}),
    })
    console.log(`The bot account is ${feito.address} on ${feito.server}.`)
    console.log(feito.dentro ? "A member let it into the channel." : 'No member let it in yet. Run "orwell-bot run": a member of the channel who is online lets it in.')
    console.log(`The token of the local endpoint is in ${ficheirosDoBot(pasta).token}. Keep it secret.`)
    return 0
  }

  if (comando === "run") {
    const bot = await abrirBot({ pasta, palavraPasse: palavraPasse(values["password-file"]) })
    const token = process.env["ORWELL_BOT_TOKEN"] ?? readFileSync(ficheirosDoBot(pasta).token, "utf8").trim()
    const servidor = criarServidorLocal({
      publicador: bot,
      token,
      ...(values.host ? { host: values.host } : {}),
      porta: values.port ? Number(values.port) : PORTA_POR_OMISSAO,
      permitirRede: values["allow-network"],
    })
    const { host, porta } = await servidor.ouvir()
    console.log(`${bot.configuracao.address} listens on http://${host}:${porta}. POST /post with the token.`)
    const parar = async (): Promise<void> => {
      await servidor.fechar()
      await bot.fechar()
      process.exit(0)
    }
    process.once("SIGINT", () => void parar())
    process.once("SIGTERM", () => void parar())
    return await new Promise<number>(() => {})
  }

  console.error(AJUDA)
  return 1
}

principal(process.argv.slice(2)).then(
  (codigo) => process.exit(codigo),
  (erro: unknown) => {
    console.error(`orwell-bot: ${erro instanceof Error ? erro.message : String(erro)}`)
    process.exit(1)
  },
)
