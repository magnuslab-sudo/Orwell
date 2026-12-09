import { sha256 } from "@noble/hashes/sha2.js"
import { describe, expect, it } from "vitest"
import { Autoria, TIPOS_COM_AUTORIA } from "./autoria.js"
import { Payload } from "./payload.js"

/**
 * The rule for the signed form (S4 review, finding 9; written in the plan, §4.1).
 *
 * The authorship signature covers the payload NORMALIZED by the schema: with
 * default values filled in and without fields the schema does not know. A new
 * field (or a new default value) in one of the fourteen types that carry
 * authorship changes the normalized form in one version and not the other: what
 * one version signs, the other verifies over different bytes, and the relayed
 * copy is rejected as `autoria`.
 *
 * So the form of each of these schemas is pinned here, to the format version
 * (`Autoria.v`). Changing a schema without bumping the version makes this test
 * fail. Bumping the version means deciding how the two coexist (the old one
 * verifies with the old form), and only then updating the fingerprints.
 */

/** The version of the authorship format that the fingerprints below belong to. */
const VERSAO_DAS_IMPRESSOES = 1

/*
  `message`, `post` and `space.meta` changed 26/10/2026 without bumping the version:
  `Attachment` gained `poster` and `partes` (the video from posts). They are
  optional and have no default value, and in attachments the signed form only
  stores the name and type. Coexistence with 0.8.0 is proven in `video.test.ts`
  (the same normalized bytes without the fields; the same signed form with them).
*/
/*
  `message` changed again 28/10/2026 without bumping the version (phase 3 of 0.9,
  moderation): it gained `apelido`, and the `ticket` mark gained `removed`. Both
  are optional and have no default value: a message without them (every message
  that exists today) has the same signed form in 0.9.3 and here. A message WITH
  them, relayed (not live) to a 0.9.3, does not verify there, because 0.9.3
  strips the field before verifying; live, MLS authenticates the sender and
  authorship is not read. Proven in `payload.moderar.test.ts`.
*/
/*
  `message` changed 28/10/2026 for the third time without bumping the version
  (phase 8.2 of 0.9, "Merge accounts"): it gained `sucessora`, and the invite
  (`invite`) gained `sucessao`. Both are optional and have no default value,
  like those from phase 3: a message without them signs the same in 0.9.4 and
  here. One WITH them, relayed to a 0.9.4, does not verify there; live, authorship
  is not read. Proven in `payload.sucessora.test.ts`.
*/
/*
  `channel.meta` changed 2/11/2026 without bumping the version (AFK room, after 1.0.6):
  it gained `afk`, optional and with no default value. A room without it (every
  room that exists today) signs the same in 1.0.6 and here. An AFK room relayed
  (not live) to a 1.0.6 does not verify there; live, authorship is not read.
  Proven in `payload.afk.test.ts`.
*/
/*
  `profile` entered 2/11/2026 (decision D1 from the encrypted state plan, phase 1
  of 1.1): it is the 14th form. It entered with `Autoria.v` at 1 because the signed
  form is per type and no profile carried authorship before: there is no prior
  version to coexist with. The avatar (`avatar`) enters the form only by name
  and type, with the digest in `m`, like attachments (`eRetratoDoPerfil` in
  `autoria.ts`). A 1.0.x client drops the field and reads the profile as always.
*/
/*
  `channel.meta`, `channel.category` and `role.define` changed 3/11/2026 without
  bumping the version (the permissions model, §4.2 from the parity plan): they
  gained `perms` (the first two) and `rank` (the third), optional and with no
  default value. A room, a category or a role without them signs the same in 1.1.0
  and here. One WITH them, relayed (not live) to a 1.1.0, does not verify there,
  because it strips the field before verifying; live, MLS authenticates the sender
  and authorship is not read. Whoever invites a 1.1.0 does not skip the cascade
  (`EXTENSAO_PERMISSOES`), so it receives live what the snapshot cannot prove to it.
  Proven in `payload.permissoes.test.ts`.
*/
/*
  `channel.meta` changed 12/11/2026 without bumping the version (permanent pins,
  1.3.9): the room gained `pinnedProof` and each pin gained `attachments`, both
  optional and with no default value. A room without them (every room that
  exists today, and every text-only pin) signs the same in 1.3.7 and here. One
  WITH them, relayed (not live) to a 1.3.7, does not verify there; live, MLS
  authenticates the sender and authorship is not read. Proven in
  `payload.fixadas.test.ts`.
*/
/*
  `message`, `post` and `edit` changed without bumping the version (poll deadline and early
  close, after 1.3.9): `Poll` gained `closesAt` and `edit` gained `closePoll`, both optional and
  with no default value. A message, post or edit without them (every one that exists today)
  signs the same in 1.3.9 and here. One WITH them, relayed (not live) to a 1.3.9, does not
  verify there; live, MLS authenticates the sender and authorship is not read. Proven in
  `payload.votacao.autoria.test.ts`.
*/
/*
  `post`, `edit`, `post.comment` and `post.reaction` changed 30/11/2026 without bumping the
  version (the feed reader, 1.3.39): `post` and `edit` gained `rich`, `post.comment` gained
  `parent` and a reserved `rich`, and `post.reaction` gained the reserved `pin` and `mod` of
  community feed rooms. All optional, with no default value. A payload without them (every
  one that exists today) signs the same in 1.3.38 and here. One WITH them, relayed (not live)
  to a 1.3.38, does not verify there, and a copy relayed BY a 1.3.38 verifies nowhere (its
  vault kept the stripped payload); live, MLS authenticates the sender and authorship is not
  read. Option (c) of §2.5 of the feed plan. Proven against the 1.3.38 schema in
  `payload.feed.autoria.test.ts`.
*/
/*
  `role.assign` changed 1/12/2026 without bumping the version (A-015 step 2, 1.4.0):
  it gained `ban { banned, at }`. Optional, no default value: an assignment without
  it (every one an older client writes, and every one that only moves roles) has
  the same signed form here and before. An assignment WITH it is written by a 1.4.0
  banner with the subject's roles unchanged and `assignedAt: 0`; relayed (not live)
  to an older client it does not verify there and is dropped, which loses nothing
  that client could use: it does not know the ban, and the roles in it are not newer.
  Live, MLS authenticates the sender. Proven in `session.banir.rede.test.ts` and the
  mixed-version round `--sala-publica`.
*/
/*
  `filho.meta` entered 1/12/2026 (private rooms, 1.4.0): the 15th form. It entered with
  `Autoria.v` at 1 for the reason `profile` did: the form is per type and nothing of this
  type was ever signed before. It travels only inside child groups, whose leaves all
  declare `EXTENSAO_SALAS_PRIVADAS`, so no older client ever verifies one.
*/
/*
  `profile` changed 8/12/2026 without bumping the version (the profile mockup, 1.4.11): it
  gained `place` and `about`, both optional, with no default value and `catch(undefined)`.
  A profile without them (every one that exists today) signs the same in 1.4.8 and here.
  One WITH them, relayed (not live) to a 1.4.8, does not verify there and is dropped as one
  relay item; live, MLS authenticates the sender and authorship is not read. The limit
  `post.rich` took in 1.3.39. Proven against the 1.4.8 schema in `payload.perfil.sobre.test.ts`.
*/
/*
  `role.define` changed 8/12/2026 without bumping the version (how a role looks, 1.4.11): it
  gained `iconImage`, optional, with no default value and `catch(undefined)`, written only on a
  role's STYLE record (`@e:` id, `removed: true`, see `client-core/src/sessao/estiloDoCargo.ts`).
  A role record, and a style record without an image (colour, emoji, hoist and mentionable ride
  in `name`), sign the same in 1.4.8 and here. A style record WITH an image, relayed (not live)
  to a 1.4.9 or older core, does not verify there and is dropped as one relay item; that core
  skips a removed role anyway. Live, MLS authenticates the sender. Proven against the 1.4.8
  schema in `client-core/src/sessao/estiloDoCargo.test.ts` and the mixed-version round `--cargos`.
*/
/*
  `role.assign` and `channel.meta` changed 12/2026 without bumping the version
  (timeouts and slow mode, 1.4.11): `role.assign` gained `mute { until, at }` and
  `channel.meta` gained `slow` (seconds). Both optional, no default value: a record
  without them (every one an older client writes, and every one that is not about
  a timeout or slow mode) has the same signed form here and in 1.4.9. A timeout
  rides like the ban (roles unchanged, `assignedAt: 0`): relayed to an older client
  it does not verify and is dropped, which loses nothing that client could use. A
  room record WITH `slow`, relayed (in a Welcome portrait) to an older client, does
  not verify there and that room waits for its next republish, the limit `afk` and
  `pinned` already accepted. Live, MLS authenticates the sender. Proven in
  `moderacao.test.ts` and the mixed-version round `--moderacao`.
*/
const IMPRESSOES: Record<string, string> = {
  message: "c7fa31b65b1aeb29",
  edit: "1940427184df0101",
  redact: "6d8d79dd33db05b9",
  reaction: "8e9e01afa380db2a",
  "space.meta": "8496af12b04aa1af",
  "channel.meta": "14c5e5b89063f657",
  "channel.category": "723d670c93969e71",
  "role.define": "e9fbbd06ab0c6327",
  "role.assign": "63ab19a91374c112",
  post: "f5069e900a75d3eb",
  "post.comment": "cc3bb9c4293c6d4e",
  "post.reaction": "c93ac8dd89e70899",
  "room.created": "0072be3f8a6078ca",
  profile: "c5be776e3f107d0e",
  "filho.meta": "1937617a8a605355",
}

interface DefDoZod {
  type: string
  shape?: Record<string, unknown>
  element?: unknown
  options?: unknown[]
  valueType?: unknown
  innerType?: unknown
  in?: unknown
  defaultValue?: unknown
}

const defDe = (schema: unknown): DefDoZod | undefined => (schema as { _zod?: { def?: DefDoZod } })?._zod?.def

/** The paths of a schema: each field, each list, each alternative, and the default values. */
function caminhos(schema: unknown, prefixo: string, saida: string[], vistos: Set<unknown>): void {
  const def = defDe(schema)
  if (!def || vistos.has(schema)) return
  vistos.add(schema)
  switch (def.type) {
    case "object":
      for (const [chave, filho] of Object.entries(def.shape ?? {})) {
        saida.push(`${prefixo}.${chave}`)
        caminhos(filho, `${prefixo}.${chave}`, saida, vistos)
      }
      break
    case "array":
      caminhos(def.element, `${prefixo}[]`, saida, vistos)
      break
    case "union":
      ;(def.options ?? []).forEach((opcao, i) => caminhos(opcao, `${prefixo}|${i}`, saida, vistos))
      break
    case "record":
      caminhos(def.valueType, `${prefixo}{}`, saida, vistos)
      break
    default:
      if (def.type === "default") saida.push(`${prefixo}=${JSON.stringify(def.defaultValue)}`)
      if (def.innerType) caminhos(def.innerType, prefixo, saida, vistos)
      if (def.in) caminhos(def.in, prefixo, saida, vistos)
  }
  vistos.delete(schema)
}

function impressao(schema: unknown, tipo: string): string {
  const saida: string[] = []
  caminhos(schema, tipo, saida, new Set())
  const bytes = sha256(new TextEncoder().encode(saida.sort().join("\n")))
  return [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

function esquemaDe(tipo: string): unknown {
  const opcoes = (Payload as unknown as { options: { shape: { t: { value: string } } }[] }).options
  return opcoes.find((opcao) => opcao.shape.t.value === tipo)
}

describe("a forma assinada está presa à versão da autoria", () => {
  it("as impressões são da versão em vigor", () => {
    expect((Autoria.shape.v as unknown as { value: number }).value).toBe(VERSAO_DAS_IMPRESSOES)
  })

  it("nenhum dos quinze esquemas mudou sem subir Autoria.v", () => {
    expect(Object.keys(IMPRESSOES).sort()).toEqual([...TIPOS_COM_AUTORIA].sort())
    const agora = Object.fromEntries(TIPOS_COM_AUTORIA.map((tipo) => [tipo, impressao(esquemaDe(tipo), tipo)]))
    expect(agora, "um esquema com autoria mudou: sobe Autoria.v (e decide a convivência) antes de actualizar IMPRESSOES").toEqual(IMPRESSOES)
  })

  it("a impressão apanha um campo novo, mesmo dentro de um objecto aninhado", () => {
    const base = esquemaDe("message") as { extend: (campos: Record<string, unknown>) => unknown }
    const opcional = (esquemaDe("message") as { shape: { body: unknown } }).shape.body
    expect(impressao(base.extend({ novo: opcional }), "message")).not.toBe(impressao(base, "message"))
  })
})
