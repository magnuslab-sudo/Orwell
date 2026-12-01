#!/usr/bin/env node
/**
 * Writes a vault fixture with an OLD build's own code, for the migration proofs
 * of the group store (1.3.41).
 *
 *   node scripts/gerar-cofre-antigo.mjs <worktree of the old build> <out.json>
 *
 * The old build is a folder on disk, built (`git worktree add --detach <dir>
 * release-1.3.29`, then `npm ci && npx tsc -b packages/protocol packages/crypto
 * packages/client-core` there). Its `Vault` writes the file, its `Session`
 * makes the identity, and its crypto makes the MLS groups (a founder with
 * members, and two more epochs, so each group carries the retained past trees),
 * so the bytes are the shape that version leaves on a real device. Nothing goes
 * to a network.
 *
 * The output carries the vault file and its key (base64url): the test opens it
 * with `unlockWithKey`, so the fixture does not depend on the KDF.
 */
import { writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const [pasta, saida] = process.argv.slice(2)
if (!pasta || !saida) {
  console.error("usage: node scripts/gerar-cofre-antigo.mjs <old build worktree> <out.json>")
  process.exit(2)
}
const de = (pacote) => import(pathToFileURL(join(resolve(pasta), "packages", pacote, "dist/index.js")).href)
const core = await de("client-core")
const crypto_ = await de("crypto")
const protocolo = await de("protocol")
const versao = JSON.parse(await import("node:fs").then((fs) => fs.readFileSync(join(resolve(pasta), "package.json"), "utf8"))).version

class Memoria {
  bytes = null
  supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes) {
    this.bytes = bytes.slice()
  }
  async clear() {
    this.bytes = null
  }
}

const CASA = "localhost:8448"
const backend = new Memoria()
const vault = new core.Vault(backend)
await vault.create("frase-do-cofre-antigo")
const session = new core.Session(vault)
const identidade = await session.createIdentity(CASA)

const tamanhos = [1, 2, 5, 24]
const canais = {}
for (const [i, membros] of tamanhos.entries()) {
  const canal = `!antigo-${i}:${CASA}`
  let grupo = await crypto_.createChannel(identidade, canal)
  const pacotes = []
  for (let m = 0; m < membros; m++) {
    const [pacote] = await crypto_.generateKeyPackages(protocolo.generateIdentity(protocolo.parseServerName(CASA)), 1)
    pacotes.push(pacote.publicPackage)
  }
  grupo = (await crypto_.addMembers(grupo, pacotes)).session
  grupo = (await crypto_.rotateEpoch(grupo)).session
  grupo = (await crypto_.rotateEpoch(grupo)).session
  canais[canal] = protocolo.toBase64(crypto_.exportSession(grupo))
}
await vault.update((contents) => {
  for (const [canal, blob] of Object.entries(canais)) {
    contents.groups[canal] = blob
    contents.lastSeq[canal] = 40
    contents.history[canal] = [
      { seq: 40, sender: identidade.address, at: 1_700_000_000_000, payload: { t: "message", id: `m-${canal}`, sentAt: 1_700_000_000_000, body: "antes", attachments: [], mentions: [], links: [] } },
    ]
  }
})
await session.flush?.()

writeFileSync(
  saida,
  `${JSON.stringify(
    {
      versao,
      geradoPor: "scripts/gerar-cofre-antigo.mjs",
      chave: protocolo.toBase64(vault.exportSessionKey()),
      cofre: protocolo.toBase64(backend.bytes),
      endereco: identidade.address,
      canais: Object.keys(canais),
    },
    null,
    1,
  )}\n`,
)
console.log(`${versao}: ${Object.keys(canais).length} groups, vault ${backend.bytes.length} bytes -> ${saida}`)
process.exit(0)
