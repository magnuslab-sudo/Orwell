/**
 * Pure helpers for `scripts/versao.mjs` (`npm run versao -- <N.N.N>`).
 *
 * Nothing here reads or writes files: the command line does that. Each helper
 * takes the text of a file and returns the new text, so the tests can check
 * the bytes.
 */

/** "1.4.16" -> [1, 4, 16]. Anything that is not three plain numbers (no leading zeros, no suffix) -> null. */
export function lerVersao(texto) {
  const partes = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(String(texto ?? ""))
  return partes ? partes.slice(1).map(Number) : null
}

/** Negative, zero or positive, like a sort comparator. Both must be valid. */
export function compararVersoes(a, b) {
  const x = lerVersao(a)
  const y = lerVersao(b)
  if (!x || !y) throw new Error(`not a version: ${!x ? a : b}`)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/** The reason to refuse `nova` over `actual`, or null when it may go ahead. */
export function recusarVersao(nova, actual) {
  if (!lerVersao(nova)) return `"${nova ?? ""}" is not a version: write N.N.N, for example 1.4.16.`
  if (compararVersoes(nova, actual) <= 0) return `${nova} is not greater than ${actual}.`
  return null
}

/** The indentation of a JSON file, from its first indented line. Two spaces when it has none. */
export function indentacao(texto) {
  return /\n([ \t]+)\S/.exec(texto)?.[1] ?? "  "
}

/** Writes `valor` back with the same indentation and the same ending as `original`. */
function escreverComoEstava(original, valor) {
  const fim = /\r?\n$/.exec(original)?.[0] ?? ""
  return JSON.stringify(valor, null, indentacao(original)) + fim
}

/**
 * A `package.json` with the new version. `nome`, when given, replaces
 * `nomeDaVersao` (only the root has it). Key order and formatting stay.
 */
export function mudarManifesto(texto, versao, nome) {
  const manifesto = JSON.parse(texto)
  manifesto.version = versao
  if (nome !== undefined && "nomeDaVersao" in manifesto) manifesto.nomeDaVersao = nome
  return escreverComoEstava(texto, manifesto)
}

/**
 * The `package-lock.json` with the new version: the root `version`,
 * `packages[""]` and the entry of each workspace folder. Third-party entries
 * and the `node_modules/@enclave/*` links are left as they are.
 */
export function mudarLock(texto, versao, pastas) {
  const lock = JSON.parse(texto)
  lock.version = versao
  if (lock.packages?.[""]) lock.packages[""].version = versao
  for (const pasta of pastas) {
    if (lock.packages?.[pasta]) lock.packages[pasta].version = versao
  }
  return escreverComoEstava(texto, lock)
}

/**
 * `docs/novidades.json` with an empty entry for the version on top, when it
 * has none. Returns the same text when the version already has an entry.
 */
export function acrescentarNovidade(texto, { versao, nome, data }) {
  const novidades = JSON.parse(texto)
  if (novidades.some((entrada) => entrada.versao === versao)) return texto
  novidades.unshift({ versao, nome, data, itens: [] })
  return escreverComoEstava(texto, novidades)
}

/** The first line of the README: the version and the release name. */
export const tituloDoReadme = (versao, nome) => `# Orwell ${versao} "${nome}"`

/** `README.md` with that first line. A README that starts another way is left as it is. */
export function mudarReadme(texto, versao, nome) {
  return texto.replace(/^# Orwell \d+(?:\.\d+)+ "[^"\n]*"/, () => tituloDoReadme(versao, nome))
}

/** Today as "YYYY-MM-DD", in local time (the release-notes date). */
export function hoje(agora = new Date()) {
  const dois = (n) => String(n).padStart(2, "0")
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`
}
