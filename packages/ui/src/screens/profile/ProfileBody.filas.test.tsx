import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ChatMessage } from "../../types.js"
import { strings } from "../../strings.js"
import { caixaDoItem } from "../../lib/filasJustificadas.js"
import { PublicacoesDoPerfil } from "./ProfileBody.js"

afterEach(cleanup)

const img = (w: number, h: number): NonNullable<ChatMessage["payload"]["media"]>[number] => ({
  inline: "data:image/png;base64,iVBORw0KGgo=",
  mediaType: "image/png",
  w,
  h,
})
const post = (id: string, media: ChatMessage["payload"]["media"], caption = id): ChatMessage => ({
  channel: "!m:s",
  seq: 1,
  sender: "@ana:s",
  payload: { t: "post", id, caption, ...(media ? { media } : {}), postedAt: Date.now() - 3_600_000 },
})

const VIDEO = {
  name: "v.mp4",
  mediaType: "video/mp4",
  poster: "data:image/png;base64,iVBORw0KGgo=",
  duration: 72,
  partes: { n: 1, sha256: "a".repeat(64), bytes: 9 },
  w: 1080,
  h: 1920,
}

describe("Profile (approved mockup, 08/12/2026): media in justified rows, never cropped", () => {
  it("each picture keeps its own ratio in the media grid, tall and wide alike", () => {
    const posts = [post("a", [img(1080, 1920)]), post("b", [img(1920, 1080)]), post("c", [img(3000, 1000)]), post("d", [img(1000, 1000)])]
    render(<PublicacoesDoPerfil posts={posts} onOpenPost={() => {}} rotulo="Posts" />)
    const caixas = [...document.querySelectorAll<HTMLElement>(".post-grid .post-tile")]
    expect(caixas.length).toBe(4)
    const esperado = [9 / 16, 16 / 9, 3, 1].map(caixaDoItem)
    caixas.forEach((caixa, i) => expect(Number.parseFloat(caixa.style.aspectRatio)).toBeCloseTo(esperado[i] as number, 4))
  })

  it("only a video carries a badge, with its duration", () => {
    render(<PublicacoesDoPerfil posts={[post("v", [VIDEO] as ChatMessage["payload"]["media"]), post("f", [img(800, 600)])]} onOpenPost={() => {}} rotulo="Posts" />)
    const insignias = [...document.querySelectorAll(".post-tile-video")]
    expect(insignias.length).toBe(1)
    expect(insignias[0]?.textContent).toContain("1:12")
  })

  it("a tile opens its post", () => {
    const onOpenPost = vi.fn()
    const p = post("a", [img(800, 600)], "a serra")
    render(<PublicacoesDoPerfil posts={[p]} onOpenPost={onOpenPost} rotulo="Posts" />)
    fireEvent.click(document.querySelector(".post-tile") as HTMLElement)
    expect(onOpenPost).toHaveBeenCalledWith(p)
  })

  it("an About tab shows who the person is, when the host gives it", () => {
    render(
      <PublicacoesDoPerfil
        posts={[post("a", [img(800, 600)])]}
        onOpenPost={() => {}}
        rotulo="Posts"
        sobre={<p>Fotografias de luz e café.</p>}
      />,
    )
    fireEvent.click(screen.getByRole("tab", { name: strings.profile.sobre }))
    expect(within(screen.getByRole("tabpanel")).getByText("Fotografias de luz e café.")).toBeTruthy()
  })
})
