/**
 * The compression worker: runs `processVideo` and `gifToVideo` off the main
 * thread, so the composer keeps scrolling and typing while a video shrinks.
 *
 * Protocol, one job per worker (`index.ts` starts one per video):
 *   in:  { type: "video", file, original, canTranscode, maxSeconds } | { type: "gif", bytes } | { type: "cancel" }
 *   out: { type: "progress", fraction } | { type: "done", result } | { type: "error", message, max? }
 */

import { gifToVideo } from "./gif.js"
import { processVideo, type VideoResult } from "./transcode.js"

export type WorkerRequest =
  | { type: "video"; file: Blob; original: boolean; canTranscode: boolean; maxSeconds: number }
  | { type: "gif"; bytes: Uint8Array }
  | { type: "cancel" }

export type WorkerResponse =
  | { type: "progress"; fraction: number }
  | { type: "done"; result: VideoResult | null }
  | { type: "error"; message: string; max?: number }

/** The worker global, typed by hand: this package compiles with the DOM library, not WebWorker. */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse): void
}

const controller = new AbortController()

scope.onmessage = (event) => {
  const request = event.data
  if (request.type === "cancel") {
    controller.abort()
    return
  }
  const onProgress = (fraction: number): void => scope.postMessage({ type: "progress", fraction })
  const job =
    request.type === "video"
      ? processVideo(request.file, { ...request, signal: controller.signal, onProgress })
      : gifToVideo(request.bytes, { signal: controller.signal, onProgress })
  job.then(
    (result) => scope.postMessage({ type: "done", result }),
    (error: unknown) => {
      const max = error instanceof Error && typeof (error.cause as { max?: unknown } | undefined)?.max === "number" ? (error.cause as { max: number }).max : undefined
      scope.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error), ...(max !== undefined ? { max } : {}) })
    },
  )
}
