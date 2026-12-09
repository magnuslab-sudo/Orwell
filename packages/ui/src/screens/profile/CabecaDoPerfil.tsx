import { estiloDaPessoa } from "../../lib/corDaPessoa.js"
import { bioVisivel } from "@enclave/client-core"
import type { Profile } from "../../bridge.js"
import { BotaoCopiarId } from "../../components/BotaoCopiarId.js"
import { DistintivoDeEmbaixador } from "../../components/DistintivoDeEmbaixador.js"
import { NomeDePessoa } from "../../components/NomeDePessoa.js"
import { strings } from "../../strings.js"

/**
 * "@ana" from "@ana:orwell.pt": the handle the person chose, without the
 * server. The full address is never written out on a profile ("I do not want
 * the ids exposed"); it is copied with the button next to the name.
 */
export function pegaDe(address: string | null): string | null {
  if (!address?.startsWith("@")) return null
  const fim = address.indexOf(":")
  const local = address.slice(1, fim < 0 ? undefined : fim)
  return local ? `@${local}` : null
}

/**
 * The head of a profile, yours or another person's (approved profile mockup,
 * 12/2026): the portrait, the name, "@handle · place", the status, the bio,
 * "N posts · N friends", and the buttons on the same row on a wide screen
 * (below the facts, full width, on a phone: `vistaDoPerfil.css`).
 *
 * One component for both pages, so "as others see it" stays true by
 * construction. What differs comes in by slots: the title level and its ref,
 * the presence line, and the buttons.
 */
export function CabecaDoPerfil({
  address,
  nome,
  profile,
  retrato,
  nivel,
  tituloRef,
  publicacoes,
  amigos,
  presenca,
  nota,
  accoes,
}: {
  address: string | null
  /** The name to show: the published one, or the one made from the address. */
  nome: string
  profile: Profile | undefined
  /** The portrait source, when there is one. */
  retrato: string | undefined
  /** `h1` on a page of its own, `h2` under a screen title. */
  nivel: "h1" | "h2"
  tituloRef?: React.Ref<HTMLHeadingElement> | undefined
  publicacoes: number
  /** How many friends. Absent when this device does not know: the count is not shown. */
  amigos?: number | undefined
  presenca?: React.ReactNode
  nota?: React.ReactNode
  accoes?: React.ReactNode
}): React.JSX.Element {
  const Titulo = nivel
  const pega = pegaDe(address)
  const lugar = profile?.place?.trim()
  return (
    <section className="perfil-cabeca">
      <span className="profile-avatar perfil-avatar" style={retrato ? undefined : estiloDaPessoa(address)}>
        {retrato ? <img src={retrato} alt="" /> : (profile?.displayName.trim()[0] ?? address?.[1] ?? "?").toUpperCase()}
      </span>

      <div className="perfil-factos">
        <div className="profile-name-row perfil-nome-linha">
          <Titulo ref={tituloRef} tabIndex={nivel === "h1" ? -1 : undefined}>
            <NomeDePessoa nome={nome} endereco={address} />
            <DistintivoDeEmbaixador address={address} />
          </Titulo>
          {/* The id is not read: it is copied, next to the name. See `BotaoCopiarId`. */}
          {address && <BotaoCopiarId id={address} rotulo={strings.copiarId.de(nome)} />}
        </div>
        {(pega || lugar) && (
          <p className="perfil-pega">
            {[pega, lugar].filter(Boolean).join(" · ")}
          </p>
        )}
        {presenca}
        {profile?.statusText && <p className="profile-status">{profile.statusText}</p>}
        {profile?.bio && <p className="profile-bio perfil-bio">{bioVisivel(profile.bio)}</p>}
        <p className="profile-count perfil-contas">
          <strong>{publicacoes}</strong> {publicacoes === 1 ? strings.profile.postSingular : strings.profile.postPlural}
          {amigos !== undefined && (
            <>
              {" · "}
              <strong>{amigos}</strong> {amigos === 1 ? strings.profile.friendSingular : strings.profile.friendPlural}
            </>
          )}
        </p>
        {nota}
      </div>

      {accoes && <div className="perfil-botoes">{accoes}</div>}
    </section>
  )
}
