import { useEffect, useId, useState } from "react"
import { CartaoNaoCarregou } from "../../components/EcraPreguicoso.js"
import {
  AccessibilityIcon,
  BookIcon,
  BugIcon,
  CodigoIcon,
  CoinIcon,
  EnvelopeIcon,
  GlobeIcon,
  LockIcon,
  MegaphoneIcon,
  PenIcon,
  PeopleIcon,
  PhoneDeviceIcon,
  ScaleIcon,
  ServerIcon,
  ShieldIcon,
} from "../../icons.js"
import { strings } from "../../strings.js"
import type { Funcao, Nivel, Vagas as DadosDasVagas } from "../../vagas/vagas.gen.js"

/**
 * The volunteer roles page (1.4.13), in the place of the conversation of the
 * "Join us" room of the official community. Read-only, like the release notes
 * room next to it (`NotasDeVersao.tsx`).
 *
 * The text is fixed, word for word in English, in
 * `docs/vagas.md`; `scripts/gerar-vagas.mjs` splits it into data. Here it is
 * drawn as React, not as an HTML string in a shadow root like the release
 * notes: the page has links people press (Apply), and real links in the app's
 * tree get the app's focus ring, screen reader names and theme for free.
 *
 * The data is its own chunk, loaded when the room opens: most people never
 * open this room, and the main bundle should not carry the text for them.
 *
 * Apply is a mail link to Orwell, never a form: nothing is sent from the app,
 * the person's own mail program opens with the subject and a short template.
 * No `target`: the desktop app takes the navigation and hands this one address
 * to the mail program (`correioDeOrwell` in `links-externos.ts`).
 */

export const CORREIO_DAS_VAGAS = "orwell.eu@proton.me"

/** Above the hero title: what the page is, in the page's language (English, as approved). */
const SOBRETITULO = "Volunteer roles"

/** The mail an Apply button opens: the role in the subject, and three prompts for the body. */
export function ligacaoParaCandidatura(funcao: string): string {
  const assunto = `Volunteer: ${funcao}`
  const corpo = `Role: ${funcao}\n\nAbout me:\n\n\nWhy Orwell matters to me:\n\n\nLinks to my work (GitHub, portfolio, LinkedIn):\n\n`
  return `mailto:${CORREIO_DAS_VAGAS}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`
}

/** One icon per role, from the app's set. A role added to the text later gets the people icon until it has its own. */
const ICONES: Readonly<Record<string, (props: { size?: number }) => React.JSX.Element>> = {
  Developers: CodigoIcon,
  "Security and cryptography reviewers": LockIcon,
  "QA testers": BugIcon,
  "Mobile developers (iOS and Android)": PhoneDeviceIcon,
  "Financial advisors and fundraising": CoinIcon,
  Translators: GlobeIcon,
  "Community moderators": ShieldIcon,
  "Designers (UI/UX)": PenIcon,
  "Legal advisors": ScaleIcon,
  "Infrastructure and self-hosting": ServerIcon,
  "Marketing, social media and video": MegaphoneIcon,
  "Writers and documentation": BookIcon,
  "Accessibility testers": AccessibilityIcon,
}

/**
 * "Paid on results.", in the tier colour, then the terms: the approved mockup's
 * box (14/12/2026). The data keeps the approved line whole; only the drawing
 * turns its opening clause into the bold lead.
 */
function Pago({ linha }: { linha: string }): React.JSX.Element {
  const inicio = "This role is paid on results: "
  const resto = linha.startsWith(inicio) ? linha.slice(inicio.length) : null
  return (
    <p className="vagas-pago">
      {resto === null ? (
        linha
      ) : (
        <>
          <strong>Paid on results.</strong> {resto.charAt(0).toUpperCase() + resto.slice(1)}
        </>
      )}
    </p>
  )
}

function Cartao({ funcao, total, indice }: { funcao: Funcao; total: number; indice: number }): React.JSX.Element {
  const titulo = useId()
  const Icone = ICONES[funcao.titulo] ?? PeopleIcon
  return (
    // The stagger is a custom property, so the sheet decides the motion (and the reduced one).
    <article className="vagas-cartao" aria-labelledby={titulo} style={{ "--vagas-ordem": indice } as React.CSSProperties}>
      <div className="vagas-cartao-topo">
        <span className="vagas-icone">
          <Icone size={22} />
        </span>
        <h3 id={titulo}>{funcao.titulo}</h3>
        <span className="vagas-posicao">
          <span aria-hidden="true">#{funcao.numero}</span>
          <span className="sr-only">{`Rank ${funcao.numero} of ${total}`}</span>
        </span>
      </div>
      <p className="vagas-descricao">{funcao.descricao}</p>
      {funcao.pago && <Pago linha={funcao.pago} />}
      <p className="vagas-tu">
        <strong>You:</strong> {funcao.tu}
      </p>
      <a className="vagas-candidatar" href={ligacaoParaCandidatura(funcao.titulo)} aria-label={`Apply: ${funcao.titulo}`}>
        <EnvelopeIcon size={18} />
        <span>Apply</span>
      </a>
    </article>
  )
}

function SeccaoDoNivel({ nivel, numero, total, antes }: { nivel: Nivel; numero: number; total: number; antes: number }): React.JSX.Element {
  const titulo = useId()
  return (
    <section className={`vagas-nivel vagas-nivel-${numero}`} aria-labelledby={titulo}>
      <header className="vagas-nivel-cabeca">
        <span className="vagas-ponto" aria-hidden="true" />
        <h2 id={titulo}>{nivel.nome}</h2>
        <p>{nivel.subtitulo}</p>
      </header>
      <ul className="vagas-grelha">
        {nivel.funcoes.map((funcao, indice) => (
          <li key={funcao.titulo}>
            <Cartao funcao={funcao} total={total} indice={antes + indice} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** "Write to orwell.eu@proton.me with:", with the address as a link where the text has it. */
function ComOCorreio({ texto }: { texto: string }): React.JSX.Element {
  const [antes, ...depois] = texto.split(CORREIO_DAS_VAGAS)
  if (depois.length === 0) return <>{texto}</>
  return (
    <>
      {antes}
      <a href={`mailto:${CORREIO_DAS_VAGAS}`}>{CORREIO_DAS_VAGAS}</a>
      {depois.join(CORREIO_DAS_VAGAS)}
    </>
  )
}

/** The page, from the data. Separate from the room view so a test can draw it at once. */
export function PaginaDeVagas({ vagas }: { vagas: DadosDasVagas }): React.JSX.Element {
  const candidatura = useId()
  const total = vagas.niveis.reduce((soma, nivel) => soma + nivel.funcoes.length, 0)
  let antes = 0
  return (
    <div className="vagas-pagina">
      <header className="vagas-heroi">
        <p className="vagas-sobretitulo">{SOBRETITULO}</p>
        <h1>{vagas.titulo}</h1>
        {vagas.apelo.map((paragrafo, indice) => (
          <p key={indice} className={indice === vagas.apelo.length - 1 ? "vagas-chamada" : undefined}>
            {paragrafo}
          </p>
        ))}
      </header>

      {vagas.niveis.map((nivel, indice) => {
        const seccao = <SeccaoDoNivel key={nivel.nome} nivel={nivel} numero={indice + 1} total={total} antes={antes} />
        antes += nivel.funcoes.length
        return seccao
      })}

      <section className="vagas-candidatura" aria-labelledby={candidatura}>
        <h2 id={candidatura}>{vagas.candidatura.titulo}</h2>
        <p>
          <ComOCorreio texto={vagas.candidatura.intro} />
        </p>
        <ul>
          {vagas.candidatura.itens.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {vagas.candidatura.paragrafos.map((paragrafo) => (
          <p key={paragrafo}>{paragrafo}</p>
        ))}
        <p className="vagas-nota">{vagas.candidatura.nota}</p>
      </section>
    </div>
  )
}

/** The room view: the region, at once, and the page when its chunk arrives. */
export function Vagas(): React.JSX.Element {
  const [vagas, setVagas] = useState<DadosDasVagas | null>(null)
  const [falhou, setFalhou] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  useEffect(() => {
    let vivo = true
    void import("../../vagas/vagas.gen.js").then(
      ({ VAGAS }) => {
        if (vivo) setVagas(VAGAS)
      },
      () => {
        if (vivo) setFalhou(true)
      },
    )
    return () => {
      vivo = false
    }
  }, [tentativa])
  return (
    <section className="vagas" aria-label={strings.vagas.titulo}>
      {vagas && <PaginaDeVagas vagas={vagas} />}
      {falhou && (
        <CartaoNaoCarregou
          onRetry={() => {
            setFalhou(false)
            setTentativa((n) => n + 1)
          }}
        />
      )}
    </section>
  )
}
