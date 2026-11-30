import type { ConnectionState } from "../bridge.js"

/**
 * The last connection state the session reported. The outer crash card has no
 * React state to read, so the report it sends reads this value.
 */
let ultima: ConnectionState | undefined

export function registarLigacao(state: ConnectionState | undefined): void {
  ultima = state
}

export function ultimaLigacao(): ConnectionState | undefined {
  return ultima
}
