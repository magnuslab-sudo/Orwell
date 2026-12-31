/**
 * The language of the main process, and the words it shows itself.
 *
 * This process does not load the UI catalog: it opens windows, the tray and a
 * few dialogs before (or beside) any page. Its words live here, in the three
 * languages, English first.
 *
 * Which language: the one the page last showed (`lingua.json`, reported by
 * `lingua:definir`), and before any page, the system by the same rule as the
 * interface (`linguaDoSistema` in `escolha-da-lingua.ts`): Portuguese only when
 * the first system language is Portuguese, Polish only when it is `pl` or
 * `pl-PL` (1.4.14), English for everything else.
 *
 * No `electron` here, so the rule and the words are measured in a test.
 */
import { linguaDoSistema } from "../../../../packages/ui/src/escolha-da-lingua.js"

export type LinguaDoAnfitriao = "pt" | "en" | "pl"

/** The language for this process: what the page said last, else the system. */
export function linguaDoAnfitriao(guardada: string | null, sistema: readonly string[]): LinguaDoAnfitriao {
  if (guardada === "pt" || guardada === "en" || guardada === "pl") return guardada
  return linguaDoSistema(sistema)
}

/** The system languages, most preferred first, from what Electron offers. */
export function linguasDoSistemaElectron(app: {
  getPreferredSystemLanguages?: () => string[]
  getLocale: () => string
}): string[] {
  try {
    const lista = app.getPreferredSystemLanguages?.() ?? []
    if (lista.length > 0) return lista
  } catch {
    // Older Electron, or a system that does not answer: the locale below.
  }
  try {
    const locale = app.getLocale()
    return locale ? [locale] : []
  } catch {
    return []
  }
}

/** The words of this process, in short active sentences (STE100). */
export interface TextosDoAnfitriao {
  arranque: {
    aProcurar: string
    aDescarregar: (versao: string) => string
    recebidos: (recebidos: string, total: string) => string
    aPedirAutorizacao: (versao: string) => string
    carregaEmSim: string
    aInstalar: (versao: string) => string
    abreDeNovo: string
    /** The first start after an update (1.3.44). */
    actualizada: (versao: string) => string
  }
  bandeja: {
    porLer: (n: number) => string
    abrir: string
    arrancarComOSistema: string
    sair: string
  }
  sairComPendentes: {
    sairNaMesma: string
    ficar: string
    mensagem: string
    detalhe: string
  }
  /** The window closes during a call, and this Linux desktop has no tray (`linux-tray.ts`). */
  fecharSemBandeja: {
    sair: string
    ficar: string
    mensagem: string
    detalhe: string
  }
  /** The reason Touch ID shows: macOS writes "Orwell is trying to <reason>". */
  touchIdReason: string
}

const EN: TextosDoAnfitriao = {
  arranque: {
    aProcurar: "Looking for updates",
    aDescarregar: (versao) => `Downloading version ${versao}`,
    recebidos: (recebidos, total) => `${recebidos} of ${total}`,
    aPedirAutorizacao: (versao) => `Windows will ask for permission to install version ${versao}.`,
    carregaEmSim: 'Click "Yes" to continue.',
    aInstalar: (versao) => `Installing version ${versao}`,
    abreDeNovo: "The app opens again when it finishes.",
    actualizada: (versao) => `Updated to ${versao}.`,
  },
  bandeja: {
    porLer: (n) => `Orwell (${n} unread)`,
    abrir: "Open Orwell",
    arrancarComOSistema: "Start with the system",
    sair: "Quit",
  },
  sairComPendentes: {
    sairNaMesma: "Quit anyway",
    ficar: "Stay",
    mensagem: "Some messages are not sent yet. Quit anyway?",
    detalhe: "Messages that wait for a connection are lost when you quit.",
  },
  fecharSemBandeja: {
    sair: "Quit",
    ficar: "Stay",
    mensagem: "Quit Orwell? You leave the call.",
    detalhe: "This desktop has no tray icon, so Orwell cannot stay open without a window.",
  },
  touchIdReason: "change the account password",
}

const PT: TextosDoAnfitriao = {
  arranque: {
    aProcurar: "A procurar actualizações",
    aDescarregar: (versao) => `A descarregar a versão ${versao}`,
    recebidos: (recebidos, total) => `${recebidos} de ${total}`,
    aPedirAutorizacao: (versao) => `O Windows vai pedir autorização para instalar a versão ${versao}.`,
    carregaEmSim: 'Carrega em "Sim" para continuar.',
    aInstalar: (versao) => `A instalar a versão ${versao}`,
    abreDeNovo: "A aplicação abre de novo quando terminar.",
    actualizada: (versao) => `Actualizado para a versão ${versao}.`,
  },
  bandeja: {
    porLer: (n) => `Orwell (${n} por ler)`,
    abrir: "Abrir o Orwell",
    arrancarComOSistema: "Arrancar com o sistema",
    sair: "Sair",
  },
  sairComPendentes: {
    sairNaMesma: "Sair na mesma",
    ficar: "Ficar",
    mensagem: "Há mensagens por enviar. Sair na mesma?",
    detalhe: "As mensagens à espera de ligação perdem-se ao sair.",
  },
  fecharSemBandeja: {
    sair: "Sair",
    ficar: "Ficar",
    mensagem: "Sair do Orwell? Sais da chamada.",
    detalhe: "Este ambiente de trabalho não tem área de notificação. O Orwell não pode ficar aberto sem janela.",
  },
  touchIdReason: "mudar a palavra-passe da conta",
}

const PL: TextosDoAnfitriao = {
  arranque: {
    aProcurar: "Szukanie aktualizacji",
    aDescarregar: (versao) => `Pobieranie wersji ${versao}`,
    recebidos: (recebidos, total) => `${recebidos} z ${total}`,
    aPedirAutorizacao: (versao) => `Windows poprosi o zgodę na instalację wersji ${versao}.`,
    carregaEmSim: 'Kliknij "Tak", aby kontynuować.',
    aInstalar: (versao) => `Instalowanie wersji ${versao}`,
    abreDeNovo: "Aplikacja otworzy się ponownie po zakończeniu.",
    actualizada: (versao) => `Zaktualizowano do wersji ${versao}.`,
  },
  bandeja: {
    porLer: (n) => `Orwell (nieprzeczytane: ${n})`,
    abrir: "Otwórz Orwell",
    arrancarComOSistema: "Uruchamiaj z systemem",
    sair: "Zakończ",
  },
  sairComPendentes: {
    sairNaMesma: "Zakończ mimo to",
    ficar: "Zostań",
    mensagem: "Niektóre wiadomości nie zostały jeszcze wysłane. Zakończyć mimo to?",
    detalhe: "Wiadomości, które czekają na połączenie, przepadną po zamknięciu aplikacji.",
  },
  fecharSemBandeja: {
    sair: "Zakończ",
    ficar: "Zostań",
    mensagem: "Zakończyć Orwell? Opuścisz rozmowę.",
    detalhe: "Ten pulpit nie ma zasobnika systemowego, więc Orwell nie może działać bez okna.",
  },
  touchIdReason: "zmienić hasło konta",
}

/** The words in a language. Anything that is not "pt" or "pl" is English. */
export function textosDoAnfitriao(lingua: string | null | undefined): TextosDoAnfitriao {
  if (lingua === "pt") return PT
  if (lingua === "pl") return PL
  return EN
}
