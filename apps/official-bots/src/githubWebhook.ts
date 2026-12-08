import type { OfficialBotEntry } from "@enclave/protocol"
import { createHmac, timingSafeEqual } from "node:crypto"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { postDelivered, type ForgeAdapter, type ForgeEvent, type WebhookServer } from "./github.js"
import type { PluginContext } from "./plugin.js"

type GithubEntry = Extract<OfficialBotEntry, { bot: "github" }>

/**
 * The GitHub webhook receiver. Node only: it is part of the hosted runtime,
 * never of the app. It listens on loopback (put a TLS proxy in front), checks
 * `X-Hub-Signature-256` with the shared secret over the raw body, and posts
 * the configured events of the configured repositories, each one once.
 */

const MAX_BODY_BYTES = 1024 * 1024

/** `X-Hub-Signature-256: sha256=<hex>` over the raw body, compared in constant time. */
export function validSignature(body: Buffer, secret: string, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false
  const given = Buffer.from(header.slice(7), "hex")
  const expected = createHmac("sha256", secret).update(body).digest()
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export const listenForWebhooks: WebhookServer = (ctx: PluginContext<GithubEntry>, adapter: ForgeAdapter) => {
  const secret = ctx.entry.settings.webhookSecret ?? ""
  const server = http.createServer((request, response) => {
    const reply = (status: number): void => {
      response.writeHead(status, { "content-type": "text/plain; charset=utf-8" })
      response.end()
    }
    if (request.method !== "POST" || (request.url ?? "").split("?")[0] !== "/github") {
      request.resume()
      return reply(404)
    }
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    })
    request.on("end", () => {
      if (size > MAX_BODY_BYTES) return reply(413)
      const body = Buffer.concat(chunks)
      const signature = request.headers["x-hub-signature-256"]
      if (!validSignature(body, secret, Array.isArray(signature) ? signature[0] : signature)) {
        ctx.log("github: webhook refused: bad signature")
        return reply(401)
      }
      let event: ForgeEvent | null
      try {
        event = adapter.readDelivery(String(request.headers["x-github-event"] ?? ""), JSON.parse(body.toString("utf8")))
      } catch {
        ctx.log("github: webhook refused: unreadable body")
        return reply(400)
      }
      if (!event) return reply(204)
      const found = event
      const wanted = ctx.entry.settings.repos.find((r) => r.repo.toLowerCase() === found.repo.toLowerCase())
      const seen = ctx.state.get<string[]>("gh:webhook") ?? []
      if (!wanted?.events.includes(found.kind) || seen.includes(found.key)) return reply(204)
      reply(202)
      void postDelivered(ctx, found).catch(() => ctx.log("github: a post failed"))
    })
  })
  const port = new Promise<number>((resolve, reject) => {
    server.once("error", reject)
    server.listen(ctx.entry.settings.webhookPort, "127.0.0.1", () => resolve((server.address() as AddressInfo).port))
  })
  return {
    port,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
