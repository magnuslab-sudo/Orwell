import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import type { ChannelRole, EnclaveBridge, Profile } from "../../bridge.js"
import { strings } from "../../strings.js"
import { BanModal } from "../chat/BanModal.js"
import { ExpelModal } from "../chat/ExpelModal.js"
import { NOME_POR_OMISSAO } from "../../hooks/useRooms.js"
import { formatoDaHora, SeccaoMembros, type AccoesDoMembro, type MembroListado } from "./SeccaoMembros.js"
import { DialogoDoSilencio, SeccaoModeracao } from "./SeccaoModeracao.js"

/**
 * The Members and Moderation tabs wired to the bridge (1.4.11). The sections
 * themselves only draw; every "may" and every change goes through the core.
 *
 * Re-read when a message or an epoch arrives (a role, a timeout or slow mode
 * from another member or another tab), and after each change made here.
 */

/** Whether this host brings the moderation reads (1.4.11). An older one: the tabs stay as they were. */
export function temModeracao(bridge: EnclaveBridge): boolean {
  return bridge.channels.moderacao !== undefined
}

/** Re-read on every message and epoch. */
function useVersao(bridge: EnclaveBridge): number {
  const [versao, setVersao] = useState(0)
  useEffect(() => {
    const mudou = (): void => setVersao((n) => n + 1)
    const tirar = [bridge.on.message(mudou), bridge.on.epoch(mudou)]
    return () => {
      for (const t of tirar) t()
    }
  }, [bridge])
  return versao
}

/** The roles of this channel for chips and pickers: `admin` first, then by rank, highest first. */
export function cargosParaChips(bridge: EnclaveBridge, channel: string): ChannelRole[] {
  const admin = bridge.channels.adminRole?.(channel) ?? null
  const definidos = [...bridge.channels.roles(channel)].sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || (a.position ?? 0) - (b.position ?? 0))
  return [
    { role: "admin", name: admin?.name ?? strings.roomProperties.roleAdmin, powers: [], ...(admin?.colour ? { colour: admin.colour } : {}), rank: Number.MAX_SAFE_INTEGER },
    ...definidos.filter((cargo) => cargo.role !== "admin"),
  ]
}

/** The members as the sections read them. */
function lerMembros(
  bridge: EnclaveBridge,
  channel: string,
  address: string,
  enderecos: readonly string[],
  nomeDe: (address: string) => string,
  perfilDe: (address: string) => Profile | undefined,
  online: ReadonlySet<string>,
): MembroListado[] {
  const m = bridge.channels.moderacao
  const fundador = bridge.channels.founder?.(channel) ?? null
  return enderecos.map((quem) => ({
    address: quem,
    name: nomeDe(quem),
    profile: perfilDe(quem),
    roles: bridge.channels.rolesFor?.(channel, quem) ?? [],
    online: quem === address || online.has(quem),
    fundador: quem === fundador,
    eu: quem === address,
    entrou: m?.entrouEm(channel, quem) ?? null,
    silenciadoAte: m?.silenciadoAte(channel, quem) ?? null,
  }))
}

interface PropsComuns {
  bridge: EnclaveBridge
  channel: string
  /** This account. */
  address: string
  /** The members' addresses, as the core lists them. */
  membros: readonly string[]
  nomeDe: (address: string) => string
  perfilDe: (address: string) => Profile | undefined
  online: ReadonlySet<string>
  /** Roles changed here: whoever keeps a copy re-reads. */
  onMudou?: (() => void) | undefined
}

export function SeccaoMembrosLigada({
  bridge,
  channel,
  address,
  membros,
  nomeDe,
  perfilDe,
  online,
  onMudou,
  verPerfil,
  mensagem,
  onAviso,
  exploreOn = false,
  antesDeTirarAdministrador,
}: PropsComuns & {
  verPerfil: (address: string) => void
  mensagem: (address: string) => void
  /** The server announces Explore: the expel and ban sheets say what happens to the listing. */
  exploreOn?: boolean
  /** Asks before the person who signed the Explore listing loses the admin role. False: cancelled. */
  antesDeTirarAdministrador?: (quem: string) => Promise<boolean>
  onAviso: (texto: string) => void
}): React.JSX.Element {
  const [local, setLocal] = useState(0)
  const versao = useVersao(bridge)
  const [aExpulsar, setAExpulsar] = useState<string | null>(null)
  const [aBanir, setABanir] = useState<string | null>(null)
  const [aSilenciar, setASilenciar] = useState<string | null>(null)
  const m = bridge.channels.moderacao
  const lista = useMemo(
    () => lerMembros(bridge, channel, address, membros, nomeDe, perfilDe, online),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `versao` and `local` are the triggers for re-reading
    [bridge, channel, address, membros, nomeDe, perfilDe, online, versao, local],
  )
  const cargos = useMemo(
    () => cargosParaChips(bridge, channel),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `versao` is the trigger for re-reading
    [bridge, channel, versao, local],
  )
  const mudou = (): void => {
    setLocal((n) => n + 1)
    onMudou?.()
  }

  const accoes: AccoesDoMembro = {
    podeDarCargo: (quem, role, ter) => m?.podeDarCargo(channel, quem, role, ter) ?? false,
    onCargo: async (quem, role, ter) => {
      if (role === "admin" && !ter && !((await antesDeTirarAdministrador?.(quem)) ?? true)) return
      const actuais = bridge.channels.rolesFor?.(channel, quem) ?? []
      const proximos = ter ? [...new Set([...actuais, role])] : actuais.filter((id) => id !== role)
      await bridge.channels.setRoles(channel, quem, proximos)
      onAviso(ter ? strings.membrosDaComunidade.cargoDado : strings.membrosDaComunidade.cargoTirado)
      mudou()
    },
    verPerfil,
    mensagem,
    podeSilenciar: (quem) => m?.podeSilenciar(channel, quem) ?? false,
    silenciar: (quem) => setASilenciar(quem),
    levantarSilencio: async (quem) => {
      await m?.silenciar(channel, quem, null)
      onAviso(strings.moderacaoDaComunidade.levantado)
      mudou()
    },
    podeExpulsar: (quem) => quem !== address && (bridge.channels.mayExpel?.(channel, quem) ?? false) && bridge.channels.founder?.(channel) !== quem,
    expulsar: (quem) => setAExpulsar(quem),
    podeBanir: (quem) => bridge.channels.mayBan?.(channel, quem) ?? false,
    banir: (quem) => setABanir(quem),
  }

  return (
    <>
      <SeccaoMembros membros={lista} cargos={cargos} accoes={accoes} />
      {/* Above the properties sheet, in a portal: the same confirmations the person menu uses. */}
      {aExpulsar !== null &&
        createPortal(
          <div onSubmit={(evento) => evento.stopPropagation()}>
            <ExpelModal
              who={aExpulsar}
              channel={channel}
              name={nomeDe(aExpulsar)}
              exploreOn={exploreOn}
              onClose={() => {
                setAExpulsar(null)
                mudou()
              }}
            />
          </div>,
          document.body,
        )}
      {aBanir !== null &&
        createPortal(
          <div onSubmit={(evento) => evento.stopPropagation()}>
            <BanModal
              who={aBanir}
              channel={channel}
              name={nomeDe(aBanir)}
              exploreOn={exploreOn}
              onClose={() => {
                setABanir(null)
                mudou()
              }}
            />
          </div>,
          document.body,
        )}
      {aSilenciar !== null && m && (
        <DialogoDoSilencio
          nome={nomeDe(aSilenciar)}
          onCancelar={() => setASilenciar(null)}
          onConfirmar={async (ate) => {
            await m.silenciar(channel, aSilenciar, ate)
            onAviso(strings.moderacaoDaComunidade.silenciado(nomeDe(aSilenciar), formatoDaHora(ate)))
            setASilenciar(null)
            mudou()
          }}
        />
      )}
    </>
  )
}

export function SeccaoModeracaoLigada({
  bridge,
  channel,
  address,
  membros,
  nomeDe,
  perfilDe,
  online,
  onMudou,
}: PropsComuns): React.JSX.Element | null {
  const [local, setLocal] = useState(0)
  const versao = useVersao(bridge)
  const m = bridge.channels.moderacao
  const candidatos = useMemo(
    () => lerMembros(bridge, channel, address, membros, nomeDe, perfilDe, online),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `versao` is the trigger for re-reading
    [bridge, channel, address, membros, nomeDe, perfilDe, online, versao, local],
  )
  if (!m) return null
  const deTexto = bridge.channels.rooms(channel).filter((sala) => sala.kind !== "voice")
  // The default room is there even when nobody declared it: it is where every message without a room falls.
  const comAPrimeira = deTexto.some((sala) => sala.room === "") ? deTexto : [{ room: "", name: NOME_POR_OMISSAO }, ...deTexto]
  const salas = comAPrimeira.map((sala) => ({ room: sala.room, name: sala.name, segundos: m.modoLento(channel, sala.room), podeMudar: m.podeModoLento(channel, sala.room) }))
  const mudou = (): void => {
    setLocal((n) => n + 1)
    onMudou?.()
  }
  return (
    <SeccaoModeracao
      geresSilencios={m.geresSilencios(channel)}
      silenciados={m.silenciados(channel)}
      nomeDe={nomeDe}
      candidatos={candidatos}
      podeSilenciar={(quem) => m.podeSilenciar(channel, quem)}
      silenciar={async (quem, ate) => {
        await m.silenciar(channel, quem, ate)
        mudou()
      }}
      salas={salas}
      definirModoLento={async (room, segundos) => {
        await m.definirModoLento(channel, room, segundos)
        mudou()
      }}
    />
  )
}
