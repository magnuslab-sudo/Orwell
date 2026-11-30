import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { useRef } from "react"

/**
 * UX-8: a track that cannot be cloned (already ended, or an engine without
 * `clone`) threw before the `try` that was meant to protect the audio graph,
 * in the amplifier of `VideoTile` and in the voice meter. The throw left an
 * effect and reached the error card.
 */
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
beforeAll(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve()
})
beforeEach(() => {
  vi.resetModules()
  class FakeContext {
    destination = {}
    state = "running"
    createMediaStreamSource = (): unknown => ({ connect: (n: unknown) => n, disconnect: () => {} })
    createAnalyser = (): unknown => ({ fftSize: 0, connect: () => {}, disconnect: () => {} })
    addEventListener = (): void => {}
    resume = (): Promise<void> => Promise.resolve()
  }
  vi.stubGlobal("AudioContext", FakeContext)
  vi.stubGlobal("MediaStream", class {
    constructor(public tracks: unknown[]) {}
  })
  vi.stubGlobal("requestAnimationFrame", () => 1)
  vi.stubGlobal("cancelAnimationFrame", () => {})
})

/** Two audio tracks: the first clones, the second throws. */
function streamWithBadTrack(): { stream: MediaStream; stopped: () => number } {
  let stopped = 0
  const good = { clone: () => ({ stop: () => { stopped++ } }) }
  const bad = {
    clone: () => {
      throw new DOMException("The track has ended", "InvalidStateError")
    },
  }
  const stream = {
    getAudioTracks: () => [good, bad],
    getVideoTracks: () => [],
    getTracks: () => [good, bad],
  } as unknown as MediaStream
  return { stream, stopped: () => stopped }
}

describe("a track that cannot be cloned (UX-8)", () => {
  it("does not throw in the amplifier of a call tile, and stops the clone it made", async () => {
    const { VideoTile } = await import("./VideoTile.js")
    const { stream, stopped } = streamWithBadTrack()
    expect(() =>
      render(<VideoTile stream={stream} muted={false} label="Ana" connected volume={2} mostrarVoz={false} />),
    ).not.toThrow()
    expect(stopped()).toBe(1)
  })

  it("does not throw in the voice meter", async () => {
    const { useNivelDeVoz } = await import("../../hooks/useNivelDeVoz.js")
    const { stream, stopped } = streamWithBadTrack()
    function Card(): React.JSX.Element {
      const box = useRef<HTMLDivElement>(null)
      useNivelDeVoz(box, stream)
      return <div ref={box} />
    }
    expect(() => render(<Card />)).not.toThrow()
    expect(stopped()).toBe(1)
  })
})
