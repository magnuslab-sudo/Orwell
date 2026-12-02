import { z } from "zod"
import { Autoria, ItemRelatado } from "./autoria.js"

/**
 * The wire forms of private rooms (1.4.0). Schemas only: the rules live in
 * `salasPrivadas.ts`, which imports `permissoes.ts`. Kept apart so `payload.ts`
 * can import these without an import cycle.
 *
 * **Why a new `t` is safe here, and only here.** A new payload kind makes an old
 * client count an ignored event, and a run of them marks the channel deaf (see
 * `NarrowName` in `payload.ts`). These two kinds travel ONLY inside a child
 * group, and a child group only ever holds leaves that declare
 * `EXTENSAO_SALAS_PRIVADAS`. No 1.3.x leaf is ever added to a child, so no 1.3.x
 * client ever decrypts one of these.
 */

const Timestamp = z.number().int().nonnegative()
const Canal = z.string().min(1).max(255)
const Endereco = z
  .string()
  .max(320)
  .regex(/^@[^\s:@]+:[^\s@]+$/)

/** The most roles and people one access list names. */
export const ACESSO_CARGOS_MAX = 64
export const ACESSO_MEMBROS_MAX = 256

/**
 * Who may see a private room, besides the parent's founder and `admin` (who
 * always may, decision D12 as corrected on 2026-12-01).
 *
 * Roles by identifier (the parent's roles), people by address. Like a Discord
 * channel override that grants "view channel": a role sees the room only when
 * THIS list names it. No role sees every private room by holding a power.
 */
export const AcessoDoFilho = z.object({
  roles: z.array(z.string().min(1).max(32)).max(ACESSO_CARGOS_MAX).default([]),
  members: z.array(Endereco).max(ACESSO_MEMBROS_MAX).default([]),
})
export type AcessoDoFilho = z.infer<typeof AcessoDoFilho>

/**
 * `filho.meta`: the link from a child group to its parent community, and its
 * access list. Lives in the child only. The parent group carries nothing about
 * it: no record, no pointer, no count.
 *
 * - `parent`: the parent channel address. Fixed for the life of the child: a
 *   `filho.meta` that names another parent is refused (`acessoAGuardar`).
 * - `category`: set when this child is a private CATEGORY (one group for all the
 *   rooms of the category, decision D2). Absent: the child holds one room.
 * - `removed`: the private room or category was deleted. A tombstone, because
 *   silence does not propagate.
 * - `updatedAt`: the stamp. The newest from an author with authority wins.
 */
export const FilhoMeta = z.object({
  t: z.literal("filho.meta"),
  parent: Canal,
  access: AcessoDoFilho,
  category: z.string().max(64).optional(),
  removed: z.boolean().default(false),
  updatedAt: Timestamp,
  /** The signature of the device that wrote this (phase S4). See `autoria.ts`. */
  autoria: Autoria.optional(),
})
export type FilhoMeta = z.infer<typeof FilhoMeta>

/** The most items in one `filho.copia`. The copier splits by bytes well before this. */
export const COPIA_ITENS_MAX = 128

/**
 * `filho.copia`: old messages copied from the parent into the child when a
 * restricted category is made private (decision D6).
 *
 * Each item is the ORIGINAL payload with its original authorship (`ItemRelatado`).
 * The author's device signed it over the PARENT address, so receivers verify it
 * against `parent`, never against the child. An item with no `autoria` (written by
 * a client older than phase S4) cannot be verified; it is shown as copied by the
 * converter, who vouches for it (`porQuem` in the receiver), and never as the
 * author's own words.
 *
 * `rooms`: the room ids this copy may fill. An item for another room is dropped.
 * `q`: the conversion id, so a repeat of the same copy is recognised.
 */
export const FilhoCopia = z.object({
  t: z.literal("filho.copia"),
  parent: Canal,
  q: z.string().min(8).max(64),
  rooms: z.array(z.string().max(64)).min(1).max(64),
  itens: z.array(ItemRelatado).max(COPIA_ITENS_MAX),
  sentAt: Timestamp,
  /**
   * The channel the items were signed over. Absent: the parent (D6 copies). The child
   * itself: the room's own history, sent again to a member just seated (Discord parity:
   * whoever gains access reads the whole room). No other value verifies.
   */
  origem: Canal.optional(),
})
export type FilhoCopia = z.infer<typeof FilhoCopia>
