/**
 * The profile sandbox: the real `PersonProfile` and `ProfileScreen` with a
 * fake bridge and a seeded profile, for captures of the approved profile
 * mockup (12/2026). Dev only, never shipped.
 *
 * The seed follows the mockup: media of every shape (9:16, 16:9, 4:5, 3:1,
 * 3:2, 4:3, two videos) and the four text tiles (short, note, long, plain),
 * an About page and a place. Pictures are drawn on a canvas here, so nothing
 * is fetched.
 *
 * Query: `?pagina=pessoa|proprio`, `?tema=escuro|claro`, `?lingua=en|pt`.
 */
import { useState } from "react"
import { createRoot } from "react-dom/client"
import "@enclave/ui/styles.css"
import { BridgeContext } from "../../packages/ui/src/App.js"
import { ToastProvider } from "../../packages/ui/src/components/Toast.js"
import { ConfirmarProvider } from "../../packages/ui/src/hooks/useConfirmar.js"
import { PersonProfile } from "../../packages/ui/src/screens/profile/PersonProfile.js"
import { ProfileScreen } from "../../packages/ui/src/screens/profile/ProfileScreen.js"
import { arrancarLingua } from "../../packages/ui/src/strings.js"
import type { EnclaveBridge, Profile } from "../../packages/ui/src/bridge.js"
import type { ChatMessage } from "../../packages/ui/src/types.js"

const parametros = new URLSearchParams(location.search)
arrancarLingua({ endereco: location.href })
document.documentElement.dataset.theme = parametros.get("tema") ?? "escuro"
const PAGINA = parametros.get("pagina") ?? "pessoa"

const ANA = "@ana:demo.local"
const EU = "@eu:demo.local"

/** A picture of a given ratio, drawn here: a gradient, a horizon and its ratio written on it. */
function imagem(largura: number, altura: number, tons: [string, string], rotulo: string): string {
  const tela = document.createElement("canvas")
  tela.width = largura
  tela.height = altura
  const g = tela.getContext("2d") as CanvasRenderingContext2D
  const ceu = g.createLinearGradient(0, 0, largura, altura)
  ceu.addColorStop(0, tons[0])
  ceu.addColorStop(1, tons[1])
  g.fillStyle = ceu
  g.fillRect(0, 0, largura, altura)
  g.fillStyle = "rgb(0 0 0 / 0.3)"
  g.beginPath()
  g.moveTo(0, altura * 0.72)
  for (let x = 0; x <= largura; x += largura / 8) g.lineTo(x, altura * (0.62 + 0.1 * Math.sin(x / 90)))
  g.lineTo(largura, altura)
  g.lineTo(0, altura)
  g.fill()
  g.fillStyle = "#fff"
  g.font = `700 ${Math.round(Math.min(largura, altura) / 7)}px Inter, sans-serif`
  g.textAlign = "center"
  g.fillText(rotulo, largura / 2, altura / 2)
  return tela.toDataURL("image/jpeg", 0.85)
}

let seq = 1
const agora = Date.now()
const MURAL = "!mural-ana:demo.local"
function post(id: string, minutos: number, payload: Partial<ChatMessage["payload"]>): ChatMessage {
  return { channel: MURAL, seq: seq++, sender: ANA, payload: { t: "post", id, postedAt: agora - minutos * 60_000, ...payload } }
}
const foto = (rotulo: string, l: number, a: number, tons: [string, string]): ChatMessage["payload"]["media"] => [
  { inline: imagem(l, a, tons, rotulo), name: `${rotulo}.jpg`, mediaType: "image/jpeg", w: l, h: a },
]
const video = (rotulo: string, l: number, a: number, tons: [string, string], duracao: number): ChatMessage["payload"]["media"] =>
  [
    {
      name: `${rotulo}.mp4`,
      mediaType: "video/mp4",
      poster: imagem(l, a, tons, rotulo),
      duration: duracao,
      byteLength: 9_000_000,
      partes: { n: 3, sha256: "a".repeat(64), bytes: 9_000_000 },
      w: l,
      h: a,
    },
  ] as ChatMessage["payload"]["media"]

const POSTS: ChatMessage[] = [
  post("v916", 30, { caption: "Morning walk.", media: video("9:16 video", 720, 1280, ["#f6a35b", "#3b1f4a"], 24) }),
  post("curto", 360, {
    caption: "Small, consistent choices create *big changes.*",
    rich: { v: 1, blocks: [{ k: "p", runs: [{ t: "Small, consistent choices create " }, { t: "big changes.", m: ["i"], c: "teal" }] }] },
  }),
  post("f169", 600, { caption: "The bay.", media: foto("16:9 photo", 1920, 1080, ["#7aa7ff", "#0f2a3d"]) }),
  post("f45", 900, { caption: "Coffee.", media: foto("4:5 photo", 1080, 1350, ["#9be3c6", "#13332f"]) }),
  post("pano", 1200, { caption: "From the ridge.", media: foto("3:1 panorama", 3000, 1000, ["#f0b44c", "#1d2b52"]) }),
  post("f32", 1500, { caption: "Fog.", media: foto("3:2 photo", 1500, 1000, ["#d7e3ea", "#7d93a3"]) }),
  post("nota", 1800, {
    caption: "Why I left the group chats\nThree years of noise, and one evening of quiet was enough. I keep **two** rooms now. The rest can find me here.",
    rich: {
      v: 1,
      blocks: [
        { k: "title", runs: [{ t: "Why I left the group chats" }] },
        { k: "p", runs: [{ t: "Three years of noise, and one evening of quiet was enough. I keep " }, { t: "two", m: ["b"], c: "violet" }, { t: " rooms now. The rest can find me here." }] },
      ],
    },
  }),
  post("f916", 2100, { caption: "Stairs.", media: foto("9:16 photo", 720, 1280, ["#c792ea", "#5b3a8a"]) }),
  post("v43", 2400, { caption: "Waves.", media: video("4:3 video", 1440, 1080, ["#7aa7ff", "#0f2a3d"], 72) }),
  post("longo", 2700, {
    title: "A long walk from Sintra to the sea",
    caption:
      "We left before the sun. The path goes down through the forest, then the fog opens and you see the coast all at once. Nobody talks for a while. At the café in the village the man behind the counter asked where we came from, and laughed when we told him. He said people do it by car now, and that the car is the reason they never see the sea from above. We sat on the wall for an hour. The light changed three times. On the way back the bus was full of people who had done the same walk the other way round, and everybody had the same quiet face. I wrote the route down so I can do it again in spring, when the fields are green and the fog stays later in the morning.",
  }),
  post("simples", 3000, {
    caption: "Anyone up for a film night on Friday? I bring the projector.",
    rich: { v: 1, blocks: [{ k: "p", runs: [{ t: "Anyone up for a " }, { t: "film night", m: ["b"], c: "amber" }, { t: " on Friday? I bring the projector." }] }] },
  }),
  post("f11", 3300, { caption: "Square.", media: foto("1:1 photo", 1080, 1080, ["#f6a35b", "#c2416b"]) }),
]

const SOBRE = {
  v: 1 as const,
  blocks: [
    { k: "title", runs: [{ t: "Hello, I am Ana" }] },
    {
      k: "p",
      runs: [
        { t: "I take photos with whatever is in my pocket. Most of them are of " },
        { t: "morning light", m: ["b"] },
        { t: ", the coffee that comes with it, and the long walks after. This page is the slow version of me: the feed is for today, this is for " },
        { t: "always", m: ["i"] },
        { t: "." },
      ],
    },
    { k: "title", runs: [{ t: "What I post" }] },
    { k: "ul", runs: [{ t: "Walks, with the route in the text" }] },
    { k: "ul", runs: [{ t: "One coffee a week, rated " }, { t: "honestly", c: "amber", m: ["b"] }] },
    { k: "ul", runs: [{ t: "Film scans when the lab sends them" }] },
    { k: "quote", runs: [{ t: "Walk first, photograph later." }] },
    { k: "title", runs: [{ t: "Find me" }] },
    { k: "p", runs: [{ t: "Prints and the walk maps are on " }, { t: "my site", a: "https://example.org" }, { t: ". Write to me here, I answer in a day or two." }] },
  ],
}

const PERFIL: Profile = {
  displayName: "Ana Ferreira",
  place: "Lisbon",
  bio: "Photos of light, coffee and long walks. Film and phone, all mixed.",
  about: SOBRE,
  donations: [{ kind: "liberapay", label: "Prints", value: "liberapay.com/ana" }],
  email: "ana@example.org",
}

const ok = async (): Promise<{ ok: true }> => ({ ok: true })
const bridge = {
  social: { react: ok, comment: ok, removeComment: ok },
  profile: { set: ok },
  on: {},
} as unknown as EnclaveBridge

const AMIGOS = ["Bruno", "Carla", "Daniel", "Eva", "Lucas", "Noah", "Sofia"].map((nome) => ({ address: `@${nome.toLowerCase()}:demo.local`, nome }))

function Vitrine(): React.JSX.Element {
  const [aberta, setAberta] = useState<ChatMessage | null>(null)
  const [perfil, setPerfil] = useState<Profile>({ ...PERFIL, displayName: "Ana Ferreira" })
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <div className="vitrine">
            {PAGINA === "proprio" ? (
              <ProfileScreen
                profile={perfil}
                address={ANA}
                posts={POSTS}
                messages={POSTS}
                directory={new Map()}
                nameFor={() => "Ana Ferreira"}
                onCompose={() => {}}
                onEdit={() => {}}
                connection="online"
                connectionDetail={null}
                amigos={46}
                onGuardarSobre={async (doc) => {
                  const { about: _antes, ...resto } = perfil
                  setPerfil(doc ? { ...resto, about: doc } : resto)
                }}
              />
            ) : (
              <PersonProfile
                address={ANA}
                name="Ana Ferreira"
                profile={PERFIL}
                posts={POSTS}
                messages={POSTS}
                me={EU}
                directory={new Map()}
                nameFor={(quem) => (quem === ANA ? "Ana Ferreira" : quem)}
                presenca="active"
                onMessage={() => {}}
                amizade={{ estado: "amigos", pedir: () => {}, aceitar: () => {}, recusar: () => {}, desfazer: () => {} }}
                amigosMostrados={AMIGOS}
                onOpenAmigo={() => {}}
                canaisEmComum={[{ channel: "!lagar:demo.local", nome: "Lagar" }]}
                onAbrirCanal={() => {}}
                aberta={aberta}
                onAbrirPublicacao={setAberta}
                onBack={() => setAberta(null)}
              />
            )}
          </div>
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

createRoot(document.getElementById("raiz") as HTMLElement).render(<Vitrine />)
