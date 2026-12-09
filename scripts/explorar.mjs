#!/usr/bin/env node
/**
 * The operator's script for Explore (1.4.9). A person runs it; nothing on the server hides by itself.
 *
 * Usage:
 *   node scripts/explorar.mjs listar
 *   node scripts/explorar.mjs ler <channel>
 *   node scripts/explorar.mjs esconder <channel> --motivo "..."    (the listing keeps its slot)
 *   node scripts/explorar.mjs repor <channel>
 *   node scripts/explorar.mjs bloquear <channel> --motivo "..."    (no new listing of that channel)
 *   node scripts/explorar.mjs desbloquear <channel>
 *
 * **Where.** LOCAL by default: `ORWELL_BASE` (the `enclave.sqlite`) is required and must exist.
 * Production only with `ORWELL_ALVO=producao`, over ssh, as `denuncias.mjs` does (`ORWELL_SSH`
 * and `ORWELL_SSH_KEY` change the host and the key).
 *
 * **The format is the server's** (`apps/server/src/explorar.ts`, table `explorar_anuncios`), read
 * back by `apps/server/src/guiao-explorar.test.ts` with the server's own class.
 */
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { parseArgs } from "node:util"

const PRODUCAO = process.env.ORWELL_ALVO === "producao"
const ANFITRIAO = process.env.ORWELL_SSH ?? "root@72.60.44.47"
const CHAVE = process.env.ORWELL_SSH_KEY ?? `${process.env.HOME}/.ssh/orwell_vps`
const VOLUME = "/var/lib/docker/volumes/enclave_server-data/_data"

const USO = `Uso:
  node scripts/explorar.mjs listar
  node scripts/explorar.mjs ler <canal>
  node scripts/explorar.mjs esconder <canal> --motivo "..."
  node scripts/explorar.mjs repor <canal>
  node scripts/explorar.mjs bloquear <canal> --motivo "..."
  node scripts/explorar.mjs desbloquear <canal>`

class Recusa extends Error {}

const plicas = (texto) => `'${String(texto).replaceAll("'", "'\\''")}'`

function literal(valor) {
  if (valor === null) return "NULL"
  if (typeof valor === "number" && Number.isSafeInteger(valor)) return String(valor)
  if (typeof valor === "string") return `'${valor.replaceAll("'", "''")}'`
  throw new Error(`valor SQL inesperado: ${valor}`)
}

async function baseLocal(caminho) {
  process.removeAllListeners("warning")
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(caminho, { timeout: 5000 })
  return {
    consultar: (sql, p = []) => db.prepare(sql).all(...p),
    executar: (sql, p = []) => void db.prepare(sql).run(...p),
  }
}

function baseRemota(caminho) {
  const familia = ANFITRIAO.slice(ANFITRIAO.indexOf("@") + 1).includes(":") ? ["-6"] : []
  const devolverAoDono = [
    `dono=$(stat -c %u:%g ${plicas(caminho)})`,
    `for f in ${plicas(`${caminho}-wal`)} ${plicas(`${caminho}-shm`)} ${plicas(`${caminho}-journal`)}; do [ -e "$f" ] && chown "$dono" "$f"; done`,
    "true",
  ].join("; ")
  const correr = (sql, comJson) =>
    execFileSync(
      "ssh",
      [...familia, "-i", CHAVE, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", ANFITRIAO,
        ["set -e", `trap ${plicas(devolverAoDono)} EXIT`, `base64 -d | sqlite3 -bail ${comJson ? "-json " : ""}-cmd '.timeout 5000' ${plicas(caminho)}`].join("\n")],
      { encoding: "utf8", input: Buffer.from(sql, "utf8").toString("base64") },
    )
  const preencher = (sql, p) => {
    let i = 0
    return sql.replaceAll("?", () => literal(p[i++]))
  }
  return {
    consultar(sql, p = []) {
      const saida = correr(preencher(sql, p), true).trim()
      return saida === "" ? [] : JSON.parse(saida)
    },
    executar(sql, p = []) {
      correr(preencher(sql, p), false)
    },
  }
}

async function ligar() {
  if (PRODUCAO) return baseRemota(`${VOLUME}/enclave.sqlite`)
  const caminho = process.env.ORWELL_BASE
  if (!caminho) throw new Recusa("falta ORWELL_BASE (o enclave.sqlite local), ou ORWELL_ALVO=producao")
  if (!existsSync(caminho)) throw new Recusa(`a base local não existe: ${caminho}`)
  return baseLocal(caminho)
}

const agora = () => Date.now()

function anuncioDe(base, canal) {
  const [linha] = base.consultar("SELECT channel, signer, anuncio, estado, estado_desde, motivo, publicado_em FROM explorar_anuncios WHERE channel = ?", [canal])
  if (!linha) throw new Recusa(`não há anúncio de ${canal}`)
  return linha
}

async function principal() {
  const [sub, ...resto] = process.argv.slice(2)
  const { values, positionals } = parseArgs({ args: resto, options: { motivo: { type: "string" } }, allowPositionals: true })
  const canal = positionals[0]
  const base = await ligar()
  switch (sub) {
    case "listar": {
      for (const l of base.consultar("SELECT channel, signer, estado, publicado_em FROM explorar_anuncios ORDER BY publicado_em")) {
        console.log(`${l.estado.padEnd(10)} ${l.channel}  por ${l.signer}  desde ${new Date(l.publicado_em).toISOString().slice(0, 10)}`)
      }
      for (const b of base.consultar("SELECT channel, motivo FROM explorar_bloqueios")) console.log(`bloqueado  ${b.channel}  ${b.motivo ?? ""}`)
      return
    }
    case "ler": {
      if (!canal) throw new Recusa(USO)
      const l = anuncioDe(base, canal)
      const corpo = JSON.parse(JSON.parse(l.anuncio).corpo)
      console.log(JSON.stringify({ canal: l.channel, estado: l.estado, motivo: l.motivo, por: l.signer, nome: corpo.nome, descricao: corpo.descricao, icone: corpo.icone ?? null }, null, 2))
      return
    }
    case "esconder":
    case "bloquear": {
      if (!canal || !values.motivo) throw new Recusa(`${sub} precisa do canal e de --motivo`)
      if (sub === "esconder") {
        anuncioDe(base, canal)
        base.executar("UPDATE explorar_anuncios SET estado = 'escondido', estado_desde = ?, motivo = ? WHERE channel = ?", [agora(), values.motivo, canal])
      } else {
        base.executar("INSERT OR REPLACE INTO explorar_bloqueios (channel, at_second, motivo) VALUES (?, ?, ?)", [canal, Math.floor(agora() / 1000), values.motivo])
        base.executar("UPDATE explorar_anuncios SET estado = 'escondido', estado_desde = ?, motivo = ? WHERE channel = ?", [agora(), values.motivo, canal])
      }
      console.log(`${canal}: ${sub === "esconder" ? "escondido" : "bloqueado"}.`)
      return
    }
    case "repor": {
      if (!canal) throw new Recusa(USO)
      anuncioDe(base, canal)
      base.executar("UPDATE explorar_anuncios SET estado = 'visivel', estado_desde = ?, motivo = NULL WHERE channel = ?", [agora(), canal])
      console.log(`${canal}: visível.`)
      return
    }
    case "desbloquear": {
      if (!canal) throw new Recusa(USO)
      base.executar("DELETE FROM explorar_bloqueios WHERE channel = ?", [canal])
      console.log(`${canal}: desbloqueado.`)
      return
    }
    default:
      throw new Recusa(USO)
  }
}

principal().catch((erro) => {
  console.error(erro instanceof Recusa ? erro.message : erro)
  process.exit(1)
})
