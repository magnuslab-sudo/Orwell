import { decodeGroupState, encodeGroupState, type ClientState, type GroupState, type RatchetTree } from "ts-mls"
import { decodeNode, encodeNode } from "ts-mls/ratchetTree.js"
import type { GroupSession } from "./group.js"
import { unblocked } from "./looseProposals.js"
import { enclaveClientConfig, loadSuite } from "./suite.js"

/**
 * The compact form of a group state, for the device's group store (A-023 step 1).
 *
 * ts-mls encodes a member's state with one full ratchet tree per retained past
 * epoch (`retainKeysForEpochs: 2` in `suite.ts`), next to the current tree. In a
 * room of 400 that is three trees of the same 400 leaves, and the past ones
 * differ from the current one in a handful of nodes (the committer's path, an
 * added or removed leaf). Measured in the audit: 2.33 MB as encoded, 0.78 MB with
 * one tree.
 *
 * The past trees cannot simply be dropped: a late message of a past epoch is
 * opened with that epoch's tree (the sender's leaf gives the signature key), and
 * after a reload it would no longer open. So they are written as the nodes that
 * differ from the current tree, and rebuilt from it on read. What comes back
 * encodes to exactly the bytes ts-mls gives for the original state (the test
 * proves it byte for byte). As a bonus, the rebuilt past trees share the current
 * tree's node objects in memory, as they did before the state was written.
 *
 * Layout (big endian):
 *   "OWGC" | u8 version (1)
 *   u32 n | n bytes: `encodeGroupState` of the state with each past tree replaced by a one-node placeholder
 *   u32 epochs | per epoch: u64 epoch | u32 length of the past tree (trailing blanks stripped)
 *                           | u32 changed nodes | per node: u32 index | u8 0 (blank) or 1 (node) | [u32 n | n bytes: `encodeNode`]
 *
 * A full ts-mls export starts with the group context's protocol version (0x0001),
 * so it can never start with "OWGC": `importarCompacto` reads both.
 *
 * Local only. What leaves the device (the account file) keeps the full ts-mls form.
 */

const MAGIA = [0x4f, 0x57, 0x47, 0x43] as const
const VERSAO = 1

/** The state's bytes in the compact form. */
export function exportarCompacto(session: GroupSession): Uint8Array {
  return compactar(session.state)
}

/** The group from either form: compact, or a full ts-mls export. Throws on bytes that do not read whole. */
export async function importarCompacto(channel: string, bytes: Uint8Array): Promise<GroupSession> {
  return importarCompactoCom(await loadSuite(), channel, bytes)
}

/**
 * `importarCompacto` with the suite already loaded, so it runs synchronously
 * (1.4.0: a phone decodes a sealed group the first time the session asks for it).
 */
export function importarCompactoCom(suite: GroupSession["suite"], channel: string, bytes: Uint8Array): GroupSession {
  // Views into `bytes`, on purpose: tight copies of every key cost more than the one
  // buffer they share (measured: 4.02 against 3.22 MB per 400-member room). The caller
  // hands a buffer of exactly this record (the store decrypts each into its own).
  const state = descompactar(bytes)
  // The config is behaviour, not state: reapplied from code, as in `importSession`.
  return { channel, state: { ...unblocked(state), clientConfig: enclaveClientConfig() }, suite }
}

/**
 * The full ts-mls form of either form, for what leaves the device (the account
 * file) and for a build that does not know the compact one.
 */
export function estadoInteiro(bytes: Uint8Array): Uint8Array {
  return eCompacto(bytes) ? encodeGroupState(descompactar(bytes)) : bytes
}

/** True when these bytes are in the compact form (and not a full ts-mls export). */
export function eCompacto(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && MAGIA.every((b, i) => bytes[i] === b)
}

function semBrancosNoFim(tree: RatchetTree): number {
  let fim = tree.length
  while (fim > 0 && tree[fim - 1] === undefined) fim--
  return fim
}

function iguais(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

interface Diferenca {
  indice: number
  no: Uint8Array | null
}

function compactar(state: ClientState): Uint8Array {
  const actual = state.ratchetTree
  const primeiro = actual.find((no) => no !== undefined)
  if (!primeiro) throw new Error("a group with an empty tree has no compact form")
  // The current tree's nodes encoded at most once each, and only when a past tree holds a different object there.
  const codificados = new Map<number, Uint8Array>()
  const codificado = (i: number): Uint8Array => {
    let bytes = codificados.get(i)
    if (!bytes) {
      bytes = encodeNode(actual[i]!)
      codificados.set(i, bytes)
    }
    return bytes
  }
  const epocas: { epoca: bigint; comprimento: number; diferencas: Diferenca[] }[] = []
  const historico = new Map(state.historicalReceiverData)
  for (const [epoca, dados] of state.historicalReceiverData) {
    const passada = dados.ratchetTree
    const comprimento = semBrancosNoFim(passada)
    const diferencas: Diferenca[] = []
    for (let i = 0; i < comprimento; i++) {
      const no = passada[i]
      const corrente = actual[i]
      if (no === corrente) continue
      if (no === undefined) {
        diferencas.push({ indice: i, no: null })
        continue
      }
      const bytes = encodeNode(no)
      if (corrente !== undefined && iguais(bytes, codificado(i))) continue
      diferencas.push({ indice: i, no: bytes })
    }
    epocas.push({ epoca, comprimento, diferencas })
    historico.set(epoca, { ...dados, ratchetTree: [primeiro] })
  }
  const base = encodeGroupState({ ...state, historicalReceiverData: historico })

  let tamanho = 5 + 4 + base.length + 4
  for (const { diferencas } of epocas) {
    tamanho += 8 + 4 + 4
    for (const { no } of diferencas) tamanho += 4 + 1 + (no ? 4 + no.length : 0)
  }
  const saida = new Uint8Array(tamanho)
  const vista = new DataView(saida.buffer)
  saida.set(MAGIA, 0)
  saida[4] = VERSAO
  let p = 5
  vista.setUint32(p, base.length)
  p += 4
  saida.set(base, p)
  p += base.length
  vista.setUint32(p, epocas.length)
  p += 4
  for (const { epoca, comprimento, diferencas } of epocas) {
    vista.setBigUint64(p, epoca)
    vista.setUint32(p + 8, comprimento)
    vista.setUint32(p + 12, diferencas.length)
    p += 16
    for (const { indice, no } of diferencas) {
      vista.setUint32(p, indice)
      p += 4
      saida[p++] = no ? 1 : 0
      if (no) {
        vista.setUint32(p, no.length)
        p += 4
        saida.set(no, p)
        p += no.length
      }
    }
  }
  return saida
}

function descompactar(bytes: Uint8Array): GroupState {
  if (!eCompacto(bytes)) {
    const inteiro = decodeGroupState(bytes, 0)
    if (!inteiro || inteiro[1] !== bytes.length) throw new Error("stored group state does not read")
    return inteiro[0]
  }
  if (bytes[4] !== VERSAO) throw new Error("stored group state is of an unknown form")
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ler32 = (p: number): number => {
    if (p + 4 > bytes.length) throw new Error("stored group state is cut short")
    return vista.getUint32(p)
  }
  let p = 5
  const n = ler32(p)
  p += 4
  if (p + n > bytes.length) throw new Error("stored group state is cut short")
  const decodificado = decodeGroupState(bytes.subarray(p, p + n), 0)
  if (!decodificado || decodificado[1] !== n) throw new Error("stored group state does not read")
  p += n
  const state = decodificado[0]
  const actual = state.ratchetTree
  const historico = new Map(state.historicalReceiverData)
  const epocas = ler32(p)
  p += 4
  for (let e = 0; e < epocas; e++) {
    if (p + 16 > bytes.length) throw new Error("stored group state is cut short")
    const epoca = vista.getBigUint64(p)
    const comprimento = vista.getUint32(p + 8)
    const quantas = vista.getUint32(p + 12)
    p += 16
    const dados = historico.get(epoca)
    if (!dados) throw new Error("stored group state names a past epoch it does not hold")
    const arvore: RatchetTree = actual.slice(0, comprimento)
    while (arvore.length < comprimento) arvore.push(undefined)
    for (let d = 0; d < quantas; d++) {
      const indice = ler32(p)
      p += 4
      if (p >= bytes.length) throw new Error("stored group state is cut short")
      const tipo = bytes[p++]
      if (indice >= comprimento) throw new Error("stored group state has a node outside its tree")
      if (tipo === 0) {
        arvore[indice] = undefined
        continue
      }
      const tamanho = ler32(p)
      p += 4
      if (p + tamanho > bytes.length) throw new Error("stored group state is cut short")
      const no = decodeNode(bytes.subarray(p, p + tamanho), 0)
      if (!no || no[1] !== tamanho) throw new Error("stored group state has a node that does not read")
      arvore[indice] = no[0]
      p += tamanho
    }
    historico.set(epoca, { ...dados, ratchetTree: estender(arvore) })
  }
  if (p !== bytes.length) throw new Error("stored group state has bytes after its end")
  if (historico.size !== epocas) throw new Error("stored group state lost a past tree")
  return { ...state, historicalReceiverData: historico }
}

/** As ts-mls's `extendRatchetTree` does on decode: blanks up to the next full tree size. */
function estender(arvore: RatchetTree): RatchetTree {
  const fim = semBrancosNoFim(arvore)
  if (fim === 0) throw new Error("stored group state has an empty past tree")
  arvore.length = fim
  let tamanho = 1
  while (tamanho < fim) tamanho = tamanho * 2 + 1
  while (arvore.length < tamanho) arvore.push(undefined)
  return arvore
}

/**
 * How many byte arrays of this state hold a buffer other than its own or the
 * input's: memory the state would keep alive beyond itself. For tests.
 */
export function bytesPresos(raiz: unknown, entrada?: Uint8Array): number {
  const vistos = new Set<object>()
  const pilha: unknown[] = [raiz]
  let presos = 0
  while (pilha.length > 0) {
    const valor = pilha.pop()
    if (valor instanceof Uint8Array) {
      if (valor.byteLength !== valor.buffer.byteLength && valor.buffer !== entrada?.buffer) presos++
      continue
    }
    if (typeof valor !== "object" || valor === null || vistos.has(valor)) continue
    vistos.add(valor)
    if (Array.isArray(valor)) pilha.push(...valor)
    else if (valor instanceof Map) pilha.push(...valor.values())
    else {
      const proto = Object.getPrototypeOf(valor)
      if (proto === Object.prototype || proto === null) pilha.push(...Object.values(valor as Record<string, unknown>))
    }
  }
  return presos
}
