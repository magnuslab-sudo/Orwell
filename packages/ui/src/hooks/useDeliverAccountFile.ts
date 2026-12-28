import { useCallback } from "react"
import type { FicheiroDeContaExportado } from "../bridge.js"
import { strings } from "../strings.js"
import { useConfirmar } from "./useConfirmar.js"

/**
 * Put the exported account file in the person's hands, and say if it is there (L-5, 1.4.20).
 *
 * The desktop writes it where the person chooses, and answers. A browser only
 * starts a download: it can be refused, or cancelled in the browser's own
 * dialog, and the page never knows. The interface used to say "saved" there,
 * and the reminder went away with no file on the device. So the person is
 * asked, and only a yes counts.
 */
export function useDeliverAccountFile(): (exported: FicheiroDeContaExportado) => Promise<boolean> {
  const ask = useConfirmar()
  return useCallback(
    async (exported) => {
      if ("gravado" in exported) return exported.gravado
      const blob = "ficheiro" in exported ? exported.ficheiro : new Blob([exported.data], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      const name = strings.ficheiroDaConta.nomeDoFicheiro
      anchor.href = url
      anchor.download = name
      anchor.click()
      URL.revokeObjectURL(url)
      return ask({ titulo: strings.entrada.haveFileTitle, corpo: strings.entrada.haveFileBody(name), verbo: strings.entrada.haveFile })
    },
    [ask],
  )
}
