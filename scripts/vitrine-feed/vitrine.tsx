/**
 * The feed sandbox: the real `Social` screen with a fake bridge and a seeded
 * feed, for captures and for looking at layouts. Dev only, never shipped.
 *
 * The seed has one post of each media shape (9:16, 4:5, 1:1, 3:2, 16:9, a
 * panorama and a very tall strip), a video, a short text, a long text, a
 * formatted post, a link, a poll and a thread. Pictures are drawn on a canvas
 * here, so nothing is fetched.
 *
 * Query: `?vista=foco|grelha|lista`, `?tema=escuro|claro|aurora`.
 */
import { useState } from "react"
import { createRoot } from "react-dom/client"
import "@enclave/ui/styles.css"
import { BridgeContext } from "../../packages/ui/src/App.js"
import { ToastProvider } from "../../packages/ui/src/components/Toast.js"
import { ConfirmarProvider } from "../../packages/ui/src/hooks/useConfirmar.js"
import { Social } from "../../packages/ui/src/screens/social/Social.js"
import { chaveDaVista } from "../../packages/ui/src/lib/vistaDoFeed.js"
import { arrancarLingua } from "../../packages/ui/src/strings.js"
import type { EnclaveBridge } from "../../packages/ui/src/bridge.js"
import type { ChatMessage, SocialDraft } from "../../packages/ui/src/types.js"

const parametros = new URLSearchParams(location.search)
// The language as the app picks it at start: `?lingua=`, then the saved choice, then the browser.
arrancarLingua({ endereco: location.href })
const EU = "@eu:demo.local"
document.documentElement.dataset.theme = parametros.get("tema") ?? "escuro"
const vista = parametros.get("vista")
if (vista) localStorage.setItem(chaveDaVista(EU), vista)

const PESSOAS: Record<string, string> = {
  "@carla:demo.local": "Carla Mendes",
  "@lucas:demo.local": "Lucas Meyer",
  "@sofia:demo.local": "Sofia Rossi",
  "@daniel:demo.local": "Daniel Kim",
  "@noah:demo.local": "Noah Bennett",
  [EU]: "Duarte",
}

/** A picture of a given ratio, drawn here: a sky gradient, a horizon and its ratio written on it. */
function imagem(largura: number, altura: number, tons: [string, string], rotulo: string): string {
  const tela = document.createElement("canvas")
  tela.width = largura
  tela.height = altura
  const g = tela.getContext("2d") as CanvasRenderingContext2D
  const ceu = g.createLinearGradient(0, 0, 0, altura)
  ceu.addColorStop(0, tons[0])
  ceu.addColorStop(1, tons[1])
  g.fillStyle = ceu
  g.fillRect(0, 0, largura, altura)
  g.fillStyle = "rgb(0 0 0 / 0.35)"
  g.beginPath()
  g.moveTo(0, altura * 0.72)
  for (let x = 0; x <= largura; x += largura / 8) g.lineTo(x, altura * (0.62 + 0.1 * Math.sin(x / 90)))
  g.lineTo(largura, altura)
  g.lineTo(0, altura)
  g.fill()
  g.strokeStyle = "rgb(255 255 255 / 0.7)"
  g.lineWidth = Math.max(4, largura / 120)
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, largura - g.lineWidth, altura - g.lineWidth)
  g.fillStyle = "#fff"
  g.font = `700 ${Math.round(Math.min(largura, altura) / 7)}px Inter, sans-serif`
  g.textAlign = "center"
  g.fillText(rotulo, largura / 2, altura / 2)
  return tela.toDataURL("image/jpeg", 0.85)
}

const MURAL = (quem: string): string => `!mural-${quem.slice(1, quem.indexOf(":"))}:demo.local`
let seq = 1
const agora = Date.now()
function post(id: string, quem: string, minutos: number, payload: Partial<ChatMessage["payload"]>): ChatMessage {
  return { channel: MURAL(quem), seq: seq++, sender: quem, payload: { t: "post", id, postedAt: agora - minutos * 60_000, ...payload } }
}
function foto(rotulo: string, l: number, a: number, tons: [string, string]): ChatMessage["payload"]["media"] {
  return [{ inline: imagem(l, a, tons, rotulo), name: `${rotulo}.jpg`, mediaType: "image/jpeg" }]
}

const quente: [string, string] = ["#f6a85c", "#3b2a55"]
const frio: [string, string] = ["#5fa8d3", "#1b2a41"]
const verde: [string, string] = ["#8bc78a", "#20402a"]

const FEED: ChatMessage[] = [
  post("v", "@carla:demo.local", 120, {
    caption: "Rainy nights make this city feel like a different world.",
    media: [
      {
        name: "chuva.mp4",
        mediaType: "video/mp4",
        poster: imagem(1280, 720, ["#22314a", "#0b0f18"], "16:9 video"),
        duration: 243,
        byteLength: 9_800_000,
        partes: { n: 3, sha256: "a".repeat(64), bytes: 9_800_000 },
        w: 1280,
        h: 720,
      },
    ] as ChatMessage["payload"]["media"],
  }),
  post("r916", "@lucas:demo.local", 240, { caption: "Weekend in the hills.", media: foto("9:16", 720, 1280, verde) }),
  post("txt", "@sofia:demo.local", 360, { caption: "Small, consistent choices create big changes." }),
  post("r45", "@daniel:demo.local", 480, { caption: "The office supervisor.", media: foto("4:5", 1080, 1350, quente) }),
  post("pano", "@noah:demo.local", 660, { caption: "Tonight's sky was unreal.", media: foto("panorama 4:1", 2400, 600, quente) }),
  post("r11", "@carla:demo.local", 720, { caption: "Cinnamon buns experiment: success!", media: foto("1:1", 1080, 1080, quente) }),
  post("r32", "@lucas:demo.local", 900, { caption: "Sunset at the ridge was absolutely unreal.", media: foto("3:2", 1500, 1000, frio) }),
  post("rico", "@sofia:demo.local", 1000, {
    caption: "**A formatted post** with a list",
    rich: {
      v: 1,
      blocks: [
        { k: "title", runs: [{ t: "A formatted post" }] },
        { k: "p", runs: [{ t: "Some " }, { t: "bold", m: ["b"] }, { t: " and " }, { t: "blue", c: "blue" }, { t: " words." }] },
        { k: "ul", runs: [{ t: "First item" }] },
        { k: "ul", runs: [{ t: "Second item" }] },
      ],
    },
  }),
  post("alta", "@daniel:demo.local", 1100, { caption: "A very tall strip.", media: foto("1:4", 500, 2000, verde) }),
  post("r169", "@noah:demo.local", 1300, { caption: "Lake at dawn.", media: foto("16:9", 1920, 1080, frio) }),
  post("longo", "@carla:demo.local", 1500, {
    caption:
      "Just finished chapter sixteen of Pride and Prejudice and the tension is real. Austen's dialogue still hits so well. I keep reading the same page twice because the rhythm of the sentences is part of the joke, and the joke is never only a joke.",
  }),
  post("lig", "@lucas:demo.local", 1700, {
    caption: "Found this article on the science of happiness.",
    links: [{ url: "https://example.org/happiness", title: "The Science of Happiness", description: "What really makes us happier, according to the latest research.", kind: "link" }],
  }),
  post("quatro", "@sofia:demo.local", 1900, {
    caption: "A few shots from our hike.",
    media: [
      ...(foto("3:2 a", 1500, 1000, frio) ?? []),
      ...(foto("4:5 b", 1080, 1350, verde) ?? []),
      ...(foto("16:9 c", 1920, 1080, quente) ?? []),
    ],
  }),
]

// `?muitas=1`: the seed ten times over (130 posts), for the virtual window of the List (slice H).
if (parametros.get("muitas")) {
  const base = [...FEED]
  for (let volta = 1; volta < 10; volta++) for (const p of base) FEED.push({ ...p, seq: seq++, payload: { ...p.payload, id: `${p.payload.id}-${volta}`, postedAt: (p.payload.postedAt ?? agora) - volta * 86_400_000 } })
}

const COMENTARIOS: ChatMessage[] = [
  { channel: MURAL("@carla:demo.local"), seq: seq++, sender: "@lucas:demo.local", payload: { t: "post.comment", id: "c1", target: "v", body: "This is stunning. The atmosphere is incredible.", postedAt: agora - 100 * 60_000 } },
  { channel: MURAL("@carla:demo.local"), seq: seq++, sender: "@sofia:demo.local", payload: { t: "post.comment", id: "c2", target: "v", body: "I love this so much. The rain, the lights, the music. Pure magic.", postedAt: agora - 90 * 60_000 } },
  { channel: MURAL("@carla:demo.local"), seq: seq++, sender: "@daniel:demo.local", payload: { t: "post.comment", id: "c3", target: "v", parent: "c2", body: "Same! What track is this?", postedAt: agora - 80 * 60_000 } },
  { channel: MURAL("@carla:demo.local"), seq: seq++, sender: EU, payload: { t: "post.comment", id: "c4", target: "v", parent: "c3", body: "It's Riverside by Novo. I'll send you the link!", postedAt: agora - 70 * 60_000 } },
  { channel: MURAL("@carla:demo.local"), seq: seq++, sender: "@noah:demo.local", payload: { t: "post.comment", id: "c5", target: "v", body: "The reflections on the street are insane.", postedAt: agora - 60 * 60_000 } },
  ...["❤️", "❤️", "👍", "😮", "❤️"].map((emoji, i) => ({
    channel: MURAL("@carla:demo.local"),
    seq: seq++,
    sender: Object.keys(PESSOAS)[i] as string,
    payload: { t: "post.reaction", target: "v", emoji, postedAt: agora - 50 * 60_000 },
  })),
] as ChatMessage[]

const ok = async (): Promise<{ ok: true; id: string }> => ({ ok: true, id: "x" })
/** What the composer sent, for the browser checks to read. */
const enviadas: unknown[][] = []
;(window as unknown as { __enviadas: unknown[][] }).__enviadas = enviadas
const registar = async (...args: unknown[]): Promise<{ ok: true; id: string }> => {
  enviadas.push(args)
  return { ok: true, id: "x" }
}
const bridge = {
  social: { post: registar, edit: registar, remove: ok, react: ok, comment: ok, removeComment: ok, linkPreview: async () => null },
  votacoes: { votar: ok },
  on: {},
} as unknown as EnclaveBridge

function Vitrine(): React.JSX.Element {
  const [draft, setDraft] = useState<SocialDraft>({ caption: "", images: [], links: [] })
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <div className="vitrine">
            <Social
              feed={FEED}
              messages={[...FEED, ...COMENTARIOS]}
              me={EU}
              connection="online"
              connectionDetail={null}
              nameFor={(quem) => PESSOAS[quem] ?? quem}
              directory={new Map()}
              draft={draft}
              onDraft={(patch) => setDraft((actual) => ({ ...actual, ...patch }))}
              circleSize={5}
            />
          </div>
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

createRoot(document.getElementById("raiz") as HTMLElement).render(<Vitrine />)
