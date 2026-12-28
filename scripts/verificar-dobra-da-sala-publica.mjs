/**
 * The public room's state, folded the 1.4.4 way and the 1.4.5 way, on a COPY
 * of a server's database (1.4.5, D2 of the audit).
 *
 *   node scripts/verificar-dobra-da-sala-publica.mjs <copy of enclave.sqlite> <the server's .env>
 *
 * Read only: the database opens read-only, and nothing is written anywhere.
 * The room key comes from the `.env` (`ENCLAVE_SALA_PUBLICA_CHAVE`) and is
 * never printed; neither is any name, text or address. What it prints: counts
 * of roles, assignments, rooms, categories and bans, before and after, and
 * whether every role, assignment and room the 1.4.4 fold kept is still kept,
 * with the same content. Exit 1 when the 1.4.5 fold lost or changed anything
 * the 1.4.4 fold had: the release stops there.
 *
 * 1.4.7 (U4, U10): also the server's accepted-state fold (`foldAcceptedState`),
 * which no longer re-judges stored rows against today's powers and refuses a
 * stamp more than `STAMP_AHEAD_MAX_MS` past its `em`. It must take everything
 * the 1.4.5 fold took, and leave no account with fewer powers; rows it drops
 * for a far-future stamp are counted apart (they are the freeze U4 removes).
 */
import { createDecipheriv } from "node:crypto"
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { PermissoesDaSalaPublica, dobrarEstadoGuardado, foldAcceptedState, fromBase64, stateStampWithinBound } from "@enclave/protocol"

const [base, ficheiroEnv] = process.argv.slice(2)
if (!base || !ficheiroEnv) {
  console.error("usage: node scripts/verificar-dobra-da-sala-publica.mjs <enclave.sqlite copy> <.env>")
  process.exit(2)
}
const env = Object.fromEntries(
  readFileSync(ficheiroEnv, "utf8")
    .split("\n")
    .filter((linha) => /^[A-Z_]+=/.test(linha))
    .map((linha) => [linha.slice(0, linha.indexOf("=")), linha.slice(linha.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
)
const canal = env.ENCLAVE_COMMON_ROOM
const chave = fromBase64(env.ENCLAVE_SALA_PUBLICA_CHAVE ?? "")
if (!canal || chave.length !== 32) {
  console.error("the .env has no ENCLAVE_COMMON_ROOM or no 32-byte ENCLAVE_SALA_PUBLICA_CHAVE")
  process.exit(2)
}
const db = new DatabaseSync(base, { readOnly: true })
const abrir = (seq, selado) => {
  const bytes = Buffer.from(selado)
  const decifra = createDecipheriv("aes-256-gcm", chave, bytes.subarray(0, 12))
  decifra.setAAD(Buffer.from(`${canal}|${seq}`))
  decifra.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([decifra.update(bytes.subarray(28)), decifra.final()]).toString("utf8"))
}
const fundador = db.prepare("SELECT owner FROM channel_claims WHERE channel = ?").get(canal)?.owner ?? null
// One event may hold several keys (from 1.4.20): read once, like the server does.
const linhas = db
  .prepare("SELECT seq, MIN(corpo) AS corpo FROM public_state WHERE canal = ? AND chave NOT LIKE 'perfil:%' AND chave NOT LIKE 'ban:%' GROUP BY seq ORDER BY seq")
  .all(canal)
const eventos = linhas.map((linha) => abrir(linha.seq, linha.corpo))
const bans = db.prepare("SELECT COUNT(*) AS n FROM public_bans WHERE canal = ?").get(canal).n

const antes = new PermissoesDaSalaPublica(fundador)
const aceitesAntes = new Set()
eventos.forEach((evento, i) => {
  if (antes.aplicar(evento)) aceitesAntes.add(i)
})
const depois = new PermissoesDaSalaPublica(fundador)
const recusadosDepois = new Set(dobrarEstadoGuardado(depois, eventos))
const aceitesDepois = new Set(eventos.map((_, i) => i).filter((i) => !recusadosDepois.has(eventos[i])))

const tipo = (i) => eventos[i].p?.t ?? eventos[i].k
const contar = (conjunto) => {
  const n = {}
  for (const i of conjunto) n[tipo(i)] = (n[tipo(i)] ?? 0) + 1
  return n
}
const perdidos = [...aceitesAntes].filter((i) => !aceitesDepois.has(i))
const ganhos = [...aceitesDepois].filter((i) => !aceitesAntes.has(i))

// The resulting powers of every account named in an assignment, compared.
const sujeitos = new Set(eventos.filter((e) => e.p?.t === "role.assign").map((e) => e.p.subject))
if (fundador) sujeitos.add(fundador)
let piores = 0
let iguais = 0
let melhores = 0
for (const sujeito of sujeitos) {
  const a = new Set(antes.poderes(sujeito))
  const d = new Set(depois.poderes(sujeito))
  if ([...a].some((poder) => !d.has(poder))) piores += 1
  else if (d.size > a.size) melhores += 1
  else iguais += 1
}

// 1.4.7: the accepted-state fold, against the 1.4.5 one.
const aceite = new PermissoesDaSalaPublica(fundador)
const recusadosAceite = new Set(foldAcceptedState(aceite, eventos))
const aceitesAceite = new Set(eventos.map((_, i) => i).filter((i) => !recusadosAceite.has(eventos[i])))
const foraDoLimite = eventos.map((_, i) => i).filter((i) => !stateStampWithinBound(eventos[i]))
const perdidosAceite = [...aceitesDepois].filter((i) => !aceitesAceite.has(i) && !foraDoLimite.includes(i))
const ganhosAceite = [...aceitesAceite].filter((i) => !aceitesDepois.has(i))
let pioresAceite = 0
for (const sujeito of sujeitos) {
  const d = new Set(depois.poderes(sujeito))
  const a = new Set(aceite.poderes(sujeito))
  if ([...d].some((poder) => !a.has(poder))) pioresAceite += 1
}

console.log(`founder known: ${fundador !== null}`)
console.log(`state events (no bans): ${eventos.length}; bans in public_bans: ${bans} (bans are not folded: unchanged)`)
console.log(`1.4.4 fold took: ${aceitesAntes.size} ${JSON.stringify(contar(aceitesAntes))}`)
console.log(`1.4.5 fold took: ${aceitesDepois.size} ${JSON.stringify(contar(aceitesDepois))}`)
console.log(`taken by 1.4.4 and not by 1.4.5: ${perdidos.length}; taken only by 1.4.5: ${ganhos.length} ${JSON.stringify(contar(ganhos))}`)
console.log(`accounts with roles: ${sujeitos.size}; powers identical ${iguais}, better ${melhores}, worse ${piores}`)
console.log(`1.4.7 fold took: ${aceitesAceite.size} ${JSON.stringify(contar(aceitesAceite))}`)
console.log(`stamps past the bound (U4, dropped by 1.4.7): ${foraDoLimite.length} ${JSON.stringify(contar(foraDoLimite))}`)
console.log(`taken by 1.4.5 and not by 1.4.7 (bound aside): ${perdidosAceite.length}; taken only by 1.4.7 (U10): ${ganhosAceite.length} ${JSON.stringify(contar(ganhosAceite))}`)
console.log(`accounts with fewer powers under 1.4.7 than 1.4.5: ${pioresAceite}`)
const ok = perdidos.length === 0 && piores === 0 && perdidosAceite.length === 0 && pioresAceite === 0
console.log(ok ? "FOLD OK: identical or better" : "FOLD WORSE: stop the release")
process.exit(ok ? 0 : 1)
