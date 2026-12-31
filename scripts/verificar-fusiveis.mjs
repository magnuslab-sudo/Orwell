#!/usr/bin/env node
/**
 * Read the Electron fuses of a packaged Orwell and fail on a wrong value (R1-30, 1.4.17).
 *
 *   node scripts/verificar-fusiveis.mjs <Orwell.app | Orwell.exe | linux-unpacked/orwell | the binary>
 *
 * The fuses are bits in the Electron binary, set when the app is packaged
 * (`electronFuses` in `apps/client/electron-builder.yml`). They cannot be read
 * from the configuration: only the binary says what was shipped. This reads the
 * binary and compares it with the list below, which is the same list as the
 * configuration (a test in `apps/client` holds the two together).
 *
 * What each one closes: a program of the same user starting Orwell as a plain
 * Node (`ELECTRON_RUN_AS_NODE`), giving it Node options or a debugger
 * (`NODE_OPTIONS`, `--inspect`), or making it load code from outside the
 * package. Each would run code as Orwell, with its microphone and camera
 * permissions and its item in the system keychain.
 *
 * Exit code 0 when every fuse is as expected, 1 otherwise, 2 on a wrong call.
 */
import { existsSync } from "node:fs"
// A CommonJS package: its names come through the default export.
import fuses from "@electron/fuses"

const { FuseV1Options, getCurrentFuseWire } = fuses
/** The byte of each state in the fuse wire: ASCII "1" is on, "0" is off (the package does not export the names). */
const LIGADO = 49
const DESLIGADO = 48

/** The fuses Orwell sets, by the name `electron-builder.yml` uses, and whether each is on. */
export const FUSIVEIS = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  onlyLoadAppFromAsar: true,
}

const OPCAO = {
  runAsNode: FuseV1Options.RunAsNode,
  enableNodeOptionsEnvironmentVariable: FuseV1Options.EnableNodeOptionsEnvironmentVariable,
  enableNodeCliInspectArguments: FuseV1Options.EnableNodeCliInspectArguments,
  onlyLoadAppFromAsar: FuseV1Options.OnlyLoadAppFromAsar,
}

/** The fuses of a binary that differ from `FUSIVEIS`: `[name, expected, found]`. */
export async function fusiveisErrados(caminho) {
  const fio = await getCurrentFuseWire(caminho)
  const errados = []
  for (const [nome, ligado] of Object.entries(FUSIVEIS)) {
    const estado = fio[OPCAO[nome]]
    const achado = estado === LIGADO ? true : estado === DESLIGADO ? false : null
    if (achado !== ligado) errados.push([nome, ligado, achado])
  }
  return errados
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file:").href) {
  const caminho = process.argv[2]
  if (!caminho || !existsSync(caminho)) {
    console.error("usage: node scripts/verificar-fusiveis.mjs <Orwell.app | Orwell.exe | linux-unpacked/orwell | the binary>")
    process.exit(2)
  }
  const errados = await fusiveisErrados(caminho)
  for (const [nome, ligado] of Object.entries(FUSIVEIS)) {
    const errado = errados.find(([n]) => n === nome)
    console.log(`${errado ? "WRONG" : "ok   "} ${nome}: expected ${ligado ? "on" : "off"}${errado ? `, found ${errado[2] === null ? "no such fuse" : errado[2] ? "on" : "off"}` : ""}`)
  }
  process.exit(errados.length === 0 ? 0 : 1)
}
