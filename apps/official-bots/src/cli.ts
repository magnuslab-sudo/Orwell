#!/usr/bin/env node
import { abrirBot, ficheirosDoBot } from "@enclave/bot"
import { parseOfficialBotsFile, type OfficialBotsFile } from "@enclave/protocol"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { fileStore } from "./fileStore.js"
import { listenForWebhooks } from "./githubWebhook.js"
import { startHost } from "./runner.js"
import { communityFromSession } from "./session.js"

/**
 * `orwell-official-bots`: runs the official bots of one bot account.
 *
 *   orwell-official-bots check --config <file> [--config <file>...]
 *   orwell-official-bots run --dir <bot folder> --config <file> [--config <file>...] [--password-file <file>]
 *
 * The bot folder is the one `orwell-bot init` made (see apps/bot/README.md).
 * The configuration file is the one the app's Marketplace gives. The vault
 * password comes as for orwell-bot: --password-file, ORWELL_BOT_PASSWORD_FILE
 * or ORWELL_BOT_PASSWORD. GITHUB_TOKEN, optional, raises GitHub's rate limit.
 */
const HELP = `orwell-official-bots: runs the official Orwell bots (rss, github, uptime, welcome).

  orwell-official-bots check --config <file> [--config <file>...]
  orwell-official-bots run   --dir <bot folder> --config <file> [--config <file>...] [--password-file <file>]

Make the bot account first with "orwell-bot init". See docs/bots/OFFICIAL-BOTS.md.`

function readConfigs(paths: readonly string[]): OfficialBotsFile {
  if (paths.length === 0) throw new Error("give at least one --config <file>")
  const bots = paths.flatMap((filePath) => parseOfficialBotsFile(readFileSync(filePath, "utf8")).bots)
  return parseOfficialBotsFile(JSON.stringify({ version: 1, bots }))
}

function readPassword(file: string | undefined): string {
  const filePath = file ?? process.env["ORWELL_BOT_PASSWORD_FILE"]
  if (filePath) return readFileSync(filePath, "utf8").replace(/\r?\n$/, "")
  const fromEnv = process.env["ORWELL_BOT_PASSWORD"]
  if (fromEnv) return fromEnv
  throw new Error("no vault password: use --password-file, ORWELL_BOT_PASSWORD_FILE or ORWELL_BOT_PASSWORD")
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args
  const { values } = parseArgs({
    args: rest,
    options: {
      dir: { type: "string", default: "orwell-bot" },
      config: { type: "string", multiple: true, default: [] },
      "password-file": { type: "string" },
      help: { type: "boolean", default: false },
    },
    strict: true,
  })
  if (values.help || !command || command === "help") {
    console.log(HELP)
    return command ? 0 : 1
  }
  const file = readConfigs(values.config)
  if (command === "check") {
    for (const entry of file.bots) console.log(`ok: ${entry.bot} "${entry.name}" in ${entry.channel}`)
    return 0
  }
  if (command === "run") {
    const folder = resolve(values.dir)
    if (file.bots.some((entry) => entry.bot === "github" && entry.settings.mode === "webhook")) {
      const ports = file.bots.flatMap((entry) => (entry.bot === "github" && entry.settings.mode === "webhook" ? [entry.settings.webhookPort] : []))
      if (new Set(ports).size !== ports.length) throw new Error("two GitHub webhook entries use the same port; give each its own webhookPort")
    }
    const bot = await abrirBot({ pasta: folder, palavraPasse: readPassword(values["password-file"]) })
    const githubToken = process.env["GITHUB_TOKEN"]
    const host = startHost({
      file,
      outlet: bot,
      store: fileStore(join(folder, "official-bots-state.json")),
      community: communityFromSession(bot.session, bot.configuracao.address),
      webhookServer: listenForWebhooks,
      ...(githubToken ? { githubToken } : {}),
    })
    console.log(`${bot.configuracao.address} runs ${file.bots.length} official ${file.bots.length === 1 ? "bot" : "bots"} (folder ${ficheirosDoBot(folder).config}).`)
    const stop = async (): Promise<void> => {
      await host.stop()
      await bot.fechar()
      process.exit(0)
    }
    process.once("SIGINT", () => void stop())
    process.once("SIGTERM", () => void stop())
    return await new Promise<number>(() => {})
  }
  console.error(HELP)
  return 1
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`orwell-official-bots: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  },
)
