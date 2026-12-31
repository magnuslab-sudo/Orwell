#!/usr/bin/env node
/**
 * After a release: does Windows install by itself the version the site
 * announces (N-3)? And Linux, when it lists Linux files. See `conferirVersaoAnunciada` in `scripts/instaladores.mjs`.
 *
 *   node scripts/verificar-versao-anunciada.mjs --transferencias=https://<server>/transferencias
 *
 * It only reads public files. Exit code: 0 yes, 1 no (with the reason),
 * 2 for a bad option. Run it at the end of every deploy, and once a day.
 */
import { conferirVersaoAnunciada } from "./instaladores.mjs"

/** The same `REPOSITORIO_PUBLICO` as `apps/client/src/main/actualizacao-windows.ts`. */
const REPOSITORIO_PUBLICO = "magnuslab-sudo/Orwell"

const transferencias = process.argv.find((a) => a.startsWith("--transferencias="))?.slice("--transferencias=".length).replace(/\/+$/, "")
if (!transferencias?.startsWith("https://")) {
  console.error("Falta --transferencias=https://<servidor>/transferencias")
  process.exit(2)
}
const r = await conferirVersaoAnunciada({ transferencias, repositorio: REPOSITORIO_PUBLICO, buscar: fetch })
if (!r.ok) {
  console.error(r.porque)
  process.exit(1)
}
console.log(`${r.versao}: o mesmo manifesto assinado no site e na release pública${r.linux ? " (Windows e Linux)" : ""}.`)
