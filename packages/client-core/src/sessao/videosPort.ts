/*
  Where the videos of a post live on this device: the store when it is open, the vault otherwise.
*/
import type { ArmazemDeMedia } from "../armazem/armazem.js"
import { absorverVideo, bytesDoMedia } from "../armazem/referencias.js"
import { apagarVideo, guardarVideo, videoNoCofre, type VaultContents } from "../vault.js"
import { tipoDoVideo, videoEmUso, type PortaDosVideos } from "../videos.js"

export interface VideosHost extends Pick<PortaDosVideos, "enviarParte" | "emitir" | "aoChegar"> {
  contents(): VaultContents
  update(change: (contents: VaultContents) => void): Promise<void>
  store(): ArmazemDeMedia
  /** The vault is unlocked and the store takes bytes. */
  storeReady(): Promise<boolean>
  /** Blobs no payload names yet, with when: the collection leaves them. */
  inFlight: Map<string, number>
  collect(): Promise<unknown>
}

export function videosPort(host: VideosHost): PortaDosVideos {
  return {
    conteudo: () => host.contents(),
    guardarNoCofre: async (sha, b64) => {
      let ficou = false
      await host.update((contents) => {
        ficou = guardarVideo(contents, sha, b64, Date.now())
      })
      return ficou
    },
    // `guardarVideo` now absorbs into the store (design §5): the raw bytes, without the vault ceiling.
    guardarNoArmazem: async (sha, bytes, tipo) => {
      if (!(await host.storeReady())) return false
      let ficou = false
      // In flight until the post enters the vault: otherwise a collection in that window would delete it.
      host.inFlight.set(sha, Date.now())
      await host.update((contents) => {
        ficou = absorverVideo(contents, bytes, tipo ?? tipoDoVideo(contents, sha), host.store()) === sha
      })
      // A received video: the post is already in the vault, and it does not stay in flight.
      if (videoEmUso(host.contents(), sha)) host.inFlight.delete(sha)
      return ficou
    },
    noArmazem: (sha) => host.store().tem(sha),
    lerDoArmazem: (sha) => bytesDoMedia(host.contents(), sha, host.store()),
    apagarDoCofre: async (sha) => {
      host.inFlight.delete(sha)
      const legado = videoNoCofre(host.contents(), sha) !== null
      const noArmazem = host.contents().media?.[sha] !== undefined
      if (!legado && !noArmazem) return
      await host.update((contents) => {
        apagarVideo(contents, sha)
      })
      if (noArmazem) await host.collect()
    },
    enviarParte: host.enviarParte,
    emitir: host.emitir,
    ...(host.aoChegar ? { aoChegar: host.aoChegar } : {}),
  }
}
