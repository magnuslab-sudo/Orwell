import { useSyncExternalStore } from "react"

function subscrever(ouvinte: () => void): () => void {
  if (typeof document === "undefined") return () => {}
  document.addEventListener("visibilitychange", ouvinte)
  return () => document.removeEventListener("visibilitychange", ouvinte)
}

const visivel = (): boolean => typeof document === "undefined" || document.visibilityState !== "hidden"

/** Whether the page is on screen. A hidden tab or a minimized window is not. */
export function usePaginaVisivel(): boolean {
  return useSyncExternalStore(subscrever, visivel, () => true)
}
