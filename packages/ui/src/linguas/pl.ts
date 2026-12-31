import type { DetalheDoErro, FraseDeErro } from "../lib/codigosDeErro.js"
import { plural } from "../lib/plural.js"
import type { Traducao } from "../strings.js"

/**
 * The interface in Polish (1.4.14). A full overlay on the Portuguese base,
 * built from `en.ts` leaf by leaf: same keys, same comments, same signatures.
 *
 * Polish shows only on a system whose FIRST language is Polish, or for a
 * person who chose it (see `escolha-da-lingua.ts`). When in doubt, English.
 *
 * The rules of `en.ts` hold here too (no em dashes, straight quotes, watch the
 * width, same signature), and four more are Polish:
 *
 * - **The group is "społeczność", never "kanał".** In Polish Discord a
 *   "kanał" is the room, so the word would teach the wrong model. The room is
 *   "pokój", the category "kategoria". "kanał" survives only in the three
 *   error sentences about the technical channel of a direct conversation or
 *   of the account. See `polishTerminology.test.ts`.
 * - **Plurals have three forms**, and every count goes through `plural()`
 *   (`lib/plural.ts`): 1 pokój, 2-4 pokoje (but 12-14 pokoi), 5+ pokoi.
 * - **"ty", informal, lower case**, and gender-neutral where the sentence
 *   speaks to the person ("masz", impersonal "-no/-to"), because the app does
 *   not know the reader's gender.
 * - **"Stuknij" on a phone, "Kliknij" everywhere else.** "Online" and
 *   "Offline" stay as they are, as in most Polish apps.
 *
 * Glossary: founder "założyciel", member "członek", ticket "ticket", report
 * "zgłoszenie", vault "sejf", feed "tablica", post "post", poll "ankieta",
 * call "rozmowa", Explore "Odkrywaj", Marketplace "Marketplace".
 */
/** Reasons 1 to 7, shared by the report sheet and the founder inbox. See `pt.ts`. */
const MOTIVOS_DA_DENUNCIA = {
  1: "Wykorzystywanie seksualne dzieci",
  2: "Groźby lub nawoływanie do przemocy",
  3: "Nękanie lub stalking",
  4: "Materiały intymne bez zgody",
  5: "Oszustwa, phishing lub spam",
  6: "Mowa nienawiści",
  7: "Inne nielegalne treści",
} as const

export const pl: Traducao = {
  common: {
    close: "Zamknij",
    remove: "Usuń",
    retry: "Spróbuj ponownie",
    you: "Ty",
    copyFailed: "nie udało się skopiować",
    unsupported: "ta wersja aplikacji jeszcze tego nie obsługuje",
    cancel: "Anuluj",
    connectionOnline: "połączono",
    connectionConnecting: "łączenie…",
    connectionReconnecting: "ponowne łączenie…",
    connectionOffline: "brak połączenia",
    /** How long ago, and the limits next to a field (20/11/2026). */
    tempo: {
      agoraMesmo: "przed chwilą",
      haMinutos: (n: number): string => `${n} min temu`,
      haHoras: (n: number): string => `${n} godz. temu`,
      ontem: "wczoraj",
      hojeAs: (hora: string): string => `dzisiaj, ${hora}`,
    },
    maximo: (limite: string): string => `(maks. ${limite})`,
    /** The header of the diagnostic log the person copies (20/11/2026). */
    diagnostico: {
      titulo: "Orwell: dziennik diagnostyczny",
      gerado: (quando: string): string => `wygenerowano: ${quando}`,
      conta: (quem: string): string => `konto: ${quem}`,
      ligacao: (estado: string): string => `połączenie: ${estado}`,
      canais: (n: number): string => `społeczności: ${n}`,
      eventos: (n: number): string => `zdarzenia: ${n}`,
    },
    pasteNotImage: "Wklejona zawartość nie jest w formacie obsługiwanym przez aplikację. Użyj pliku PNG, JPEG, GIF, WebP lub AVIF.",
    imageShrunk: (de: string, para: string): string => `Obraz zmniejszony z ${de} do ${para}.`,
    gifParado: (tem: string, maximo: string): string =>
      `GIF ma ${tem}. Aby pozostał animowany, maksymalny rozmiar to ${maximo}. Obecnie jest nieruchomy.`,
    gifParadoNaMensagem: "Ten GIF jest za duży, aby go animować. Zostanie wysłany jako nieruchomy obraz.",
    imagesShrunk: (n: number, de: string, para: string): string => `Zmniejszono obrazy (${n}) z ${de} do ${para}.`,
    spoilerShow: "Pokaż ukryty tekst",
  },

  media: {
    noutroAparelho: "Ten obraz jest przechowywany na innym urządzeniu.",
    ficheiroNoutroAparelho: "Ten plik jest przechowywany na innym urządzeniu.",
    trazer: "Pobierz",
    aTrazer: "Pobieranie…",
    ninguemTem: "Żadne urządzenie z tego konta ani żaden połączony użytkownik nie ma tego obrazu. Spróbuj ponownie później.",
    // Copy and save what a message carries: one short verb per button; the numbered forms say which picture.
    copiarImagem: "Skopiuj obraz",
    copiarImagemN: (numero: number): string => `Skopiuj obraz ${numero}`,
    descarregar: "Pobierz",
    descarregarN: (numero: number): string => `Pobierz obraz ${numero}`,
    descarregarFicheiro: (nome: string): string => `Pobierz ${nome}`,
    copiarLigacao: "Skopiuj link do wiadomości",
    imagemCopiada: "Skopiowano obraz.",
    imagemSemSuporte: "Ta przeglądarka nie może kopiować obrazów.",
    imagemRecusada: "Przeglądarka nie zezwoliła na skopiowanie.",
    ligacaoCopiada: "Skopiowano link.",
    semBytes: "Tego obrazu nie ma już na tym urządzeniu.",
  },

  connection: {
    banner: "Brak połączenia. Próba ponownego połączenia…",
    semLigacaoHa: (tempo: string): string => `Brak połączenia od ${tempo}.`,
    duracao: (minutos: number): string =>
      minutos < 1
        ? "mniej niż 1 min"
        : minutos < 60
          ? `${minutos} min`
          : `${Math.floor(minutos / 60)} ${plural(Math.floor(minutos / 60), "godziny", "godzin", "godzin")}`,
    ligarAgora: "Połącz teraz",
    tentaSozinha: "Aplikacja sama ponawia próby. Ten przycisk próbuje od razu.",
    aLigar: "Łączenie…",
    composerEspera: "Wyśle później",
    separadorParado: "Ta karta nie łączy się już z serwerem. Zamknij inne karty lub odśwież stronę.",
    anexosOffline: "Obrazy i pliki wymagają połączenia.",
  },

  ficheiroDaConta: {
    nomeDoFicheiro: "account.enclave",
  },

  /** See the Portuguese note. The word "update" does not appear on a button on
   *  purpose: none of this updates anything. */
  actualizacao: {
    titulo: "Dostępna jest nowsza wersja Orwella",
    versoes: (instalada: string, disponivel: string): string =>
      `Masz zainstalowaną wersję ${instalada}. Dostępna jest wersja ${disponivel}.`,
    versoesComNome: (instalada: string, disponivel: string, nome: string): string =>
      `Masz zainstalowaną wersję ${instalada}. Dostępna jest wersja ${disponivel} "${nome}".`,
    nota: "Pobierz nową wersję. Zainstaluj ją na obecnej.",
    descarregar: "Przejdź do strony pobierania",
    dispensar: "Odrzuć",
    dispensarTitulo: (versao: string): string => `Nie pokazuj mi informacji o ${versao}`,
    somaRotulo: "SHA-256 instalatora",
    somaNota: "Sprawdź tę wartość po pobraniu. Jeśli się nie zgadza, nie instaluj.",
    webTexto: "Nowa wersja. Odśwież, aby kontynuować.",
    webDetalhe: "Ta karta nie wysyła ani nie odbiera już wiadomości.",
    webTextoEmChamada: "Nowa wersja. Odśwież po zakończeniu rozmowy.",
    webDetalheEmChamada: "Jeśli odświeżysz teraz, rozmowa się zakończy.",
    webRecarregar: "Odśwież",
    emVerificacao: (quando: string): string => `Nowa wersja w weryfikacji. Zainstaluje się od ${quando}.`,
    emVerificacaoNota: "Aplikacja zaktualizuje się samoczynnie lub najpierw o to zapyta. Nie musisz jej pobierać.",
  },

  separadores: {
    titulo: "Masz już otwartego Orwella w innej karcie.",
    texto: "Twoje konto działa tylko w jednej karcie naraz.",
    usar: "Użyj tej karty",
    aPedir: "Oczekiwanie na odpowiedź z drugiej karty…",
    nota: "Gdy używasz tej karty, druga zostaje wstrzymana. Jeśli zamkniesz tamtą, ta uruchomi się samoczynnie.",
    semProteccao: "Ta przeglądarka nie chroni przed otwarciem aplikacji w dwóch kartach. Używaj Orwella tylko w jednej karcie.",
    semResposta: "Druga karta nie odpowiada. Użyć tej mimo to?",
    forcar: "Użyj tej karty mimo to",
    temConvite: 'Ta karta zawiera zaproszenie. Wybierz "Użyj tej karty", aby je otworzyć.',
    temEmparelhamento: 'Ta karta zawiera link parowania. Wybierz "Użyj tej karty", aby go otworzyć.',
    outroEscritor: "Zamknij pozostałe karty Orwella i odśwież.",
  },

  errors: {
    codigo: (n: number): string => `Błąd ${n}`,
    desconhecido: "Aplikacja nie rozpoznaje tego błędu.",
    boot: "Nie udało się otworzyć pamięci tego urządzenia.",
    crashTitle: "Coś poszło nie tak.",
    crashCallEnded: "Połączenie zostało zakończone. Mikrofon, kamera i udostępnianie ekranu są wyłączone.",
    reload: "Odśwież",
    reloadLoopTitle: "Aplikacja przestała się odświeżać.",
    membersFailed: "Nie udało się załadować członków.",
  },

  gate: {
    splashTitle: "Orwell",
    splashBody: "Otwieranie…",
    /**
     * "Did you know?" on the opening screen (1.3.40): one tip per start, in a
     * shuffle-bag order per device (`dicas.ts`). A plain array: adding a tip is
     * one line here and one in the other catalog, in the same place. Each claim was checked against the code before it shipped.
     */
    dicas: [
      "Serwer przechowuje twoje wiadomości zaszyfrowane i nie może ich czytać.",
      "Serwer nie zapisuje, kto napisał każdą wiadomość.",
      "Twoja nazwa i zdjęcie są zaszyfrowane. Serwer ich nie widzi.",
      "Rozmowy głosowe i wideo są szyfrowane end-to-end, także w pokojach grupowych.",
      "Orwell nie prosi o numer telefonu ani e-mail przy zakładaniu konta.",
      "Orwell nie ma reklam i nie sprzedaje danych. Nie ma danych do sprzedania.",
      "Kod Orwella jest otwarty (AGPL-3.0). Każdy może go przeczytać i sprawdzić.",
      "Serwer Orwella jest w Europie.",
      "Twoje konto jest na twoim urządzeniu. Trzymaj plik konta w bezpiecznym miejscu.",
      "Jednego konta możesz używać na maksymalnie 4 urządzeniach.",
      "Jeśli stracisz wszystkie urządzenia i plik konta, nikt nie odzyska konta. Nawet my.",
      "W Ustawieniach widać urządzenia, na których twoje konto jest otwarte.",
      "Na tablicy twoje posty widzą tylko twoi znajomi.",
      "Problem możesz zgłosić w aplikacji, w Ustawieniach.",
      "Orwell powstaje jako usługa publiczna.",
      "Twoje wiadomości są szyfrowane na twoim urządzeniu, zanim je opuszczą.",
      "Orwell używa MLS, otwartego standardu szyfrowania grupowego (RFC 9420).",
      "W rozmowach grupowych serwer przekazuje tylko zaszyfrowany dźwięk i obraz. Nie może ich słyszeć ani widzieć.",
      "Twoja historia jest przechowywana zaszyfrowana na twoich urządzeniach.",
      "Twoje hasło nigdy nie opuszcza twojego urządzenia.",
      "Aplikacja nie ma trackerów ani analityki użycia.",
      "Orwell jest niezależny. Nie ma inwestorów.",
      "Każdy może uruchomić własny serwer Orwella.",
      "Aby przenieść konto na nowe urządzenie, użyj pliku konta.",
      "Orwell działa w przeglądarce i jako aplikacja na Windows i Maca.",
      "Język aplikacji zmienisz w Ustawieniach.",
      "Widzisz błąd? Zgłoś go w aplikacji lub na GitHubie.",
      "Orwell nie ma reklam. Utrzymują go osoby, które go wspierają.",
    ],
    server: "Serwer",
    serverInvalid: "Ten adres serwera jest nieprawidłowy.",
    /** The proof of work of a new account, before its first connection (1.3.26). */
    aPrepararConta: (percentagem: number) => `Przygotowywanie konta… ${percentagem} %`,
    advanced: "Opcje zaawansowane",
    vaultExists: "Na tym urządzeniu jest już konto.",
    goToUnlock: "Zaloguj się na konto na tym urządzeniu",
    importImagensEmFalta: (n: number): string =>
      n === 1
        ? "Konto jest na miejscu. 1 obraz nie został na tym urządzeniu. Możesz go pobrać z innego urządzenia."
        : `Konto jest na miejscu. ${n} ${plural(n, "obraz nie został", "obrazy nie zostały", "obrazów nie zostało")} na tym urządzeniu. Możesz je pobrać z innego urządzenia.`,
    memorizarFalhou: "Zalogowano, ale nie udało się zapamiętać sesji na tym urządzeniu.",
    canalOficial: "Dołącz do oficjalnej społeczności Orwella",
  },

  /** The way in (21/11/2026): the approved mock-ups, word for word in Portuguese. See `pt.ts`. */
  entrada: {
    bemVindo: "Witaj w Orwellu",
    criarConta: "Utwórz konto",
    comFicheiro: "Zaloguj się za pomocą pliku konta",
    comOutroAparelho: "Zaloguj się za pomocą innego urządzenia",
    voltar: "Wróć",
    nome: "Nazwa",
    palavraPasse: "Hasło",
    palavraPasseOutraVez: "Wpisz hasło ponownie",
    /** 1.4.16 F10a: the create screen with an invite on the page, and the eye on the one password field. */
    jaTenhoConta: "Mam już konto",
    mostrarPalavraPasse: "Pokaż hasło",
    esconderPalavraPasse: "Ukryj hasło",
    conviteNaPagina: "Otwarto zaproszenie do społeczności.",
    entrarNoConvite: "Dołącz do społeczności z tego zaproszenia",
    minimo: "Minimum 8 znaków.",
    curta: "Hasło ma mniej niż 8 znaków.",
    diferentes: "Hasła nie są takie same.",
    tenhoConvite: "Mam kod zaproszenia",
    codigoDeConvite: "Kod zaproszenia",
    aCriar: "Tworzenie konta…",
    versaoAntiga: "Używasz przestarzałej wersji Orwella. Zaktualizuj ją, aby utworzyć konto.",
    actualizar: "Aktualizuj",
    guardarTitulo: "Zapisz plik konta",
    guardarTexto: "Potrzebujesz go, aby zalogować się do konta na innym urządzeniu.",
    guardarFicheiro: "Zapisz plik",
    aPrepararFicheiro: "Przygotowywanie pliku…",
    faixa: "Nie zapisano jeszcze pliku konta.",
    faixaGuardar: "Zapisz",
    guardado: "Zapisano plik konta.",
    /** After a browser download: the page cannot know if the file is there (L-5, 1.4.20). */
    haveFileTitle: "Masz już plik?",
    haveFileBody: (name: string): string => `Pobieranie się rozpoczęło. Poszukaj pliku "${name}" w pobranych na tym urządzeniu.`,
    haveFile: "Mam plik",
    escolherFicheiro: "Wybierz plik",
    arrastarOu: "Przeciągnij plik tutaj lub",
    escolheO: "wybierz go",
    trocar: "Zmień",
    entrar: "Zaloguj się",
    aEntrar: "Logowanie…",
    ola: (nome: string): string => `Witaj, ${nome}`,
    olaSemNome: "Witaj",
    manterSessao: "Nie wylogowuj mnie",
    aAbrir: "Otwieranie…",
    esqueci: "Nie pamiętam hasła",
    outraConta: "Użyj innego konta",
    esquecesteTitulo: "Nie pamiętasz hasła?",
    esquecesteTexto: "Zaloguj się w inny sposób i wybierz nowe hasło.",
    removido: "To urządzenie zostało odłączone od konta.",
    voltarAConta: "Wróć do konta na tym urządzeniu",
  },

  /** Sign in with another device, on both sides (21/11/2026). See `pt.ts`. */
  juntarAparelho: {
    novoLead: "Na urządzeniu, na którym masz konto, otwórz Ustawienia › Dodaj urządzenie.",
    lerCamara: "Zeskanuj kod aparatem",
    colarCodigo: "Lub wklej kod",
    continuar: "Kontynuuj",
    codigoInvalido: "To nie jest kod do dodania urządzenia.",
    aLigar: "Łączenie z drugim urządzeniem…",
    palavrasTitulo: "Czy te słowa są takie same?",
    palavrasNoNovo: "Porównaj je z ekranem drugiego urządzenia.",
    palavrasNaConta: "Porównaj je z ekranem nowego urządzenia.",
    sim: "Tak, dodaj urządzenie",
    nao: "Nie są takie same",
    confirmadoAqui: "Potwierdź na drugim urządzeniu.",
    aReceber: "Pobieranie twoich rozmów…",
    estasDentro: "Zalogowano",
    palavraPasseDaConta: "Hasło konta",
    /* After Erro 140 (S4, 21/11/2026): the way out for a person who forgot the account password. */
    forgotAccountPassword:
      'Nie pamiętasz hasła konta? Kliknij Anuluj. Na drugim urządzeniu otwórz Ustawienia › Konto i zabezpieczenia › Zmień hasło i wybierz "Nie pamiętam obecnego hasła". Następnie dodaj to urządzenie ponownie.',
    abrir: "Otwórz Orwella",
    falhou: "Urządzenie nie zostało dodane.",
    titulo: "Dodaj urządzenie",
    contaLead: 'Na nowym urządzeniu wybierz "Zaloguj się za pomocą innego urządzenia". Następnie zeskanuj ten kod jego aparatem.',
    copiarCodigo: "Skopiuj kod",
    codigoCopiado: "Skopiowano kod.",
    aEspera: "Oczekiwanie na nowe urządzenie…",
    concluido: "Nowe urządzenie jest na koncie.",
    qrAlt: "Kod do zeskanowania aparatem nowego urządzenia",
    novoNaConta: "Dodano nowe urządzenie do konta",
    fuiEu: "To ja",
    remover: "Usuń",
  },

  /** Settings › Account and security (21/11/2026). See `pt.ts`. */
  contaESeguranca: {
    titulo: "Konto i zabezpieczenia",
    mudar: "Zmień hasło",
    guardarFicheiro: "Zapisz plik konta",
    aparelhos: "Urządzenia",
    juntar: "Dodaj urządzenie",
    actual: "Obecne hasło",
    /* S4 (21/11/2026): a change proven by the open vault. */
    forgotCurrent: "Nie pamiętam obecnego hasła",
    forgotCurrentNote:
      "To urządzenie jest otwarte, więc może zmienić hasło bez obecnego. Twoje pozostałe urządzenia przyjmą nowe hasło, gdy się połączą.",
    nova: "Nowe hasło",
    novaOutraVez: "Wpisz ponownie nowe hasło",
    nota: "Konto ma jedno hasło na wszystkich urządzeniach. Nowe hasło zastępuje je na wszystkich: wyłączone urządzenia zmienią je po połączeniu. Pliki konta zapisane wcześniej nadal otwierają się starym hasłem.",
    mudada: "Zmieniono hasło. Twoje pozostałe urządzenia przyjmą je po połączeniu. Zapisz teraz nowy plik konta.",
    guardarNovo: "Zapisz nowy plik konta",
  },

  pairing: {
    joinLead:
      "Na urządzeniu z drugim kontem otwórz Ustawienia › Dodaj urządzenie. Następnie zeskanuj kod aparatem lub wklej go tutaj.",
    scan: "Zeskanuj kod aparatem",
    scanning: "Skieruj aparat na kod na drugim urządzeniu.",
    stopScan: "Wyłącz aparat",
    cameraDenied: "Przeglądarka nie przyznała dostępu do aparatu. Wklej kod.",
    cameraUnavailable: "To urządzenie nie ma aparatu. Wklej kod.",
    pasteLabel: "Lub wklej kod",
    pasteAction: "Dalej",
    linkInvalid: "To nie jest kod do dodania urządzenia.",
    keyLead: "Wybierz hasło dla tego urządzenia.",
    connecting: "Łączenie z drugim urządzeniem…",
    waitingHost: "Oczekiwanie na drugie urządzenie…",
    sasLead: "Porównaj słowa na obu ekranach.",
    sasSame: "Tak, są takie same",
    sasDifferent: "Nie są takie same",
    sasConfirmedHere: "Teraz potwierdź na drugim urządzeniu.",
    receivingState: "Pobieranie twoich danych…",
    stateMissing: "Twoje dane nie dotarły na czas. Pojawią się, gdy oba urządzenia zostaną połączone.",
    profileMissing: "Twój profil nie dotarł jeszcze z głównego urządzenia. Pojawi się, gdy oba urządzenia zostaną połączone.",
    doneHostBody: "Nowe urządzenie odbiera teraz wiadomości. Stare rozmowy przechodzą stąd na nie. Nie wyłączaj tego urządzenia, dopóki historia nie dotrze.",
    noAccountKey: "Dodaj lub usuń urządzenia na innym urządzeniu tego konta.",
    serverUnsupported: "Ten serwer nie obsługuje jeszcze parowania urządzeń.",
    gateHasAccount: "To urządzenie ma już konto. Aby sparować, użyj urządzenia bez konta.",
    gateInvalid: "Nie można odczytać tego linku parowania.",
    fromChat: "Ten link dodaje jedno z twoich urządzeń. Otwórz go tylko na nowym urządzeniu, nigdy z czatu.",
  },

  /**
   * The devices of the account (1.4.0, decision 1, D3, D7): names, last
   * use, and the device that signs out when a fifth one joins.
   */
  aparelhosDaConta: {
    tipos: {
      iphone: "iPhone",
      ipad: "iPad",
      android: "Android",
      mac: "Mac",
      windows: "Windows",
      linux: "Linux",
      outro: "Urządzenie",
    },
    nomePadrao: (tipo: string, cliente: string): string => (cliente ? `${tipo} · ${cliente}` : tipo),
    semNome: (data: string): string => `Urządzenie dodane ${data}`,
    ultimoUso: (data: string): string => `Ostatnio używane ${data}`,
    usadoHoje: "Używane dzisiaj",
    sai: (nome: string, quando: string): string => `To konto ma 4 urządzenia. Urządzenie ${nome} (${String(quando).toLowerCase()}) zostanie wylogowane.`,
    saiCurto: (nome: string): string => `Urządzenie ${nome} zostanie wylogowane.`,
    nenhumPodeSair: "To konto ma 4 urządzenia i żadne nie może się wylogować, aby zrobić miejsce dla nowego. Najpierw usuń urządzenie.",
    escolherOutro: "Wybierz inne urządzenie",
    escolherTitulo: "Które urządzenie się wyloguje?",
    escolherLead: "Nowe urządzenie zajmie miejsce wybranego. Wybrane urządzenie wyloguje się i opuści wszystkie społeczności.",
    escolherConfirmar: "Wybierz to urządzenie",
    protegidoEste: "To urządzenie. To ono dodaje nowe urządzenie, więc zostaje.",
    protegidoChave: "Ostatnie urządzenie główne konta. Zostaje.",
    renomear: "Zmień nazwę",
    renomearTitulo: "Zmień nazwę urządzenia",
    renomearCampo: "Nazwa",
    renomearPadrao: "Użyj nazwy domyślnej",
    renomearGuardar: "Zapisz",
    renomeado: "Urządzenie ma nową nazwę.",
    remover: "Usuń",
    substituido: (data: string): string => `Nowe urządzenie zajęło miejsce tego urządzenia ${data}.`,
    cheioTitulo: "To konto ma 4 urządzenia",
    cheioLead: "Aby dodać to urządzenie, jedno urządzenie musi się wylogować. Urządzenie, które się wyloguje, opuści wszystkie społeczności.",
    cheioConfirmar: "Wyloguj urządzenie i kontynuuj",
  },

  /* The names of the destinations. The boundary and its reason are written in
     the Portuguese, in `linguas/pt.ts`; the same holds here, with the same care
     the English terminology in `catalogo.test.ts` already has: the section is
     called Communities, the thing is still a channel, and "server" stays out. */
  /**
   * The short pairing code (1.3.26, mock-up `Emparelhar`): the NEW device shows
   * "K7P · 4QM" and its QR; the device with the account reads the QR or types
   * the code.
   */
  shortCode: {
    newTitle: "Zaloguj się za pomocą innego urządzenia",
    newLead: "Na urządzeniu, na którym masz konto, otwórz Ustawienia › Dodaj urządzenie.",
    orType: "lub wpisz kod",
    lasts: "Kod działa jednorazowo, przez 5 minut.",
    newCode: "Nowy kod",
    showCode: "Pokaż kod na tym urządzeniu",
    qrAlt: "Kod do zeskanowania aparatem urządzenia zalogowanego na konto",
    hostTitle: "Dodaj urządzenie",
    camera: "Aparat",
    typeLabel: "Lub wpisz kod",
    continue: "Dalej",
    invalid: "Wpisz 6 znaków kodu.",
  },
  rail: {
    profile: "Ja",
    chat: "Społeczności",
    social: "Tablica",
    people: "Znajomi",
    settings: "Ustawienia",
    explore: "Odkrywaj",
    /** The rail button of Explore, as label and tooltip (1.4.13, owner): its own button, named in full. */
    exploreCommunities: "Odkrywaj społeczności",
    marketplace: "Marketplace",
    support: "Wesprzyj Orwella na Ko-fi",
    menu: "Otwórz panel boczny",
    porAtender: (quantas: number): string => (quantas === 1 ? "1 do obsłużenia" : `${quantas} do obsłużenia`),
    /** A nudge not seen yet, in words, for the Friends button (`AvisosDoCarril`). */
    cotoveladaPorVer: (nome: string): string => `Szturchnięcie od ${nome}.`,
    /* The rail notices without a number (20/11/2026), said to whoever cannot
       see the shapes. Why each one exists is written in `linguas/pt.ts`. */
    porLer: "Nieprzeczytane wiadomości",
    chamada: "Trwa rozmowa",
    semLigacao: "Brak połączenia",
  },

  /* The phone layout (option B, 20/11/2026): four tabs at the bottom, and each
     conversation pushed over its list. Why each sentence exists is in `linguas/pt.ts`. */
  telemovel: {
    separadores: "Główne sekcje",
    comunidades: "Społeczności",
    mensagens: "Wiadomości",
    amigos: "Znajomi",
    explorar: "Odkrywaj",
    marketplace: "Marketplace",
    tu: "Ty",
    voltar: "Wróć",
    carril: "Twoje społeczności",
    novaComunidade: "Utwórz społeczność",
    perfil: "Twój profil",
    mural: "Tablica",
    definicoes: "Ustawienia",
    mensagensPorLer: (quantas: number): string =>
      `${quantas} ${plural(quantas, "nieprzeczytana rozmowa", "nieprzeczytane rozmowy", "nieprzeczytanych rozmów")}`,
  },


  sidebar: {
    /** A link's wait: only the device that made the link lets people in (12/2026). */
    aEsperaDeEntrada: "oczekiwanie na osobę, która utworzyła link",
    /** An accepted invite whose seat did not happen at once: the inviter's device gives it. */
    esperaPorQuemConvidou: (nome: string): string => `oczekiwanie, aż ${nome} będzie online`,
    aEntrarNoCanal: "dołączanie do społeczności",
    canalAEntrar: "Twoja społeczność",
    chegouOutroNome: "społeczność, która dotarła, ma inną nazwę",
    cancelar: "Anuluj",
    cancelarEspera: (nome: string): string => `Przestań czekać na ${nome}`,
    cancelarEsperaSemNome: "Przestań czekać",
    canalDoConvite: "Społeczność z zaproszenia",
    /**
     * The name of a community we are in while its name has not arrived (1.4.7).
     * The address is not a name: the list, the header and the call dock show this.
     */
    nomeDaComunidadeACarregar: "Wczytywanie nazwy społeczności…",
    esperaCancelada: "Oczekiwanie przerwane. Jeśli wejdziesz później, społeczność pojawi się tutaj.",
    headerProfile: "Ja",
    headerChat: "Społeczności",
    headerSocial: "Tablica",
    headerSettings: "Ustawienia",
    newPost: "Nowy post",
    createRoom: "Utwórz społeczność",
    newRoom: "Nowy pokój",
    criarSalaNaCategoria: "Utwórz pokój",
    criarSalaNaCategoriaRotulo: (categoria: string): string => `Utwórz pokój w ${categoria}`,
    editProfile: "Edytuj profil",
    noRoomsBefore: "Nie masz jeszcze żadnych społeczności. Utwórz ją przyciskiem ",
    noRoomsAfter: " obok.",
    /**
     * Why the "+" is grey when the account cannot create more channels
     * (1.3.26): the tooltip of the blocked button, on hover, focus and tap
     * (`BlockedButton`).
     */
    channelLimit: (quota: { maximo: number; contaNova: boolean }): string =>
      quota.contaNova ? "Twoje konto jest nowe. W ciągu pierwszych 3 dni możesz utworzyć 1 społeczność. Nadal możesz dołączać do społeczności przez link." : `Liczba utworzonych społeczności: ${quota.maximo}. Jedno konto nie może utworzyć więcej. Nadal możesz dołączać do społeczności przez link.`,
    /** Why "New room" is grey when the account cannot create more rooms (1.3.26). Same tooltip. */
    roomLimit: (quota: { max: number; newAccount?: boolean | undefined }): string =>
      quota.newAccount ? `Twoje konto jest nowe. Limit pokoi w pierwszych 3 dniach: ${quota.max}.` : `Liczba utworzonych pokoi: ${quota.max}. Jedno konto nie może utworzyć więcej.`,
    addFriend: "Dodaj znajomego",
    callPeople: (n: number): string => (n === 1 ? "1 osoba w rozmowie, czeka na towarzystwo" : `${n} ${plural(n, "osoba", "osoby", "osób")} w rozmowie`),
    /** The count and who they are. The whole reason is in the Portuguese sheet. */
    callWho: (frase: string, quem: string): string => `${frase}: ${quem}`,
    callingYou: (name: string): string => `${name} dzwoni do ciebie`,
    inCallWith: (outros: number): string =>
      outros === 0
        ? "W rozmowie: tylko ty"
        : `W rozmowie: ty i ${outros} ${plural(outros, "osoba", "inne osoby", "innych osób")}`,
    myProfile: "Twój profil",
    pickName: "Wybierz nazwę",
    audioGroup: "Dźwięk i mikrofon",
    accountGroup: "Powiadomienia i ustawienia",
    painelDeControlo: "Panel sterowania",
    abrirDefinicoes: "Otwórz ustawienia",
    statusPrompt: "Co u ciebie słychać?",
    unreadCount: (n: number): string => `${n} ${plural(n, "nieprzeczytana wiadomość", "nieprzeczytane wiadomości", "nieprzeczytanych wiadomości")}`,
    drawerLabel: "Społeczności",
    collapse: (nome: string): string => `Zwiń ${nome}`,
    expand: (nome: string): string => `Pokaż ${nome}`,
    hiddenRooms: (n: number): string => `${n} ${plural(n, "ukryty pokój", "ukryte pokoje", "ukrytych pokoi")}`,
    voiceCount: (n: number): string => `${n} ${plural(n, "osoba", "osoby", "osób")} w tym pokoju`,
    /** A voice room's state, in the row's accessible name (1.4.14): the dot's colour, in words. */
    vozLivre: "wolny",
    vozEmUso: (n: number): string => `w użyciu, ${n} ${plural(n, "osoba", "osoby", "osób")}`,
    categoryRestricted:
      "Widoczne tylko dla osób z wybranymi rolami. Inni członkowie nadal mogą to czytać.",
  },

  chat: {
    call: "Zadzwoń",
    video: "Wideo",
    membersToggle: "Członkowie",
    noRoom: "Brak otwartej społeczności",
    inCallOne: " jest w rozmowie",
    inCallMany: " są w rozmowie",
    joinCall: "Dołącz",
    /** An open voice room with no call in it (26/11/2026): voice rooms have no text. */
    voiceRoomNoText: "To jest pokój głosowy. Nie ma w nim tekstu.",
    voiceRoomJoin: "Dołącz do rozmowy",
    emptyTitle: "Zacznij od utworzenia społeczności",
    emptyBody:
      "Tylko członkowie społeczności mogą ją czytać. Serwer nie może jej odczytać.",
    emptyAction: "Utwórz społeczność",
    /* With Explore on the server (1.4.13): a newcomer with no community has two ways in. */
    emptyTitleExplore: "Znajdź lub utwórz społeczność",
    emptyBodyExplore: "Społeczności są prywatne. Założyciele mogą dodać swoją do Odkrywaj we Właściwościach.",
    emptyExplore: "Odkrywaj społeczności",
    /** Only when the official community really is listed in Explore: nothing lists it automatically. */
    emptyOficialNoExplorar: "Oficjalna społeczność Orwella jest w Odkrywaj.",
    copyText: "Skopiuj tekst",
    textCopied: "skopiowano tekst",
    /* Three states, three sentences. See the Portuguese note and
       `vazioDaConversa`: the middle one is the one that could not stay unsaid. */
    timelineEmpty: "Nikt tu jeszcze nic nie napisał.",
    timelineEmptyBody: "Napisz pierwszą wiadomość.",
    timelineEmptyLocked: "Rozmowa zacznie się po zaakceptowaniu prośby.",
    timelineKeptTitle: "Nic z tego pokoju nie jest tutaj przechowywane.",
    timelineKeptBody:
      "To urządzenie przechowuje tylko najnowsze wiadomości z każdej społeczności. Stare wiadomości z czasem znikają. Niczego nie usunięto.",
    timelineOlderTitle: "Są starsze wiadomości, które jeszcze nie zostały otwarte.",
    timelineOlderBody: "To urządzenie ma jeszcze historię z tej społeczności, której nie widać na ekranie.",
    composerPlaceholder: "Napisz wiadomość",
    send: "Wyślij",
    sending: "wysyłanie",
    sendFailed: "nie wysłano",
    aEsperaDeLigacao: "oczekiwanie na połączenie",
    aEsperaDeLigacaoNota: "oczekiwanie na połączenie. Pokaże godzinę wysłania.",
    /** A message written in a deaf room (1.3.25): it goes out when the room is received again. */
    aEsperaDaSala: "oczekiwanie na ten pokój",
    aEsperaDaSalaNota: "oczekiwanie, aż znów otrzymasz ten pokój. Pokaże godzinę wysłania.",
    discard: "Odrzuć",
    newMessages: "↓ Nowe wiadomości",
    loadOlder: "Wczytaj starsze",
    loadingOlder: "Wczytywanie starszych wiadomości…",
    inicioDoAparelho: "Brak starszych wiadomości na tym urządzeniu. Wiadomości sprzed dołączenia urządzenia nie da się tu odczytać.",
    joinPending: "Wysłano prośbę. Wejdziesz, gdy osoba, która utworzyła link, będzie online.",
    joined: (name: string): string => `Dołączono do ${name}`,
    joinedOpaco: "Dołączono do społeczności.",
    leaveTitle: "Opuścić tę społeczność?",
    leaveBody: "Nie zobaczysz już wiadomości w tej społeczności. Znikniesz z listy członków.",
    leaveOfflineTitle: "Nie udało się opuścić społeczności.",
    leaveOffline: "Możesz ją opuścić tylko na tym urządzeniu. Inni członkowie nadal widzą cię na liście, dopóki ktoś cię nie usunie.",
    leaveOnlyHereAction: "Opuść tylko na tym urządzeniu",
    left: "Opuszczono społeczność. Nie ma jej już na tym urządzeniu.",
    forgottenHere: "Społeczność usunięta z tego urządzenia. Inni członkowie nadal widzą cię na liście.",
    leaveOnlyHereTitle: "Opuścić tylko na tym urządzeniu?",
    leaveOnlyHere:
      "Społeczność zniknie tylko z tego urządzenia. Inni członkowie nadal będą widzieć cię na liście, dopóki ktoś cię nie usunie.",
    removeChannelTitle: (nome: string): string => `Usunąć "${nome}"?`,
    removeChannelConfirm:
      "Społeczność zniknie dla wszystkich członków. Nie można tego cofnąć. Aplikacja każdego członka usunie wiadomości społeczności, ale zmieniona aplikacja może je zachować.",
    removedChannel: (nome: string): string => `Usunięto "${nome}".`,
    /** The channel is catching up; a message waits for it (12/11/2026). */
    aPorEmDia: "Wczytywanie konwersacji…",
    typing: (nomes: string[]): string => {
      if (nomes.length === 1) return `${nomes[0] ?? ""} pisze…`
      if (nomes.length === 2) return `${nomes[0] ?? ""} i ${nomes[1] ?? ""} piszą…`
      if (nomes.length === 3) return `${nomes[0] ?? ""}, ${nomes[1] ?? ""} i ${nomes[2] ?? ""} piszą…`
      // More than three: no names and no count.
      return "Kilka osób pisze…"
    },
    unreadMark: "nieprzeczytane",
    unreadJump: (n: number): string => `${n} ${plural(n, "nieprzeczytana wiadomość", "nieprzeczytane wiadomości", "nieprzeczytanych wiadomości")}: przejdź tam`,
    /** The folded line in a room for messages from someone you blocked (20/11/2026). */
    bloqueadas: (n: number): string => (n === 1 ? "Wiadomość od zablokowanej osoby" : `${n} wiadomości od zablokowanej osoby`),
    /** Opens only the messages of that line, for this visit. */
    mostrarBloqueadas: "Pokaż",
    imageAdd: "Załącz obraz",
    imageDrop: (nome: string): string => `Usuń ${nome}`,
    imageCompressing: "kompresowanie…",
    imagesFull: (n: number): string => `Limit obrazów w jednej wiadomości: ${n}.`,
    messageTooLong: (n: number): string => `Wiadomość jest dłuższa niż ${n} znaków. Skróć ją lub podziel na dwie.`,
    /** The `@all` line in the mention list. */
    mencionarTodos: "Wszyscy w społeczności",
    fileAdd: "Załącz plik",
    fileDrop: (nome: string): string => `Usuń ${nome}`,
    filesFull: (n: number): string => `Limit plików w jednej wiadomości: ${n}.`,
    fileTooBig: (nome: string, limite: string): string =>
      `${nome} nie mieści się w tej wiadomości. Maksimum to ${limite}. Jeśli dołączono obrazy lub tekst, maksimum jest mniejsze.`,
    fileNoRoom: "Ta wiadomość nie przyjmie nic więcej. Wyślij to, co masz, a plik załącz do następnej.",
    fileUnreadable: "Nie udało się odczytać pliku na tym urządzeniu.",
    fileReading: "odczytywanie…",
    fileDownload: "Zapisz",
    fileDownloadOf: (nome: string): string => `Zapisz ${nome}`,
    fileBroken: "ten załącznik jest uszkodzony i nie można go zapisać",
    linkPreviewAsk: "Podgląd",
    linkPreviewDrop: "Nie pokazuj podglądu tego linku",
    buzz: "Szturchnij",
    moreActions: "Załącz lub szturchnij",
    editedMark: "(edytowano)",
    editada: "edytowano",
    editadaAs: (hora: string): string => `edytowano o ${hora}`,
    messageEdit: "Edytuj",
    messageEditLabel: "Co chcesz powiedzieć",
    messageEditHintEsc: "Esc, aby",
    messageEditCancel: "anulować",
    messageEditHintEnter: "Enter, aby",
    messageEditSaveVerb: "zapisać",
    messageDelete: "Usuń",
    messageMore: "Więcej działań dla tej wiadomości",
    messageDeleteTitle: "Usunąć tę wiadomość?",
    messageDeleteConfirm: "Wiadomość zniknie z rozmowy. Usunięcie nie cofa tego, co inni już przeczytali.",
    messageModerate: "Usuń",
    messageModerateTitle: (nome: string): string => `Usunąć wiadomość użytkownika ${nome}?`,
    messageModerateConfirm: "Aplikacje członków ukryją wiadomość. Osoby, które już ją przeczytały, zdążyły ją zobaczyć.",
    messageModerated: "Wiadomość usunięta przez moderację",
    porActualizar: "Tę wiadomość wysłała nowsza wersja Orwella. Ta wersja nie może jej pokazać. Zaktualizuj Orwella, aby zobaczyć następne.",
    messagePin: "Przypnij do pokoju",
    messageUnpin: "Odepnij",
    pinnedTitle: "Przypięte",
    pinnedToggle: "Zobacz, co jest przypięte w tym pokoju",
    pinnedNote:
      "Przypięta wiadomość pozostaje widoczna, dopóki ktoś jej nie odepnie lub nie usunie.",
    /* Two sentences for one emptiness: see the Portuguese note. Whoever cannot
       pin is not told about a door that is not there for them. */
    pinnedEmpty: "Brak przypiętych elementów w tym pokoju.",
    pinnedEmptyCanPin: 'Brak przypiętych elementów w tym pokoju. Otwórz menu wiadomości i wybierz "Przypnij do pokoju".',
    pinnedBy: (nome: string): string => `przypięte przez ${nome}`,
    pinnedNoText: "(brak tekstu)",
    pinnedDone: "Przypięto wiadomość w tym pokoju.",
    pinnedUndone: "Odpięto wiadomość.",
    pinnedMark: "Przypięte w tym pokoju",
    /* The bar at the top of the room (fixadas-topo): the newest pin, and the way to the others. */
    pinnedBarRegion: "Przypięte wiadomości na górze pokoju",
    pinnedBarLabel: "Przypięta wiadomość",
    pinnedBarCount: (posicao: number, total: number): string => `${posicao} z ${total}`,
    pinnedBarOpen: "Przejdź do przypiętej wiadomości",
    pinnedBarPrevious: "Poprzednia przypięta wiadomość",
    pinnedBarNext: "Następna przypięta wiadomość",
    pinnedBarHide: "Ukryj ten pasek w tym pokoju",
    pinnedBarShow: "Pokaż na górze pokoju",
    pinnedBarNotHere: "Ta wiadomość nie znajduje się na tym urządzeniu. Przeczytaj przypiętą kopię na liście.",
    buzzTitle: "Potrząsa ekranem drugiej osoby wraz z dźwiękiem.",
    buzzCounting: (segundos: number): string => `${segundos} s`,
    buzzWait: (segundos: number): string =>
      `Kolejne szturchnięcie wyślesz za ${segundos} ${plural(segundos, "sekundę", "sekundy", "sekund")}`,
    searchToggle: "Przeszukaj tę konwersację",
    searchPlaceholder: "Szukaj",
    searchClear: "Wyczyść",
    searchHint: "Wpisz tekst, aby wyszukać wiadomości w tej społeczności.",
    searchEmpty: (termo: string): string => `Nic nie znaleziono dla "${termo}".`,
    searchCount: (n: number): string => `Znaleziono ${n} ${plural(n, "wiadomość", "wiadomości", "wiadomości")}`,
    searchMore: (mostradas: number, total: number): string =>
      `Wyświetlono najnowsze: ${mostradas} z ${total}. Wpisz więcej znaków, aby zawęzić wyniki.`,
    searchScanned: (n: number): string =>
      `Przeszukano ${n} ${plural(n, "wiadomość przechowywaną", "wiadomości przechowywane", "wiadomości przechowywanych")} na tym urządzeniu.`,
    searchCeiling:
      "Wyszukiwarka znajdzie jedynie wiadomości przechowywane na tym urządzeniu.",
    searchInRoom: (sala: string): string => `w ${sala}`,
    searchJump: "Przejdź do wiadomości",
    searchReading: "odczytywanie…",
  },

  oficial: {
    selo: "oficjalna",
    seloTitle:
      "Wspólna społeczność tego serwera. Każde konto może dołączyć bez zaproszenia. Tylko serwer może nadać tę pieczęć.",
    apresentacaoTitle: "Witaj w Orwellu.",
    apresentacaoBody: "To wspólna społeczność serwera. Wszystkie konta mogą ją czytać.",
    apresentacaoFechar: "Zamknij",
  },

  novidades: {
    titulo: "Dziennik zmian",
    soLeitura: "Ten pokój jest tylko do odczytu. Pokazuje informacje o zmianach w każdej wersji.",
  },

  /* The "Join us" room of the official community (1.4.13). The page itself is in English only, as approved; so is its name. */
  vagas: {
    titulo: "Join us",
    soLeitura: "Ten pokój jest tylko do odczytu. Pokazuje role dla wolontariuszy. Aby się zgłosić, napisz do nas e-mailem.",
  },

  embaixador: {
    selo: "Ambasador Orwella",
  },

  nomeCurto: {
    contador: (n: number, max: number): string => `${n}/${max}`,
    contadorRotulo: (n: number, max: number): string => `${n} z ${max} znaków`,
    maximo: (max: number): string => `Maksymalnie ${max} znaków.`,
  },

  members: {
    count: (n: number): string => `${n} ${plural(n, "osoba", "osoby", "osób")}`,
    drawerLabel: "Osoby",
    groupOnline: "Online",
    groupOffline: "Offline",
    groupHeading: (titulo: string, n: number): string => `${titulo} · ${n}`,
    // A big channel shows only who is online (12/11/2026). This line opens the rest.
    maisPessoas: (n: number): string => `+${n} ${plural(n, "osoba", "osoby", "osób")} na tym serwerze`,
    esconderMaisPessoas: "Ukryj osoby offline",
    loading: "Ładowanie…",
    empty: "Nikogo jeszcze tu nie ma.",
    inviteSomeone: "Zaproś…",
    openChannel: "Wspólna społeczność. Każde konto na tym serwerze może dołączyć bez zaproszenia i czytać.",
    /** The quiet note in the header of the Orwell common room (1.4.1): its text rooms are not end-to-end encrypted. */
    publicCommunity: "Ta społeczność jest publiczna.",
    verifyHint: (name: string): string => `Zweryfikuj bezpieczeństwo z ${name}`,
    /* The column while a channel's history syncs (21/11/2026). Approved text. */
    syncingTitle: "Trwa synchronizacja",
    /** Calendar days since this device was last online with this account. Never said for 0. */
    syncingAway: (days: number): string =>
      (days === 1 ? "Brak logowania od 1 dnia" : `Brak logowania od ${days} dni`),
  },

  roles: {
    title: "Role",
    accessOnly: "Tylko dostęp do społeczności.",
    cryptographic: (list: string): string => `Zawsze obowiązuje: ${list}.`,
    irreversible: (list: string): string => `Trwałe: ${list}.`,
    convention: (list: string): string => `Zasada aplikacji: ${list}.`,
    note: "Wyrzucona osoba nie może już czytać tej społeczności. Pozostałe zasady zależą od aplikacji każdej osoby.",
    noteFinal:
      "Zakończenie społeczności jest nieodwracalne. Aplikacja każdego członka usunie wiadomości społeczności, ale zmieniona aplikacja może je zachować.",
    assignElsewhere: "Aby nadać komuś rolę, zrób to w profilu tej osoby.",
    add: "Nowa rola",
    nameLabel: "Nazwa roli",
    namePlaceholder: "Moderator",
    sealedGroup: "Zawsze obowiązuje",
    irreversibleGroup: "Trwałe",
    conventionGroup: "Zasady aplikacji",
    sealedNote: "Wyrzucona osoba nie może już czytać społeczności.",
    irreversibleNote: "Nie można tego cofnąć.",
    conventionNote: "Aplikacja Orwell stosuje te zasady. Zmieniona aplikacja może je ignorować.",
    create: "Utwórz rolę",
    edit: "Edytuj",
    editTitle: (role: string): string => `Edytuj rolę ${role}`,
    rename: "Zmień nazwę",
    renameTitle: (role: string): string => `Zmień nazwę roli ${role}`,
    renameLabel: (role: string): string => `Nowa nazwa roli ${role}`,
    save: "Zapisz",
    deleteLabel: "Usuń",
    deleteTitle: (role: string): string => `Usuń rolę ${role}`,
    /** The question before a role goes (L-8, 1.4.20). `n` is undefined when the member list is not here. */
    deleteQuestion: (role: string): string => `Usunąć rolę ${role}?`,
    deleteBody: (n?: number): string =>
      n === undefined
        ? "Osoby z tą rolą stracą to, na co ona pozwala. Tego nie można cofnąć."
        : n === 0
          ? "Nikt nie ma tej roli. Tego nie można cofnąć."
          : `${n} ${plural(n, "osoba ma tę rolę i straci", "osoby mają tę rolę i stracą", "osób ma tę rolę i straci")} to, na co ona pozwala. Tego nie można cofnąć.`,
    deleteNote: "Osoby, które mają tę rolę, stracą jej uprawnienia. Nikt nie zostanie wyrzucony.",
    founderRow: "Założyciel",
    founderNameLabel: "Nazwa roli Założyciel",
    founderNote: 'Tylko ty możesz to zmienić. Rola zachowuje wszystkie uprawnienia i zostaje pierwsza. Bez nazwy nazywa się "Założyciel".',
    alwaysFirst: "Zawsze pierwsza",
    alwaysLast: "Zawsze ostatnia",
    lockedTitle: "To miejsce się nie zmienia.",
    keyboardHint: "Na klawiaturze zaznacz rolę i naciśnij Alt+↑ lub Alt+↓.",
    manageBelow: "Rola może zarządzać tylko rolami poniżej niej.",
    reorder: "Zmień kolejność",
    reorderDone: "Gotowe",
    reorderHint: "Przesuń rolę w górę lub w dół. Rola może zarządzać tylko rolami poniżej niej.",
    autoSave: "Zmiany zapisują się same. Członkowie widzą je od razu.",
    closeRole: "Wróć do ról",
    positionOf: (lugar: number, total: number): string => `Miejsce ${lugar} z ${total}`,
    positionLabel: "Miejsce roli",
    moveUp: "Przesuń w górę",
    moveDown: "Przesuń w dół",
    founderPositionFixed: "Rola Założyciel jest zawsze pierwsza. Jej miejsce się nie zmienia.",
    adminPositionFixed: "Rola administratora jest zawsze zaraz po roli Założyciel. Jej miejsce się nie zmienia.",
    founderPowersFixed: "Rola Założyciel ma zawsze wszystkie uprawnienia. Jej uprawnienia się nie zmieniają.",
    founderMembers: "Tę rolę ma tylko założyciel społeczności. Nie można jej dać innej osobie.",
    hexLabel: "Własny kolor (kod hex)",
    hexUse: "Użyj tego koloru",
    hexInvalid: "Wpisz kod hex z sześcioma cyframi, np. #3366cc.",
    contrastRatios: (escuro: number, claro: number): string =>
      `Kontrast: ${Number(escuro).toFixed(1).replace(".", ",")}:1 w ciemnym motywie, ${Number(claro).toFixed(1).replace(".", ",")}:1 w jasnym motywie.`,
    contrastBoth: "Spełnia AA (4,5:1) w obu motywach.",
    contrastDarkOnly: "Spełnia AA (4,5:1) tylko w ciemnym motywie. W jasnym motywie niektóre osoby nie mogą tego przeczytać.",
    contrastLightOnly: "Spełnia AA (4,5:1) tylko w jasnym motywie. W ciemnym motywie niektóre osoby nie mogą tego przeczytać.",
    contrastNone: "Nie spełnia AA (4,5:1) w żadnym motywie. Wybierz inny kolor.",
    iconLabel: "Ikona roli",
    iconNone: "Bez ikony",
    iconEmoji: "Wybierz emoji",
    iconImage: "Prześlij obraz",
    iconRemove: "Usuń ikonę",
    iconImageNote: "To urządzenie zmniejsza obraz do 64 na 64 piksele i usuwa jego metadane przed wysłaniem.",
    iconError: "Ten obraz nie może być ikoną. Wybierz inny obraz.",
    hoistLabel: "Pokazuj członków tej roli osobno od członków online",
    hoistNote: "Gdy to jest wyłączone, członkowie tej roli są widoczni w grupie Online.",
    mentionableLabel: "Pozwól każdemu oznaczać tę rolę przez @",
    mentionableNote: "Osoby, które mogą oznaczać wszystkich, zawsze mogą oznaczyć tę rolę.",
    powers: {
      expulsar: "wyrzucanie",
      convidar: "zapraszanie",
      renomear: "zmiana nazwy",
      mover: "przenoszenie",
      eliminar: "zakończenie społeczności",
      fixar: "przypinanie wiadomości",
      atender: "obsługa ticketów",
      moderar: "moderowanie",
      gerircargos: "zarządzanie rolami",
      gerirsalas: "zarządzanie pokojami",
      escrever: "pisanie",
      anexar: "załączanie plików",
      reagir: "dodawanie reakcji",
      mencionartodos: "wzmiankowanie wszystkich i ról",
      mencionavel: "każdy może wzmiankować tę rolę",
      ligar: "dołączanie do pokoi głosowych",
      falar: "mówienie",
      video: "włączanie kamery",
      ecra: "udostępnianie ekranu",
      transmitir: "udostępnianie ekranu",
      votacoes: "tworzenie ankiet",
      musica: "włączanie muzyki",
      silenciarvoz: "wyciszanie mikrofonów",
      ensurdecer: "wyłączanie dźwięku",
      desligar: "rozłączanie z rozmowy",
      prioridade: "pierwszeństwo w rozmowie głosowej",
      banir: "banowanie",
      silenciar: "nakładanie przerw",
      gerireventos: "zarządzanie wydarzeniami",
      gerirregras: "zarządzanie zasadami",
      gerirconvites: "zarządzanie zaproszeniami",
      verregisto: "dostęp do dziennika zdarzeń",
      apelidos: "zmiana pseudonimów",
    },
    colourLabel: "Kolor",
    colourNone: "Brak koloru",
    colourNoneTitle: "Brak koloru. Rola używa koloru aplikacji.",
    colourTitle: (cor: string): string => `Kolor: ${cor}`,
    colourNames: {
      rosa: "Różowy",
      coral: "Koralowy",
      ambar: "Bursztynowy",
      lima: "Limonkowy",
      menta: "Miętowy",
      turquesa: "Turkusowy",
      ceu: "Błękitny",
      lilas: "Liliowy",
      vermelho: "Czerwony",
      laranja: "Pomarańczowy",
      amarelo: "Żółty",
      verde: "Zielony",
      esmeralda: "Szmaragdowy",
      azul: "Niebieski",
      violeta: "Fioletowy",
      fucsia: "Fuksja",
    },
  },

  memberRoles: {
    title: (channel: string): string => `Role w społeczności ${channel}`,
    has: (n: number): string => `Ma ${n} ${plural(n, "rolę", "role", "ról")}`,
    available: "Można nadać",
    none: "Brak ról w tej społeczności.",
    founder: "Założyciel tej społeczności.",
    founderNamed: (role: string): string => `${role}. Osoba, która założyła tę społeczność.`,
    admin: "Administrator społeczności.",
    noneDeclared: "Ta społeczność nie ma jeszcze ról. Utwórz je we właściwościach społeczności.",
    founderLocked:
      "Nie możesz zmienić ról założyciela społeczności.",
  },

  cargosEPermissoes: {
    titulo: "Role i uprawnienia",
    ordemTitulo: "Kolejność ról",
    ordemNota: "Rola na górze zarządza rolami pod nią.",
    ordemComoMudar: "Przenieś rolę lub użyj strzałek, aby zmienić kolejność.",
    posicaoNova: (cargo: string, lugar: number, total: number): string => `"${cargo}" jest teraz na miejscu ${lugar} z ${total}.`,
    ordemFixa: "Administracja zawsze jest na samej górze. Tę kolejność widzą wszyscy w społeczności.",
    fundador: "Osoba, która założyła społeczność, stoi ponad wszystkimi rolami.",
    subir: (cargo: string): string => `Przenieś rolę ${cargo} do góry`,
    descer: (cargo: string): string => `Przenieś rolę ${cargo} w dół`,
    arrastar: (cargo: string): string => `Przeciągnij rolę ${cargo}`,
    abrir: (cargo: string): string => `Otwórz ustawienia roli ${cargo}`,
    novo: "Nowa rola",
    novoNome: "Nazwa nowej roli",
    criar: "Utwórz",
    nome: (cargo: string): string => `Nazwa roli ${cargo}`,
    cor: (cargo: string): string => `Kolor roli ${cargo}`,
    semCor: "Brak koloru",
    apagar: (cargo: string): string => `Usuń rolę ${cargo}`,
    permissoesDe: (cargo: string): string => `Uprawnienia roli ${cargo}`,
    bloqueado: "Nie możesz zmienić tej roli. Jest na twoim poziomie lub wyżej.",
    semPoder: "Nie masz tego uprawnienia, więc nie możesz go nadać.",
    implicada: (de: string): string => `Wynika z "${de}".`,
    todosTitulo: "Wszyscy",
    todosNota: "To, co mogą robić wszystkie osoby w społeczności, z rolą lub bez.",
    natureza: {
      cifra: "Zapewnia to szyfrowanie.",
      semVolta: "Zasada aplikacji. Nie możesz tego cofnąć.",
      combinado: "Zasada aplikacji. Zmieniona wersja aplikacji może to zignorować.",
    },
    sobreposicoesTitulo: "Uprawnienia w pokojach",
    sobreposicoesNota:
      "Pokój lub kategoria mogą dodać lub usunąć uprawnienie dla roli. To zasada aplikacji: pokój nie ma własnego klucza, a osoby w społeczności mogą czytać wszystkie pokoje.",
    lugar: "Pokój lub kategoria",
    categoria: (nome: string): string => `Kategoria ${nome}`,
    sala: (nome: string): string => `Pokój ${nome}`,
    todos: "Wszyscy",
    estado: { herda: "Dziedzicz", da: "Nadaj", tira: "Usuń" },
    estadoDe: (poder: string, cargo: string, lugar: string): string => `${poder} dla ${cargo} w ${lugar}`,
    semLugares: "Ta społeczność nie ma jeszcze pokoi.",
    semPermissaoNoLugar: "Nie masz uprawnień, aby wprowadzać tu zmiany.",
    delegacaoDesligada: "Teraz tylko założyciel i administracja zmieniają role. Ktoś w społeczności ma starą wersję aplikacji.",
  },

  cargos: {
    listLabel: "Role społeczności",
    tabsLabel: "Elementy roli",
    tabAppearance: "Wygląd",
    tabPermissions: "Uprawnienia",
    tabMembers: "Członkowie",
    back: "Wszystkie role",
    open: "Zobacz",
    openTitle: (role: string): string => `Zobacz rolę ${role}`,
    adminName: "Administrator",
    adminReadOnly: "Ta rola powstała razem ze społecznością. Zawsze ma wszystkie uprawnienia i nie można jej usunąć.",
    adminAppearance: "Możesz zmienić nazwę i kolor tej roli. Uprawnienia się nie zmienią.",
    adminWarning: "Ta rola ma wszystkie uprawnienia. Aby nadać tylko część, utwórz nową rolę i wybierz uprawnienia.",
    previewLabel: "Podgląd",
    previewNote: "Tak wygląda rola na liście członków.",
    previewPerson: "Ana",
    groups: {
      gerir: "Zarządzanie społecznością",
      membros: "Członkowie",
      mensagens: "Wiadomości",
      voz: "Głos",
      outras: "Inne",
    },
    powerHelp: {
      expulsar: "Usuwanie osoby ze społeczności. Ta osoba nie może czytać nowych wiadomości.",
      convidar: "Zapraszanie nowych osób do społeczności.",
      renomear: "Zmiana nazwy społeczności i układanie pokoi oraz kategorii.",
      mover: "Przenoszenie osoby z jednego pokoju głosowego do innego.",
      eliminar: "Zakończenie społeczności dla wszystkich członków. Nie można tego cofnąć.",
      fixar: "Przypinanie i odpinanie wiadomości na górze pokoju.",
      atender: "Przejmowanie ticketów, zmiana ich statusu i zamykanie ich.",
      moderar: "Usuwanie wiadomości innych osób, usuwanie zamkniętych ticketów i zmiana pseudonimów.",
      gerircargos: "Tworzenie, edytowanie i nadawanie ról poniżej własnej. Nie można nadać uprawnień większych niż obecnie posiadana rola.",
      gerirsalas: "Tworzenie i dostosowywanie pokoi, kategorii i ich uprawnień.",
      escrever: "Wysyłanie wiadomości w pokojach.",
      anexar: "Załączanie plików do wiadomości.",
      reagir: "Reagowanie na wiadomości.",
      mencionartodos: "Pisanie @all, aby wzmiankować wszystkich w społeczności, oraz wzmiankowanie dowolnej roli. W wyciszonym pokoju @all nie wysyła powiadomień.",
      mencionavel: "Każdy może napisać @ i nazwę tej roli, aby powiadomić osoby, które ją mają.",
      ligar: "Dołączanie do pokoi głosowych.",
      falar: "Mówienie w pokoju głosowym.",
      video: "Włączanie kamery w pokoju głosowym.",
      ecra: "Udostępnianie ekranu w pokoju głosowym.",
      transmitir: "Udostępnianie ekranu w pokoju głosowym. Administratorzy zawsze mają to uprawnienie. Rola Wszyscy nie ma go domyślnie.",
      votacoes: "Tworzenie ankiet w pokojach społeczności. Administratorzy zawsze mają to uprawnienie. Żadna inna rola nie ma go domyślnie.",
      musica: "Odtwarzanie muzyki w pokoju głosowym.",
      silenciarvoz: "Wyciszanie mikrofonu innej osoby w pokoju głosowym.",
      ensurdecer: "Wyłączanie dźwięku innym użytkownikom w pokoju głosowym.",
      desligar: "Rozłączanie innych użytkowników z pokoju głosowego.",
      prioridade: "Pierwszeństwo głosu przed innymi osobami w rozmowie głosowej.",
      banir: "Usuwanie osoby ze społeczności i blokowanie jej powrotu.",
      silenciar: "Czasowe blokowanie osobie możliwości pisania w społeczności.",
      gerireventos: "Tworzenie i edytowanie wydarzeń społeczności.",
      gerirregras: "Tworzenie i edytowanie automatycznych zasad społeczności.",
      gerirconvites: "Przeglądanie, wstrzymywanie i usuwanie zaproszeń do społeczności.",
      verregisto: "Przeglądanie dziennika działań ról.",
      apelidos: "Zmienianie pseudonimów innych osób w tej społeczności.",
    },
    membersCount: (n: number): string => `${n} ${plural(n, "członek", "członków", "członków")}`,
    membersNone: "Nikt nie ma tej roli.",
    addMembers: "Dodaj członków",
    addMember: "Dodaj",
    addMemberTitle: (name: string): string => `Nadaj tę rolę użytkownikowi ${name}`,
    removeMember: "Usuń",
    removeMemberTitle: (name: string): string => `Odbierz tę rolę użytkownikowi ${name}`,
    candidatesNone: "Wszyscy członkowie mają już tę rolę.",
    doneAdding: "Gotowe",
    membersElsewhere: "Aby nadać lub usunąć użytkownikowi tę rolę, otwórz profil tej osoby na liście członków.",
    membersNew: "Najpierw utwórz rolę. Potem możesz ją nadać innym członkom.",
    membersAdmin: "Administratora wyznaczasz i odwołujesz w menu tej osoby.",
  },

  verify: {
    title: "Zweryfikuj bezpieczeństwo",
    note: "Porównaj ten numer z inną osobą głosem lub osobiście. Jeśli się zgadza, połączenie jest bezpieczne.",
    unavailable: "Nie można teraz zweryfikować tej osoby.",
  },

  call: {
    noutroAparelhoTitulo: "Dołączyć do rozmowy tutaj?",
    noutroAparelhoPergunta: (aparelho: string | null): string =>
      aparelho ? `Jesteś w rozmowie na urządzeniu ${aparelho}. Dołączyć tutaj i wyjść tam?` : "Jesteś w rozmowie na innym urządzeniu. Dołączyć tutaj i wyjść tam?",
    noutroAparelhoEntrar: "Dołącz tutaj",
    semTransmitir: "Ekran mogą tu udostępniać tylko niektóre role. Poproś administratora społeczności o to uprawnienie.",
    /** A timed-out member in voice (1.4.11): the microphone, camera and screen stay off. */
    silenciadoAte: (hora: string): string => `Masz przerwę do ${hora}. Mikrofon, kamera i ekran pozostają wyłączone.`,
    waiting: "oczekiwanie, aż ktoś dołączy",
    people: (n: number): string => `${n} ${plural(n, "osoba", "osoby", "osób")}`,
    micOn: "Włącz mikrofon",
    micOff: "Wyłącz mikrofon",
    cameraOn: "Włącz kamerę",
    cameraOff: "Wyłącz kamerę",
    soundOn: "Włącz dźwięk",
    soundOff: "Wyłącz dźwięk",
    shareScreen: "Udostępnij ekran",
    stopScreen: "Zakończ udostępnianie",
    screenAria: (sharing: boolean): string => (sharing ? "Udostępniasz ekran. Zakończ udostępnianie ekranu." : "Udostępnij ekran."),
    shareScreenBySfu: "Ta rozmowa obsługuje tylko dźwięk.",
    shareScreenByPeople: (limite: number, _porServidor = false): string =>
      `Gdy w rozmowie jest więcej niż ${limite} ${plural(limite, "osoba", "osoby", "osób")}, nie możesz udostępniać ekranu.`,
    sharingOf: (name: string): string => `${name} udostępnia swój ekran`,
    screenOf: (name: string): string => `Ekran użytkownika ${name}`,
    screenSelf: "Twój ekran",
    aPartilhar: "Udostępniasz teraz swój ekran",
    presentesNoPalco: "Kto jest w rozmowie",
    presenteCalado: "Mikrofon wyłączony",
    presenteSemSom: "Dźwięk wyłączony",
    pararPartilha: "Zakończ",
    screenSoundVolume: "Głośność udostępnianego ekranu",
    ecraInteiro: "Tryb pełnoekranowy",
    sairDoEcraInteiro: "Wyłącz tryb pełnoekranowy",
    screenSoundSharing: "Udostępniasz dźwięk systemu",
    screenSoundMutedSelf: "Dźwięk systemu jest wyciszony",
    screenSoundMute: "Wycisz dźwięk ekranu",
    screenSoundUnmute: "Włącz dźwięk ekranu",
    /* The invite being viewed, and who is viewing. The whole reason is in the
       Portuguese sheet: someone's screen is now seen by choice. */
    screenWatch: "Oglądaj",
    screenStopWatching: "Zakończ oglądanie",
    screenWatchAria: (name: string): string => `Oglądaj ekran użytkownika ${name}`,
    screenStopWatchingAria: (name: string): string => `Zakończ oglądanie ekranu użytkownika ${name}`,
    screenViewers: (n: number): string =>
      (n === 0 ? "Nikt nie ogląda" : `${n} ${plural(n, "osoba ogląda", "osoby oglądają", "osób ogląda")}`),
    aoVivo: "NA ŻYWO",
    verATransmissao: "Oglądaj transmisję",
    verATransmissaoDe: (name: string): string => `Oglądaj transmisję użytkownika ${name}`,
    micAria: (muted: boolean): string =>
      muted ? "Mikrofon wyciszony. Włącz mikrofon." : "Mikrofon jest włączony. Wyłącz mikrofon.",
    soundAria: (off: boolean): string => (off ? "Dźwięk jest wyłączony. Włącz dźwięk." : "Dźwięk jest włączony. Wyłącz dźwięk."),
    micBySound: "Mikrofon jest wyciszony, ponieważ dźwięk jest wyłączony",
    videoLimitado: (razao: "bandwidth" | "cpu", _altura: number): string =>
      razao === "bandwidth" ? "obraz zmniejszony: powolna sieć" : "obraz zmniejszony: powolne urządzenie",
    micOptions: "Opcje mikrofonu",
    soundOptions: "Opcje dźwięku",
    inputDeviceDefault: "Wybór systemu",
    inputDevicesLocked:
      "Mikrofony pojawią się z nazwy dopiero po jednorazowym przyznaniu dostępu do mikrofonu.",
    inputDevicesNone: "Nie znaleziono mikrofonu.",
    inputDevicePick: "Wybierz mikrofon…",
    inputVolume: "Głośność wejściowa…",
    notificationVolume: "Głośność powiadomień…",
    audioSettings: "Ustawienia dźwięku…",
    leave: "Rozłącz",
    self: "ty",
    selfFallback: "Ty",
    connected: "połączono",
    connecting: "łączenie…",
    naChamadaSemSom: "w rozmowie, brak dźwięku",
    semSomHaMuito: "w rozmowie, ale nie dociera do nas żaden dźwięk",
    semAnuncio: "słucha, bez zgłoszenia",
    semLigacao: "nie udało się połączyć z tą osobą",
    silenced: "wyciszony przez ciebie",
    micOffOf: (name: string): string => `Osoba ${name} wyciszyła swój mikrofon`,
    silencedByYouOf: (name: string): string => `Wyciszono osobę ${name}: po twojej stronie jej głośność wynosi zero`,
    soundOffOf: (name: string): string => `${name} ma wyłączony dźwięk`,
    volumeOf: (label: string): string => `Głośność: ${label}`,
    menuSection: "W tej rozmowie",
    menuSilence: "Wycisz dla mnie",
    menuUnsilence: "Włącz dźwięk ponownie",
    menuVolume: "Głośność",
    menuVolumeValor: (pct: number): string => `${pct} %`,
    menuVolumeRepor: "Przywróć domyślną głośność, 100 %",
    personMenu: (label: string): string => `Więcej opcji: ${label}`,
    avisoCaminhosDiferentesDe: (nome: string): string => `Ty i ${nome} nie możecie się wzajemnie usłyszeć. Wyjdźcie z rozmowy i dołączcie ponownie.`,
    avisoCaminhosDiferentes:
      "Jedna osoba w rozmowie nie może cię usłyszeć. Wyjdźcie z rozmowy i dołączcie ponownie.",
    avisoEntradaFalhou:
      "Rozmowa się nie rozpoczęła. Spróbuj ponownie. Jeśli znów się nie uda, skopiuj dziennik w Ustawieniach, w sekcji Diagnostyka.",
    avisoARelegar: "Utracono połączenie. Ponowne łączenie…",
    avisoPresencaCaducouDe: (nome: string): string => `Osoba ${nome} straciła połączenie i opuściła rozmowę.`,
    avisoPresencaCaducou: "Jedna osoba utraciła połączenie i opuściła rozmowę.",
    avisoFechar: "Odrzuć ostrzeżenie",
    vistaAria: (sala: string): string => `Rozmowa w pokoju ${sala}`,
    pessoasNaChamada: "Uczestnicy rozmowy",
    controlos: "Zarządzaj rozmową",
    soPalco: "Pokaż tylko scenę",
    focoAria: (nome: string): string => `${nome}, w centrum uwagi`,
    /** The action on the notice of an incoming call in a direct conversation (21/11/2026): stops the ring on this device. */
    declineRing: "Odrzuć",
  },

  ecra: {
    escolherTitulo: "Wybierz, co chcesz udostępnić",
    escolherLead: "Osoby w rozmowie widzą to, dopóki nie zakończysz udostępniania.",
    ecras: "Ekrany",
    janelas: "Okna",
    ecraInteiroNota: "Cały ekran pokazuje wszystko, co się na nim pojawi, także powiadomienia systemowe.",
    semNome: "Okno bez nazwy",
    aCarregar: "Szukanie elementów do udostępnienia…",
    vazio: "Nie ma teraz nic do udostępnienia.",
    escolherAria: (nome: string): string => `Udostępnij ${nome}`,
    escolherSomTitulo: "Skąd pochodzi dźwięk",
    escolherSomLead: "Inni słyszą dźwięk, ale nie widzą okna.",
    escolherSomAria: (nome: string): string => `Udostępnij dźwięk: ${nome}`,
    somDoSistemaNota:
      'Dźwięk systemu jest udostępniany razem z ekranem. Obejmuje też głos z rozmowy, więc inni mogą słyszeć siebie z opóźnieniem. Aby go wyciszyć, naciśnij "Wycisz dźwięk ekranu" w rozmowie.',
    permissaoTitulo: "macOS nie pozwala na nagrywanie ekranu",
    permissaoCorpo:
      "Otwórz Ustawienia systemowe macOS, Prywatność i ochrona, Nagrywanie ekranu i włącz Orwell. Bez tego nie udostępnisz ekranu.",
    permissaoReiniciar:
      "Następnie wyjdź z Orwella i otwórz go ponownie.",
    permissaoAbrir: "Otwórz ustawienia",
  },

  social: {
    title: "Posty",
    placeholder: "Napisz post. Tylko znajomi mogą go zobaczyć.",
    titlePlaceholder: "Tytuł",
    imagesFull: (n: number): string => `Limit obrazów w jednym poście: ${n}.`,
    imagesNoRoom: "W tym poście nie zmieści się już więcej obrazów. Opublikuj to, co masz, a obraz dodaj w kolejnym poście.",
    fileAdd: "Załącz plik",
    fileDrop: (nome: string): string => `Usuń ${nome}`,
    filesFull: (n: number): string => `Limit plików w jednym poście: ${n}.`,
    fileTooBig: (nome: string, limite: string): string =>
      `${nome} nie mieści się w poście. Maksimum to ${limite}. Jeśli dołączono już obrazy lub tekst, maksimum jest mniejsze.`,
    fileNoRoom: "W tym poście nie zmieści się nic więcej. Opublikuj to, co masz, a plik dodaj w kolejnym poście.",
    fileUnreadable: "Nie udało się przeczytać pliku na tym urządzeniu.",
    attachVideo: "Załącz wideo",
    recordVideo: "Nagraj wideo",
    videoOnlyOne: "Post może zawierać tylko jedno wideo. Usuń wideo z wersji roboczej, aby wybrać inne.",
    videoReading: "Wczytywanie wideo…",
    videoDrop: (nome: string): string => `Usuń ${nome}`,
    videoSending: (feitas: number, de: number): string => `Wysyłanie wideo: część ${feitas} z ${de}.`,
    videoSendCancel: "Anuluj wysyłanie",
    videoOnlyThisSession: "To wideo jest za duże dla sejfu na tym urządzeniu. Zostaje tylko w tej sesji, dopóki ktoś o nie nie poprosi.",
    videoPlay: (nome: string, duracao: string): string => `Oglądaj wideo ${nome} (${duracao})`,
    videoReceiving: (feitas: number, de: number): string => `Odbieranie wideo: część ${feitas} z ${de}.`,
    videoNotHere: "Wideo nie znajduje się na urządzeniu.",
    videoAsking: "Wysyłanie prośby o wideo…",
    videoNobody: "Żaden członek, który ma to wideo, nie jest teraz online. Spróbuj ponownie później.",
    videoFailed: "Wideo dotarło z błędami. Poproś o nie ponownie.",
    videoCannotPlay: "To urządzenie nie może odtworzyć tego wideo.",
    /** The video player's controls, in the feed and in chat. Short labels: they sit on buttons. */
    playerPlay: "Odtwórz",
    playerPause: "Wstrzymaj",
    playerMute: "Wycisz",
    playerUnmute: "Włącz dźwięk",
    playerCaptions: "Napisy",
    playerFullScreen: "Pełny ekran",
    playerExitFullScreen: "Zamknij pełny ekran",
    playerPosition: "Pozycja w filmie",
    playerVolume: "Głośność",
    playerVolumeValue: (percentagem: number): string => `${percentagem} %`,
    /** For screen readers, on the position slider: "1 minute 12 seconds of 4 minutes 3 seconds". */
    playerTime: (atual: number, total: number): string => {
      const falar = (segundos: number): string => {
        const t = Math.max(0, Math.round(segundos))
        const m = Math.floor(t / 60)
        const s = t % 60
        const sg = `${s} ${plural(s, "sekunda", "sekundy", "sekund")}`
        if (m === 0) return sg
        const mn = `${m} ${plural(m, "minuta", "minuty", "minut")}`
        return s === 0 ? mn : `${mn} ${sg}`
      }
      return `${falar(atual)} z ${falar(total)}`
    },
    attachImage: "Załącz obraz",
    addLink: "Dodaj link",
    image: "Obraz",
    link: "Link",
    ctrlEnter: "Ctrl+Enter, aby opublikować",
    publishing: "publikowanie…",
    publish: "Opublikuj",
    emptyTitle: "Nie ma jeszcze postów.",
    emptyBody: "Opublikuj post lub dodaj znajomego. Posty znajomych pojawią się tutaj.",
    emptyCircleTitle: "Nie ma jeszcze nic do przeczytania.",
    olderPosts: "Pokaż starsze posty",
    emptyCircleBody: (people: number): string =>
      `Masz ${people} ${plural(people, "znajomego", "znajomych", "znajomych")}. Nie przyszedł jeszcze żaden post. Nowe posty pojawią się tutaj.`,
    emptyTagTitle: (tag: string): string => `Brak postów z #${tag}.`,
    emptyTagBody: "Żaden post nie ma tego tagu.",
    support: "Wsparcie",
    filterByTag: (tag: string): string => `Pokaż tylko #${tag}`,
    filterChip: (tag: string): string => `Pokazywanie tylko #${tag}: kliknij, aby zobaczyć wszystko`,
    filterClear: "Pokaż wszystko",
    tagPreview: "pasuje do",
    viewImage: "Zobacz większy",
    imageFallbackName: "Obraz",
    imagePrev: "Poprzednia fotografia",
    imageNext: "Następna fotografia",
    imageAt: (n: number, total: number): string => `Fotografia ${n} z ${total}`,
    imageGo: (n: number): string => `Zobacz fotografię ${n}`,
    copyAuthor: "Kopiuj adres",
    authorCopied: "skopiowano adres",
    postMenu: "Więcej działań",
    copyLink: "Kopiuj link",
    edit: "Edytuj",
    editingChip: "Edytowanie postu: możesz zmienić tylko podpis.",
    editCancel: "Anuluj",
    save: "Zapisz",
    deleteAction: "Usuń",
    deletePost: "Usuń post",
    deleteTitle: "Usunąć ten post?",
    deleteConfirm: "Zostanie usunięty dla wszystkich. Tego nie można cofnąć.",
    deleted: "usunięto post",
    edited: (when: string): string => `edytowano ${when}`,
    like: "Lubię to",
    likeUndo: "Cofnij polubienie",
    dislike: "Nie lubię tego",
    dislikeUndo: "Cofnij niepolubienie",
    commentsToggle: (n: number): string => (n === 0 ? "Komentarze" : `${n} ${plural(n, "komentarz", "komentarze", "komentarzy")}`),
    commentsEmpty: "Nikt jeszcze nie skomentował. Napisz pierwszy komentarz pod spodem.",
    commentPlaceholder: "Napisz komentarz…",
    commentSend: "Komentuj",
    voteFailed: "nie udało się zapisać głosu",
    commentFailed: "nie można skomentować",
    commentDelete: "Usuń komentarz",
    commentDeleteTitle: "Usunąć komentarz?",
    commentDeleteConfirm: "Komentarz zniknie z postu. Usunięcie nie cofa tego, co ktoś już przeczytał.",
    commentDeleted: "komentarz usunięty",
    commentDeleteFailed: "nie udało się usunąć komentarza",
    untitled: "Post",
    untitledPhoto: "Fotografia",
    untitledLink: "Link",
  },

  /** The feed views (Focus, Grid, List, phone), for any source: friends or a community room. */
  feed: {
    publicRoomNotice: "Posty w tej społeczności są publiczne.",
    novaPublicacao: "Nowy post",
    vistas: "Widok tablicy",
    foco: "Skupienie",
    grelha: "Siatka",
    lista: "Lista",
    proximasDosAmigos: "Dalej od znajomych",
    proximasDaSala: "Dalej w tym pokoju",
    abrir: (nome: string, inicio: string): string => `Post użytkownika ${nome}: ${inicio}`,
    semTexto: "Post bez tekstu",
    /** The label on a text tile with a heading (profile mockup, 12/2026). */
    notaRotulo: "Notatka",
    /** The foot of a long text tile: the whole text opens in Focus. */
    lerMais: (minutos: number): string => `Czytaj dalej · ${minutos} min`,
    conversaSobre: (nome: string): string => `Rozmowa o poście użytkownika ${nome}`,
    quemVeAmigos: (nome: string): string => `Tę rozmowę widzą tylko osoby z tablicy użytkownika ${nome}.`,
    quemVeSala: "Tę rozmowę widzą tylko osoby, które widzą ten pokój.",
    responderA: (nome: string): string => `Odpowiedz: ${nome}…`,
    enviarComentario: "Wyślij komentarz",
    comentarios: (n: number): string => `${n} ${plural(n, "komentarz", "komentarze", "komentarzy")}`,
    aTuaPublicacao: "Twój post",
    amigosRecentes: "Znajomi, którzy niedawno coś opublikowali",
    amigos: "Znajomi",
    publicaramRecentemente: "Niedawno publikowali",
    reaccoesTotal: (n: number): string => `${n} ${plural(n, "reakcja", "reakcje", "reakcji")}`,
    maisMidia: (n: number): string => `jeszcze ${n}`,
    soAmigosVeem: "Widzą to tylko twoi znajomi.",
    reaccoes: { like: "Lubię to", love: "Super", care: "Wspieram", haha: "Haha", wow: "Wow", sad: "Smutne", angry: "Wkurza mnie" },
    retirarReaccao: (nome: string): string => `Cofnij reakcję: ${nome}`,
    maisReaccoes: "Więcej reakcji",
    respostas: "Odpowiedzi",
    emRespostaA: (nome: string): string => `W odpowiedzi do: ${nome}`,
    responder: "Odpowiedz",
    aResponderA: (nome: string): string => `Odpowiadasz: ${nome}`,
    cancelarResposta: "Anuluj odpowiedź",
    previsaoSemSom: "Podgląd bez dźwięku",
    pararPrevisao: "Zatrzymaj podgląd",
    salaDeFeed: "Pokój z tablicą",
    salaQuemVe: "Posty w tym pokoju widzą tylko osoby, które widzą ten pokój.",
    escreverNaSala: (nome: string): string => `Napisz post w pokoju ${nome}`,
    salaVaziaTitulo: "Nie ma jeszcze postów",
    salaVaziaCorpo: "Tu pojawiają się posty z tego pokoju.",
    fixar: "Przypnij",
    desafixar: "Odepnij",
    esconder: "Ukryj",
    mostrar: "Pokaż ponownie",
    fecharComentarios: "Zablokuj komentarze",
    abrirComentarios: "Odblokuj komentarze",
    editor: {
      barra: "Formatowanie",
      negrito: "Pogrubienie",
      italico: "Kursywa",
      sublinhado: "Podkreślenie",
      rasurado: "Przekreślenie",
      tamanho: "Rozmiar tekstu",
      normal: "Normalny",
      grande: "Duży",
      titulo: "Tytuł",
      listaComMarcas: "Lista punktowana",
      listaNumerada: "Lista numerowana",
      citacao: "Cytat",
      ligacao: "Link",
      enderecoDaLigacao: "Adres linku",
      aplicarLigacao: "Zastosuj",
      removerLigacao: "Usuń link",
      cor: "Kolor tekstu",
      corPorOmissao: "Domyślny",
      cores: {
        red: "Czerwony",
        orange: "Pomarańczowy",
        amber: "Bursztynowy",
        green: "Zielony",
        teal: "Morski",
        cyan: "Cyjan",
        blue: "Niebieski",
        indigo: "Indygo",
        violet: "Fioletowy",
        pink: "Różowy",
        brown: "Brązowy",
        grey: "Szary",
      },
      contador: (n: number, max: number): string => `${n} z ${max}`,
      demasiadoLongo: (max: number): string => `Ten post jest za długi. Maksimum to ${max} ${plural(max, "znak", "znaki", "znaków")}.`,
    },
  },
  people: {
    title: "Znajomi",
    sealed: "tylko na tym urządzeniu",
    sealedTitle:
      "Ta lista zostaje tylko na twoich urządzeniach. Serwer nie wie, kim są twoi znajomi.",
    searchPlaceholder: "Wyszukaj po nazwie, statusie lub adresie…",
    noMatch: (query: string): string => `Brak wyników dla "${query}".`,
    /* An answer to a search, which is not the same thing as an invitation.
       See the Portuguese note: this used to carry the "you know nobody yet"
       lecture underneath it. */
    noMatchBody: (n: number): string =>
      n === 1
        ? "Przeszukano jedynego znajomego na tej liście po nazwie, statusie i adresie."
        : `Przeszukano wszystkich ${n} ${plural(n, "znajomego", "znajomych", "znajomych")} na tej liście po nazwie, statusie i adresie.`,
    noMatchAction: "Pokaż wszystkie",
    emptyTitle: "Nikogo jeszcze tu nie ma.",
    emptyBody:
      "Profile pojawią się, gdy dołączysz do społeczności lub dodasz znajomych.",
    noFriendsTitle: "Nie masz jeszcze żadnych znajomych.",
    noFriendsBody: (n: number): string =>
      `Znasz ${n === 1 ? "jedną osobę" : `${n} ${plural(n, "osobę", "osoby", "osób")}`} ze swoich społeczności. Aby zostać znajomymi, wyślij zaproszenie do znajomych. Druga osoba musi je zaakceptować.`,
    copyAddress: "Kopiuj adres",
    addressCopied: "skopiowano adres",
    requestsTitle: "Zaproszenia",
    accept: "Akceptuj",
    accepted: "Zaakceptowano. Ta osoba widzi teraz, co publikujesz.",
    presence: "online",
    presenceIdle: "offline",
    presenceBusy: "nie przeszkadzać",
    presenceTitle:
      "Zielony: ta osoba była aktywna w ciągu ostatnich 10 minut.",
    presenceTitleLive:
      "Zielony: teraz online. Twoje społeczności też widzą, kiedy jesteś online.",
    friendsTitle: "Kontakty",
    wantsToBeFriends: (name: string): string => `${name} zaprasza cię do znajomych`,
    requestWaits: "Oczekiwanie na odpowiedź.",
    requestSent: (name: string): string => `Wysłano zaproszenie do znajomych: ${name}`,
    requestSentWait: "Oczekiwanie na odpowiedź drugiej osoby.",
    escritaEspera: "Wiadomości możecie wymieniać dopiero po przyjęciu zaproszenia.",
    escritaAceitaPrimeiro: "Zaakceptuj zaproszenie do znajomych, aby wysyłać wiadomości.",
    escritaSemAmizade: "Prywatne wiadomości są między znajomymi. Wyślij zaproszenie do znajomych, aby rozmawiać.",
    decline: "Odrzuć",
    declined: "odrzucono zaproszenie",
    accepting: "akceptowanie…",
    acceptedMutual: (name: string): string => `Ty i ${name} jesteście teraz znajomymi`,
    acceptedPending: (name: string): string =>
      `${name} widzi teraz twoje posty. Posty tej osoby zobaczysz, gdy będzie online.`,
    asideLabel: "Znajomi i konwersacje",
    tabsLabel: "Karty znajomych",
    titleCount: (n: number): string => `Znajomi (${n})`,
    tab: {
      amigos: "Wszyscy",
      recebidos: "Odebrane",
      enviados: "Wysłane",
      encontrar: "Szukaj",
    },
    pendingCount: (n: number): string =>
      `${n} ${plural(n, "zaproszenie czeka", "zaproszenia czekają", "zaproszeń czeka")} na odpowiedź`,
    directsTitle: "Prywatne wiadomości",
    directsEmpty: "Brak otwartych konwersacji. Wybierz kogoś z listy, aby zacząć rozmowę.",
    directMine: "Ty: ",
    directFriendRequest: "Zaproszenie do znajomych",
    directClose: "Zamknij konwersację",
    directUnread: (n: number): string => `Nieprzeczytane: ${n}`,
    backToList: "Wróć do konwersacji",
    noPendingTitle: "Brak oczekujących.",
    noPendingBody: "Zaproszenia do znajomych wysłane do ciebie pojawią się tutaj i pod ikoną dzwonka.",
    unfriend: "Zakończ znajomość",
    unfriendTitle: (name: string): string => `Zakończyć znajomość z ${name}?`,
    unfriendConfirm: "Przestaniecie nawzajem widzieć swoje posty.",
    directClosed: "Konwersacja zamknięta. Nic nie zostało usunięte. Wróci ona, gdy ktoś z was wyśle wiadomość.",
    directReopen: "Otwórz ponownie",
    unfriendDone: (name: string): string => `Znajomość z użytkownikiem ${name} została zakończona`,
    rowMore: (name: string): string => `Więcej opcji: ${name}`,

    sentTitle: "Wysłane zaproszenia",
    sentEmptyTitle: "Brak oczekujących zaproszeń.",
    sentEmptyBody: "Zaproszenia, które wyślesz, zostaną tutaj, dopóki druga osoba nie odpowie.",
    sentAt: (quando: string): string => `Wysłano ${quando}`,
    cancelRequest: "Anuluj zaproszenie",
    cancelled: "anulowano zaproszenie",

    findTitle: "Znajdź znajomych",
    findBody:
      "Pokaż swój kod QR lub wyślij swój link. Aby dodać kogoś, wklej link tej osoby.",
    myQrAlt: "Kod QR twojego zaproszenia do znajomych",
    myLink: "Twój link zaproszenia do znajomych",
    copyLink: "Kopiuj link",
    linkCopied: "skopiowano link zaproszenia do znajomych",
    pasteLabel: "Wklej link lub adres",
    pastePlaceholder: "https://… lub @nazwa:serwer",
    pasteOpen: "Otwórz profil",
    pasteInvalid: "To nie jest link zaproszenia do znajomych ani adres konta.",
    scanQr: "Skanuj kod QR",
    friendLinkInvalid: "Nie można odczytać tego linku zaproszenia do znajomych. Poproś tę osobę o nowy link.",
    friendLinkOtherServer: "To konto znajduje się na innym serwerze. Możesz dodawać znajomych tylko ze swojego serwera.",
    scanning: "Skieruj aparat na kod QR linku zaproszenia do znajomych.",

    block: "Zablokuj",
    blockTitle: (name: string): string => `Zablokować ${name}?`,
    blockBody:
      "Ta osoba nie może już do ciebie pisać, wysyłać zaproszeń do znajomych ani widzieć twoich postów.",
    blockDone: (name: string): string => `Zablokowano: ${name}`,
    unblock: "Odblokuj",
    blockedState: "Zablokowano na tym urządzeniu",
    unblockDone: (name: string): string => `Odblokowano: ${name}. Aby znów zostać znajomymi, potrzebne jest nowe zaproszenie.`,
    escritaBloqueado: "Ta osoba jest zablokowana. Odblokuj ją w ustawieniach, aby znów rozmawiać.",
  },

  /** See the Portuguese note. */
  compressao: {
    aComprimir: "Kompresja…",
    progresso: "Postęp kompresji",
    cancelar: "Anuluj",
    enviarOriginal: "Wyślij oryginał",
    reduzido: (de: string, para: string): string => `Zmniejszono z ${de} do ${para}.`,
    vaiOOriginal: "Wysyłany jest oryginał, bez lokalizacji i danych aparatu.",
    semTranscodificacao: (maximo: string): string => `To urządzenie nie może zmniejszać filmów. Wysyłany jest oryginał, do ${maximo}.`,
    naoReduziu: (maximo: string): string => `Nie udało się zmniejszyć tego filmu. Wysyłany jest oryginał, do ${maximo}.`,
  },

  activity: {
    title: "Jak cię widzą",
    online: "Online",
    busy: "Nie przeszkadzać",
    away: "Zaraz wracam",
    invisible: "Niewidoczny",
    custom: "Niestandardowy…",
    busyNote: "W trybie Nie przeszkadzać powiadomienia systemowe są wyciszone.",
    current: (activity: "online" | "ocupado" | "ausente" | "invisivel"): string =>
      activity === "invisivel" ? "Niewidoczny: dla innych jesteś offline" : activity === "ocupado" ? "Nie przeszkadzać: tak widzą cię inni" : activity === "ausente" ? "Zaraz wracam: tak widzą cię inni" : "Online: tak widzą cię inni",
    invisibleNote:
      "Inni widzą cię jako osobę offline. Serwer wie, że masz połączenie, więc może dostarczać twoje wiadomości.",
    latencyServer: (ms: number): string => `${ms} ms do serwera`,
    latencyPeer: (ms: number): string => `${ms} ms do osób w rozmowie`,
    latencyTail: (ms: number): string => ` · ${ms} ms`,
    stateLine: (estado: string, aSeguir: string | null): string => (aSeguir ? `${estado} · ${aSeguir}` : estado),
  },

  arquivados: {
    titulo: "Zarchiwizowane",
    nota: "Społeczności, z których cię usunięto. Możesz czytać to, co zostało na tym urządzeniu, ale nie możesz pisać.",
    vazio: "Brak zarchiwizowanych społeczności.",
    desde: (quando: string): string => `Zarchiwizowano: ${quando}`,
    ver: "Zobacz historię",
    esconder: "Ukryj historię",
    historicoDe: (canal: string): string => `Historia społeczności ${canal}`,
    semMensagens: "Nie zachowano żadnej wiadomości z tekstem.",
    apagar: "Usuń",
    apagarTitulo: (canal: string): string => `Usunąć historię społeczności ${canal}?`,
    apagarCorpo: "Historia na tym urządzeniu zostanie usunięta bezpowrotnie. Nie ma żadnej innej kopii.",
    apagado: "Usunięto historię.",
  },

  sincronia: {
    lugar: "Synchronizowanie historii czatu.",
    lugarData: (data: string): string => `Data dołączenia: ${data}.`,
    /** P-06: the marker where events this device could not read were. */
    lacuna: "Część wiadomości z tego miejsca nie dotarła na to urządzenie. Żaden członek nie może ich teraz wysłać.",
    aReceber: "Odbieranie społeczności…",
    historico: (feitas: number, total: number): string => `Pobieranie historii: ${feitas} z ${total} wiadomości.`,
    historicoMedia: (feitas: number, total: number): string => `Pobieranie plików: ${feitas} z ${total}.`,
    historicoSemIrmao: "Główne urządzenie nie odpowiada. Starsze wiadomości pojawią się, gdy będzie ono aktywne.",
    /* A stopped transfer that will resume (20/11/2026). Approved text. */
    historicoEmFalta: (faltam: number): string =>
      faltam === 1
        ? "Na tym urządzeniu brakuje 1 wiadomości. Synchronizacja wznowi się za chwilę."
        : `Na tym urządzeniu brakuje ${faltam} wiadomości. Synchronizacja wznowi się za chwilę.`,
    /* The same, when the exact number is not known (a sibling before 1.3.26). Approved text. */
    historicoEmFaltaSemNumero: "Brakuje niektórych wiadomości na tym urządzeniu. Synchronizacja przywróci je za chwilę.",
    historicoPerdidas: (perdidas: number): string =>
      perdidas === 1
        ? "1 starsza wiadomość nie przyszła: główne urządzenie nie mogło jej wysłać."
        : `${perdidas} ${plural(perdidas, "starsza wiadomość nie przyszła", "starsze wiadomości nie przyszły", "starszych wiadomości nie przyszło")}: główne urządzenie nie mogło ich wysłać.`,
    /* Files that failed three times and were skipped (1.3.27): during the transfer and at its end. */
    historicoFicheirosPerdidos: (n: number): string =>
      n === 1
        ? "1 plik nie przyszedł: główne urządzenie nie mogło go wysłać."
        : `${n} ${plural(n, "plik nie przyszedł", "pliki nie przyszły", "plików nie przyszło")}: główne urządzenie nie mogło ich wysłać.`,
    /* A page of history that failed three times (22/11/2026): its channel's rest is skipped, and the sync continues. */
    /* The other device is before 1.4.20: it cannot say, nor send, what is past the newest 400 of a room. */
    historyOlderUnknown: "Twoje drugie urządzenie może mieć starsze wiadomości. Zaktualizuj na nim Orwell, aby je tu przenieść.",
    historyNotReceived: (n: number): string =>
      n === 1
        ? "1 wiadomość nie przyszła. Synchronizacja trwała dalej bez niej."
        : `${n} ${plural(n, "wiadomość nie przyszła", "wiadomości nie przyszły", "wiadomości nie przyszło")}. Synchronizacja trwała dalej bez nich.`,
    /* A plan stopped because no other device of the account answered (23/11/2026). It resumes when one is online. */
    historyWaitingForDevice: (n: number): string =>
      n === 1
        ? "Na tym urządzeniu brakuje 1 wiadomości. Przyjdzie, gdy twoje drugie urządzenie będzie online."
        : `Na tym urządzeniu brakuje ${n} wiadomości. Przyjdą, gdy twoje drugie urządzenie będzie online.`,
    historyWaitingForDeviceNoNumber: "Brakuje niektórych wiadomości na tym urządzeniu. Pojawią się one, gdy inne urządzenie będzie aktywne.",
    /* This device has no connection while the history comes (23/11/2026). The bar stops and says so. */
    historyOffline: "Brak połączenia. Pobieranie historii będzie kontynuowane, gdy to urządzenie będzie online.",
    historicoFechar: "Zamknij powiadomienie dotyczące historii",
    /* On the gate, when the vault locked during a history sync (1.3.27). */
    historyLockedMidSync: "Zablokowano. Pobieranie historii będzie kontynuowane po odblokowaniu.",
    /* On the device that sends the history to a freshly paired one. Approved text. */
    envioTitulo: "Pozostaw to urządzenie włączone",
    envioCorpo: "Twój telefon pobiera historię konwersacji z tego urządzenia. Nie zamykaj Orwella, dopóki przesyłanie się nie skończy.",
    envioProgresso: (m: number, mTotal: number, f: number, fTotal: number | null): string =>
      fTotal === null ? `Przesłano: ${m} z ${mTotal} wiadomości` : `Przesłano: ${m} z ${mTotal} wiadomości · ${f} z ${fTotal} zdjęć`,
    parte: (nome: string, recebidos: number, esperados: number): string => `${nome}: ${recebidos} z ${esperados}`,
    tipos: {
      fundador: "Zakładanie",
      cargo: "Role",
      atribuicao: "Kto ma role",
      categoria: "Kategorie",
      sala: "Pokoje",
      apagamento: "Usunięte elementy",
      publicacao: "Posty",
      comentario: "Komentarze",
      gosto: "Polubienia",
      voto: "Głosy",
      ticket: "Tickety",
    },
    titulo: "Tak samo jak u innych członków",
    nota: "Porównuje każdą społeczność z tym, co mają inni członkowie. Gdy czegoś brakuje, to urządzenie o to prosi.",
    vazio: "Nie jesteś jeszcze w żadnej społeczności.",
    estados: {
      igual: "Takie same",
      "a-reparar": "Otrzymywanie brakujących elementów",
      "sem-resposta": "Brak odpowiedzi od innych członków",
      "por-comparar": "Jeszcze nie porównano",
    },
    ultima: (hora: string): string => `Ostatnie porównanie: ${hora}`,
    feedDe: (nome: string): string => `Tablica ${nome}`,
    anexoPedir: "Zapytaj innych członków",
    anexoAPedir: "Wysyłanie prośby…",
    anexoNinguem: "Nikt połączony nie ma tego obrazu. Pojawi się, gdy połączy się ktoś, kto go ma.",
    anexoFicheiroNinguem: "Nikt połączony nie ma tego pliku. Spróbuj ponownie, gdy połączy się ktoś, kto go ma.",
    anexoAutorDesligado: "Nadawca tego obrazu nie jest połączony. Obraz pojawi się, gdy połączy się ktoś, kto go ma.",
    anexoFicheiroAutorDesligado: "Nadawca tego pliku nie jest połączony. Spróbuj ponownie, gdy ktoś, kto go ma, połączy się.",
    anexoRecusado: "Otrzymana zawartość nie jest oryginałem. Nie jest wyświetlana.",
    anexoSemLigacao: "Brak połączenia z serwerem. Spróbuj ponownie.",
    anexoTentarOutraVez: "Spróbuj ponownie",
    anexoCancelar: "Anuluj",
  },

  avisosDoNucleo: {
    channelRemoved: (canal: string): string => `Nie jesteś już w społeczności ${canal}. Nie otrzymujesz jej wiadomości.`,
    seatFromUnknown: (canal: string): string =>
      `Ktoś, kogo to urządzenie nie zna, wpuścił je ponownie do ${canal}. Sprawdź członków. Jeśli ich nie znasz, opuść społeczność.`,
    welcomeDead: "To zaproszenie nie działa. Wysłaliśmy prośbę o nowe.",
    channelDeleted: (canal: string): string =>
      `Administrator usunął społeczność ${canal}. Aplikacja każdego członka usuwa wiadomości tej społeczności.`,
    /** The server started the rooms and feeds again (`channels-reset`, `server-restarted`). */
    channelsReset: "Pokoje i tablice uruchomiono od nowa. Twoje konto i profil zostają. Poproś o ponowne zaproszenie.",
    serverRestarted:
      "Serwer został zrestartowany. Stare pokoje i tablice już nie istnieją. Twoje konto i profil zostają. Poproś o ponowne zaproszenie.",
  },

  /** A new account in its first days (1.3.26). See `anti-abuso.ts` in the protocol. */
  contaNova: {
    aviso: "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone.",
    ritmo: (segundos: number) =>
      `Twoje konto jest nowe. We wspólnym pokoju możesz wysłać 3 wiadomości, a potem 1 wiadomość co ${segundos} s. Aplikacja wkrótce wyśle twoją wiadomość.`,
    naFila: "Dołączanie do wspólnego pokoju… Wiele osób dołączyło w ciągu ostatniej godziny. Aplikacja dołączy, gdy będzie miejsce.",
    anexosEscondidos: "Obrazy, pliki i karty linków są ukryte. Konto autora jest nowe.",
    /* Each limit of a new account, named, with when it ends (1.4.13). See `lib/limitesDaContaNova.ts`. */
    verLimites: "Zobacz limity",
    limitesTitulo: "Limity nowego konta",
    limitesLead: "Aby chronić społeczność przed spamem, nadużyciami i kontami automatycznymi, niektóre funkcje są udostępniane stopniowo w pierwszych dniach. Te limity są tymczasowe i znikają same.",
    limites: {
      horas: (n: number): string => `${n} ${plural(n, "godzinę", "godziny", "godzin")}`,
      dias: (n: number): string => `${n} ${plural(n, "dzień", "dni", "dni")}`,
      anexos: (quando: string): string => `Obrazy, pliki i GIF-y w oficjalnej społeczności: możesz je wysyłać za ${quando}.`,
      ligacoes: (quando: string): string => `Linki w oficjalnej społeczności przez ${quando} wyświetlają się jako zwykły tekst.`,
      ritmoDoPrimeiroDia: (s24: number, ate24: string, s72: number, depois: string): string =>
        `Wiadomości w oficjalnej społeczności: 1 co ${s24} s przez ${ate24}, potem 1 co ${s72} s przez kolejne ${depois}.`,
      ritmo: (s72: number, quando: string): string => `Wiadomości w oficjalnej społeczności: 1 co ${s72} s przez ${quando}.`,
      directas: (quando: string): string =>
        `Wiadomości do osoby, która nie jest twoim znajomym: najpierw wyślij zaproszenie do znajomych. To się kończy za ${quando}.`,
      pessoas: (quando: string): string => `Zaproszenia do znajomych, zaproszenia i nowe rozmowy: kilka dziennie. To się kończy za ${quando}.`,
      comunidades: (quando: string): string => `Nowe społeczności i pokoje: mniej niż zwykle. To się kończy za ${quando}.`,
      votos: (quando: string): string => `Głosy w ankietach oficjalnej społeczności: możesz głosować za ${quando}.`,
    },
  },

  notifCenter: {
    sucessao: (de: string, para: string): string => `${de} to teraz ${para}. Tak podaje konto ${de}.`,
    sucessaoAdicionar: (para: string): string => `Dodać ${para}?`,
    sucessaoConvidar: (para: string, canal: string): string => `Zaprosić ${para} do społeczności ${canal}?`,
    adicionar: "Dodaj",
    convidar: "Zaproś",
    agoraNao: "Nie teraz",
    title: "Powiadomienia",
    bell: "Powiadomienia",
    bellWithCount: (n: number): string =>
      (n === 0 ? "Powiadomienia" : `Powiadomienia, ${n} ${plural(n, "nieprzeczytane", "nieprzeczytane", "nieprzeczytanych")}`),
    empty: "Nie masz nowych powiadomień.",
    filtros: "Filtruj powiadomienia",
    filtroTudo: "Wszystkie",
    filtroMencoes: "Wzmianki",
    filtroChamadas: "Rozmowy głosowe",
    filtroConvites: "Zaproszenia",
    filtroAmigos: "Znajomi",
    filtroVazio: "Nic tutaj.",
    hoje: "Dzisiaj",
    ontem: "Wczoraj",
    porLer: "nieprzeczytane",
    chamadaPerdida: (nome: string): string => `Nieodebrane połączenie od ${nome}`,
    falhou: "Nie udało się wczytać powiadomień przechowywanych na tym urządzeniu.",
    falhouNota: "Nic nie utracono. Przechowywana zawartość wciąż tu jest, nieprzeczytana.",
    markAllRead: "Oznacz wszystko jako przeczytane",
    roomAdded: (room: string): string => `Dodano cię do #${room}`,
    dmNew: (name: string): string => `${name} rozpoczyna z tobą konwersację`,
    friendRequest: (name: string): string => `${name} zaprasza cię do znajomych`,
    friendAccept: (name: string): string => `${name}: zaproszenie do znajomych przyjęte`,
    dmMessage: (name: string): string => `Nowa wiadomość od ${name}`,
    joinedByInvite: (name: string, room: string): string => `${name} dołącza do #${room} przez twój link`,
    cargoAtribuido: {
      um: "Masz teraz rolę ",
      varios: "Masz teraz role ",
      e: " i ",
      em: (comunidade: string): string => ` w społeczności ${comunidade}.`,
    },
    mention: (name: string, room: string): string => `${name} wspomina o tobie w #${room}`,
    /** The same, when the room name is not known yet: never the identifier in its place. */
    mentionSemSala: (name: string): string => `${name} wspomina o tobie`,
    roomAddedSemNome: "Dodano cię do społeczności",
    friendRequestClosed: (name: string): string => `Zaproszenie od ${name}: odpowiedziano`,
    aparelhoNovo: "Nowe urządzenie zalogowało się na konto.",
    removerAparelho: "Usuń",
    aparelhoRemovido: "Urządzenie wylogowało się z konta.",
  },

  userMenu: {
    profile: "Zobacz profil",
    dm: "Wyślij wiadomość",
    call: "Zadzwoń",
    inviteToRoom: "Zaproś do społeczności…",
    makeAdmin: "Mianuj administratorem",
    dropAdmin: "Odbierz rolę administratora",
    nickname: "Zmień pseudonim…",
    nicknameRemove: "Usuń pseudonim",
    nicknameTitle: (nome: string): string => `Pseudonim użytkownika ${nome} w tej społeczności`,
    nicknameTitleSelf: "Twój pseudonim w tej społeczności",
    nicknameLabel: "Pseudonim",
    nicknameHint: "Pseudonim jest widoczny przed nazwą, tylko w tej społeczności. Maksymalnie 32 znaki.",
    nicknameSaved: "Zmieniono pseudonim.",
    nicknameRemoved: "Usunięto pseudonim.",
    expel: "Wyrzuć ze społeczności",
    expelTitle: (name: string): string => `Wyrzuć użytkownika ${name} ze społeczności`,
    expelBody:
      "Ta osoba nie może już czytać tej społeczności. Aby wrócić, potrzebuje nowego zaproszenia.",
    expelConfirmLabel: (name: string): string => `Wpisz "${name}", aby potwierdzić`,
    expelConfirm: "Wyrzuć",
    expelDone: (name: string): string => `Wyrzucono ze społeczności: ${name}`,
    ban: "Zbanuj w społeczności",
    banTitle: (name: string): string => `Zbanuj osobę ${name} w społeczności`,
    banBody:
      "Ta osoba opuszcza tę społeczność na wszystkich urządzeniach i nie może do niej wrócić. Inne społeczności się nie zmieniają. Moderator może zdjąć bana.",
    banConfirmLabel: (name: string): string => `Wpisz "${name}", aby potwierdzić`,
    banConfirm: "Zbanuj",
    banDone: (name: string): string => `Osoba ${name} została zbanowana w społeczności`,
    adminChanged: "Role zaktualizowane.",
    invited: (room: string): string => `Wysłano zaproszenie do #${room}`,
    noRooms: "Nie masz żadnych społeczności. Najpierw utwórz jedną.",
    friend: "Zaproś do znajomych",
    friendSent: "wysłano zaproszenie",
    acceptFriend: "Zaakceptuj zaproszenie",
    friendPending: "Wysłano zaproszenie",
    friendsNow: "Znajomi",
    friendsMenu: (name: string): string => `Znajomi: menu znajomości z ${name}`,
    noteLabel: "Notatka do zaproszenia",
    notePlaceholder: "Opcjonalnie. Na przykład napisz, kim jesteś.",
    more: (name: string): string => `Więcej opcji: ${name}`,
  },

  convite: {
    /** The answer to a channel invite, said in the language of who reads (20/11/2026). */
    respostaAceite: (onde: string): string => `Przyjmuję zaproszenie do ${onde}.`,
    respostaRecusada: (onde: string): string => `Na razie nie dołączę do ${onde}.`,
    titulo: (sala: string): string => `Zaproszenie do ${sala}`,
    porResponder: "Będziesz widzieć wiadomości od teraz. Nie będziesz widzieć wcześniejszych wiadomości.",
    aceitar: "Dołącz",
    recusar: "Nie teraz",
    aResponder: "chwileczkę…",
    /** Our invite (12/2026): the person is seated at once, so nothing waits for an answer. */
    aguarda: (nome: string): string => `Wysłano zaproszenie: ${nome}.`,
    /** The invitee, already seated by the invite: no buttons, nothing to answer. */
    jaDentro: "Jesteś teraz w tej społeczności.",
    aceiteFalta: (nome: string): string => `Zaakceptowano. Dołączysz, gdy ${nome} się połączy.`,
    aceiteDado: "Zaakceptowano. Jesteś już w środku.",
    aceiteDeles: (nome: string): string => `${nome}: zaproszenie przyjęte.`,
    recusado: "Zaproszenie odrzucone.",
    recusadoDeles: (nome: string): string => `${nome} nie dołącza.`,
    caducado: "To zaproszenie wygasło. Poproś osobę, która cię zaprosiła, o nowe.",
    caducadoMeu: (nome: string): string => `Zaproszenie dla ${nome} wygasło. Możesz zaprosić ponownie.`,
  },

  callDock: {
    ongoing: "W trakcie rozmowy",
    back: "Wróć do społeczności",
    emChamada: "W rozmowie",
    aPartilharEcra: "Udostępnianie ekranu",
    /**
     * «Canal · Sala», in the order of whoever is looking: first where, then the
     * room. It was «canal / sala»; now it is the dot, and the same line serves the side card, which scrolls it when it
     * does not fit (see `Andante`).
     */
    ondeComSala: (canal: string, sala: string): string => `${canal} · ${sala}`,
    /** The ping, in place of «Ligado» on the side card: says it is connected and how well. */
    ping: (ms: number): string => `${ms} ms`,
    ligado: "Połączono",
  },

  musicaNaChamada: {
    volumeDaEmissao: "Głośność transmisji",
    volumeDaEmissaoNota: "Zmienia głośność dźwięku przesyłanego do rozmowy. Nie zmienia tego, co słyszysz.",
    emissaoA: (percentagem: number): string => `Głośność transmisji: ${percentagem}%`,
    silenciar: "Wycisz muzykę",
    ouvir: "Włącz muzykę",
    silenciarDe: (nome: string): string => `Wycisz muzykę od ${nome}`,
    ouvirDe: (nome: string): string => `Włącz muzykę od ${nome}`,
    silenciada: "Muzyka wyciszona",
  },

  leitorDeMusica: {
    visor: "Ekran odtwarzacza",
    tempo: (decorrido: string, total: string | null): string =>
      total === null ? `${decorrido} upłynęło` : `${decorrido} z ${total}`,
    semFaixa: "Nic nie jest odtwarzane",
    espectro: "Wizualizator dźwięku",
    posicao: "Pozycja w utworze",
    anterior: "Poprzedni utwór",
    seguinte: "Następny utwór",
    abrir: "Otwórz pliki",
    repetir: "Powtórz listę",
    baralhar: "Pomieszaj listę",
    adicionarFicheiros: "Dodaj pliki",
    adicionarPasta: "Dodaj folder",
    largarAqui: "Upuść pliki dźwiękowe tutaj.",
    arrastar: "Przeciągnij, aby zmienić kolejność.",
    outrasFontes: "Inne źródła",
    volumes: "Głośności",
  },

  linkCard: {
    kindLink: "Link",
    kindVideo: "Wideo",
    kindImage: "Obraz",
    kindPost: "Post",
    urlPlaceholder: "https://…",
    titlePlaceholder: "Tytuł (opcjonalny)",
    videoPrefix: "Wideo · ",
    fetchPreview: "Pobierz tytuł i miniaturę",
    fetching: "pobieranie…",
    fetchFailed: "Strona nie pozwala twojemu urządzeniu na odczyt. Napisz tytuł i wybierz miniaturę.",
    fetchEmpty: "Strona nie podaje tytułu ani obrazu. Wpisz je ręcznie.",
    pickThumb: "Wybierz miniaturę",
    dropThumb: "Usuń miniaturę",
    thumbTooBig: "Ten obraz nie może być miniaturą. Wybierz mniejszy.",
    openVideo: "Otwórz wideo na YouTube w nowym oknie",
  },

  profile: {
    semSobre: "Nic jeszcze nie napisano o tej osobie.",
    sobre: "Informacje",
    /** The two tabs of a profile (mockup, 12/2026): Posts and About. */
    postsTab: "Posty",
    tabsLabel: "Profil",
    friendSingular: "znajomy",
    friendPlural: "znajomych",
    editAbout: "Edytuj informacje",
    aboutEditorLabel: "Twoje informacje",
    aboutEmptyOwn: "Napisz tu, kim jesteś, co publikujesz i jak można cię znaleźć. Widzą to tylko osoby z twoich społeczności.",
    aboutNote: "Formatowanie i 12 kolorów działają tu tak jak w poście. Tekst jest zaszyfrowany jak reszta twojego profilu.",
    aboutSaving: "Zapisywanie…",
    aboutContact: "Kontakt i wsparcie",
    noName: "Brak nazwy",
    nomeDoEndereco: "Z adresu",
    editProfile: "Edytuj profil",
    postSingular: "post",
    postPlural: "posty",
    emptyTitle: "Nie masz jeszcze żadnych postów.",
    emptyBody:
      "Tylko twoi znajomi mogą zobaczyć twoje posty.",
    newPost: "Nowy post",
    postsListLabel: "Twoje posty",
    openPost: "Otwórz post",
  },

  enquadrar: {
    titulo: {
      circulo: "Wykadruj zdjęcie",
      quadrado: "Wykadruj ikonę",
      capa: "Wykadruj okładkę",
    },
    instrucoes: "Przeciągnij obraz, aby go przesunąć. Aby przybliżyć, użyj kółka myszy, dwóch palców lub paska.",
    teclado: "Użyj strzałek, aby przesunąć obraz. Użyj plusa lub minusa, aby przybliżyć.",
    moldura: "Obraz do wykadrowania",
    ampliar: "Przybliżenie",
    gifFixo: "Animowany GIF nie może być przesuwany ani powiększany. Pozostaje na środku, aby zachować animację.",
    guardar: "Zapisz",
    aGuardar: "Zapisywanie…",
    enquadrarCapa: "Wykadruj okładkę",
  },

  profileEditor: {
    title: "Twój profil",
    lead: "Tylko osoby z twoich społeczności mogą zobaczyć twój profil. Serwer go nie przechowuje.",
    nameRequired: "Najpierw podaj nazwę.",
    chooseImage: "Wybierz obraz",
    remove: "Usuń",
    name: "Nazwa",
    namePlaceholder: "Nazwa, którą zobaczą inni",
    bio: "O mnie",
    bioNote: "Kim jesteś, w kilku zdaniach. Status to to, co robisz teraz.",
    // The bio stops at 300 characters (1.3.26). An older bio can be longer.
    bioMaximo: (max: number): string => `Limit znaków to ${max}.`,
    bioAntigaCortada: (max: number): string =>
      `Twoje "O mnie" ma więcej niż ${max} znaków. Widać tylko pierwsze ${max} znaków. Zapisz, aby zachować ten tekst.`,
    place: "Miejsce",
    placePlaceholder: "Warszawa",
    placeNote: "Gdzie jesteś, twoimi słowami. Widać to po twojej nazwie.",
    email: "E-mail",
    optional: "opcjonalne",
    emailPlaceholder: "Do kontaktu poza Orwellem",
    emailNote:
      "Ten e-mail nie służy do logowania ani odzyskiwania konta. Widzą go tylko osoby, z którymi już rozmawiasz.",
    donations: "Wsparcie",
    donationLabelPlaceholder: "Etykieta",
    donationValuePlaceholder: "Link, numer IBAN lub adres",
    add: "Dodaj",
    donationsNote:
      "Te informacje pokazują się jako tekst do skopiowania. Aplikacja nie łączy się z żadnymi usługami płatniczymi.",
    saving: "zapisywanie…",
    save: "Zapisz",
    discard: "Odrzucić zmiany?",
    showFriends: "Pokazuj listę moich znajomych moim znajomym",
    showFriendsNote: "Tylko twoi znajomi mogą zobaczyć tę listę. Wybierz, kto się na niej pokaże. Nikt nie widzi, jakich ma wspólnych znajomych.",
    showFriendsEmpty: "Nie masz jeszcze znajomych do pokazania.",
    showFriendsWho: "Kto pokazuje się na tej liście",
  },

  settings: {
    fotosEVideos: "Zdjęcia i filmy",
    enviarOriginais: "Wysyłaj oryginały",
    enviarOriginaisNota: "Wyłączone: zdjęcia i filmy są zmniejszane na tym urządzeniu, zanim zostaną zaszyfrowane. Włączone: idą tak, jak je wybrano, do limitu rozmiaru. Lokalizacja i dane aparatu nigdy nie są wysyłane.",
    previsaoDeVideo: "Wyciszony podgląd filmów na tablicy",
    previsaoDeVideoNota: "Film odtwarza się bez dźwięku, gdy na niego patrzysz, tylko jeśli jest już na tym urządzeniu. Przy włączonym ograniczeniu ruchu czeka na kliknięcie.",
    media: "Mikrofon i kamera",
    armazem: {
      titulo: "Miejsce na zdjęcia i pliki na tym urządzeniu",
      emUso: (usados: string, minis: string): string => `W użyciu: ${usados} oraz ${minis} na miniatury, które zawsze zostają.`,
      libertar: "Zwolnij miejsce",
      semTecto: "Bez limitu",
      nota: "Ten wybór jest tylko dla tego urządzenia. Miniatury nie liczą się do limitu.",
      quota: (efectivo: string): string => `Przeglądarka ogranicza to, co ta aplikacja może przechować. Na tym urządzeniu limit wynosi ${efectivo}.`,
      libertarTitulo: "Zwolnić miejsce?",
      libertarCorpo:
        "Aplikacja usuwa z tego urządzenia oryginały obrazów i plików, których nie ma na ekranie. Miniatury zostają. Oryginał, którego nie ma żadne urządzenie konta ani żaden członek, nie wróci.",
      libertado: "Oryginały usunięto z tego urządzenia. Miniatury zostały.",
    },
    voz: {
      lead: "Aplikacja przetwarza twój głos na tym urządzeniu, zanim go zaszyfruje. Twój głos nie opuszcza urządzenia w celu przetwarzania.",
      perfil: "Redukcja hałasu",
      perfis: {
        desligado: { nome: "Wyłączona", frase: "Brak przetwarzania. Twój głos jest przesyłany tak, jak mikrofon go przechwytuje." },
        leve: { nome: "Lekka", frase: "Usuwa stały hałas. Głos pozostaje prawie niezmienny." },
        normal: { nome: "Normalna", frase: "Usuwa hałas i dźwięki klawiatury. Wyrównuje głośność głosu. Zalecane." },
        maximo: { nome: "Maksymalna", frase: "Usuwa większość hałasu podczas pauz. Do miejsc z dużą ilością hałasu." },
      },
      teste: "Test mikrofonu",
      entrada: "Wejście",
      saida: "Wyjście",
      ruido: "Przewidywany hałas",
      dbfs: (db: number): string => `${db} dB`,
      ouvirMe: "Odsłuch",
      ouvirMeNota: "Używaj słuchawek. Przez głośniki słychać echo.",
      indisponivel: "Ta wersja aplikacji nie przetwarza głosu.",
    },
    sensibilidade: {
      titulo: "Czułość mikrofonu",
      automatica: "Automatyczna",
      automaticaNota: "Aplikacja decyduje, kiedy mikrofon przesyła dźwięk. Dopasowuje się do hałasu w pomieszczeniu.",
      nota: "Mikrofon przesyła dźwięk tylko powyżej tej linii. Mów normalnie i ustaw linię poniżej zielonego poziomu.",
      linha: "Linia mikrofonu",
      nivel: "Poziom mikrofonu",
      db: (db: number): string => `${db} dB`,
      aAbrir: "Otwieranie mikrofonu.",
      carregarParaFalar: 'Przy skrócie "Naciśnij i mów" linia działa także wtedy, gdy trzymasz klawisz.',
    },
    atalhos: "Skróty klawiszowe",
    atalhosNota: "Działają tylko wtedy, gdy aplikacja jest na pierwszym planie. Działa każdy klawisz oraz przyciski myszy 4 i 5.",
    atalhosNotaSecretaria:
      "Podczas rozmowy skróty mikrofonu i dźwięku działają także wtedy, gdy aplikacja jest zminimalizowana lub zasłonięta inną aplikacją. Pozostałe skróty i przyciski myszy działają tylko wtedy, gdy aplikacja jest na pierwszym planie.",
    /** After `atalhosNotaSecretaria`, on Linux only. */
    atalhosNotaLinux: "Na Linuxie środowisko pulpitu może poprosić o zgodę na te skróty. Bez zgody działają tylko wtedy, gdy aplikacja jest na pierwszym planie.",
    atalhoAccao: {
      microfone: "Wycisz lub włącz mikrofon",
      som: "Wyłącz lub włącz dźwięk",
      camara: "Włącz lub wyłącz kamerę",
      ecra: "Udostępnij lub zakończ udostępnianie ekranu",
      sair: "Opuść rozmowę",
      falar: "Naciśnij i mów, gdy mikrofon jest wyciszony",
      overlay: "Pokaż lub ukryj nakładkę gry",
    },
    atalhoMudar: "Zmień",
    atalhoLimpar: "Wyczyść",
    atalhoNenhum: "Brak skrótu",
    atalhoAGravar: "Naciśnij klawisz lub boczny przycisk myszy. Esc anuluje.",
    atalhoInvalido: "Ten klawisz nie może być skrótem.",
    /** A combination Orwell keeps for itself (Mod+K, Mod+/, Esc, Shift+Esc, 1.4.16). */
    atalhoReservado: "Orwell używa tej kombinacji klawiszy. Wybierz inną.",
    /** Settings, Help: the button that opens the keyboard shortcuts list (1.4.16). */
    atalhosDeTeclado: "Skróty klawiszowe",
    atalhoRato: (botao: number): string => `Przycisk myszy ${botao}`,
    atalhoAvisoComum: "Ten klawisz wpisuje tekst. Skrót działa tylko wtedy, gdy aplikacja jest na pierwszym planie i poza polami tekstowymi.",
    atalhoAvisoEscreve: "Ten klawisz wpisuje symbol. Podczas rozmowy przestaje wpisywać znaki w innych aplikacjach.",
    atalhoOcupado: "Inna aplikacja używa już tego klawisza jako skrótu. Jeśli aplikacja jest ukryta, ten skrót nie będzie działać. Wybierz inny klawisz.",
    atalhoSemAcessibilidade:
      "Aby używać klawiszy multimedialnych, gdy aplikacja jest ukryta, system macOS wymaga uprawnień Dostępności. Włącz aplikację Orwell w menu Prywatność i ochrona > Dostępność.",
    atalhoAbrirAcessibilidade: "Otwórz ustawienia",
    atalhosRepor: "Przywróć domyślne",
    micMuted: "Wycisz mikrofon",
    soundOff: "Wyłącz dźwięk",
    echoCancellation: "Redukcja echa",
    echoCancellationNota: "Dla osób, które używają głośników.",
    inputDevice: "Mikrofon",
    inputGain: "Głośność wejściowa",
    outputVolume: "Głośność wyjściowa",
    /** The microphone test, in words. See the notes in the Portuguese, which is the base catalogue. */
    testeNaChamada: "Jesteś w rozmowie. Test używa tego samego mikrofonu.",
    entradaParada: 'Włącz "Odsłuch" i mów. Paski pokazują dźwięk po redukcji szumów.',
    entradaAEscutar: "Słuchanie. Powiedz coś.",
    entradaApanha: "Słychać cię. Ten mikrofon będzie używany podczas rozmowy.",
    entradaSemSinal: "Nic nie słychać. Jeśli mówisz, wybrany mikrofon nie jest tym, który cię słyszy.",
    entradaEsgotado: "Zatrzymano po minucie i wyłączono mikrofon. Uruchom go ponownie, jeśli nadal go potrzebujesz.",

    camara: "Kamera",
    videoQuality: "Jakość wideo",
    videoAuto: "Auto",

    title: "Ustawienia",
    seccoesDoEcra: "Sekcje ustawień",
    voltarAsSeccoes: "Powróć do sekcji",
    language: "Język",
    languageNote:
      "Zmienia język aplikacji. Wiadomości nie są tłumaczone.",
    tema: "Motyw",
    temas: { escuro: "Ciemny", claro: "Jasny", sistema: "Systemowy", aurora: "Aurora" },
    temaNota: "Motyw systemowy dopasowuje się do ustawień urządzenia. Zmiana dotyczy tylko tego urządzenia.",
    maisTemas: "Więcej motywów w Marketplace",
    textSize: "Rozmiar tekstu",
    textSizes: ["Mały", "Normalny", "Duży", "Bardzo duży"],
    textSizeHint: "Ta zmiana dotyczy tekstu tylko na tym urządzeniu.",
    textSizeSample: "Tak wygląda wiadomość.",
    zoomHint: (mod: string) => "W aplikacji na komputer " + mod + " i + lub - zmieniają powiększenie. " + mod + " i 0 przywraca je.",
    seasonalTouches: "Akcenty sezonowe",
    seasonalTouchesNote: "Fajerwerki, gdy ktoś życzy szczęśliwego Nowego Roku. Do 6 stycznia.",
    instalarActualizacoes: "Zainstaluj aktualizacje",
    modosDeActualizacao: { perguntar: "Najpierw pytaj", automaticamente: "Automatycznie" },
    actualizacoesNota:
      'Przy opcji "Automatycznie" (domyślnej) nowa wersja instaluje się przy uruchomieniu aplikacji, a potem aplikacja mówi, jaką ma wersję. Przy opcji "Najpierw pytaj" aplikacja najpierw pyta. Nowa wersja instaluje się co najmniej 24 godziny po tym, jak to urządzenie zobaczy ją publicznie w serwisie GitHub, zwykle po 72 godzinach. W tym celu aplikacja łączy się z GitHubem, gdy pojawia się nowa wersja. Zmiana dotyczy tylko tego urządzenia.',
    account: "Konto",
    editProfile: "Edytuj profil",
    notifications: "Powiadomienia",
    notifSystem: "Powiadomienia systemowe",
    notifBlocked: "Zablokowane przez przeglądarkę. Aby ich używać, zezwól na powiadomienia w ustawieniach witryny.",
    notifUnsupported: "Powiadomienia tutaj nie działają.",
    notifPreview: "Pokazuj nazwy i tekst w powiadomieniach",
    pushFechada: "Powiadomienia, gdy aplikacja jest zamknięta: prywatne wiadomości i rozmowy",
    pushFechadaNota: "Powiadomienie nie zawiera nazwy nadawcy ani treści. Otwórz aplikację, aby je odczytać.",
    pushIosNota:
      "Aby otrzymywać powiadomienia, gdy aplikacja jest zamknięta, dodaj Orwell do ekranu początkowego. W Safari stuknij Udostępnij, a potem Do ekranu początkowego. Potem otwórz Orwell z ekranu początkowego.",
    pushBloqueadoIos: "Wyłączone w ustawieniach iPhone'a. Aby włączyć, otwórz Ustawienia › Powiadomienia › Orwell i włącz Zezwalaj na powiadomienia.",
    pushSemServidor: "Ten serwer nie wysyła powiadomień, gdy aplikacja jest zamknięta.",
    pushCorpo: "Nowa prywatna wiadomość lub rozmowa",
    pushPrivadasNota: "To powiadomienie wysyłają tylko prywatne rozmowy. Społeczności nie.",
    avisarAmigosOnline: "Gdy znajomy będzie aktywny",
    avisarAmigosOnlineNota: "Powiadomienie i dźwięk, najwyżej raz na 30 minut dla każdego znajomego i danego typu zdarzenia.",
    avisosDeAmigos: "Powiadomienia o znajomych",
    avisarAmigosNaVoz: "Gdy znajomy dołącza do pokoju głosowego",
    avisarAmigosNoEcra: "Gdy znajomy udostępnia ekran",
    avisarAmigosNaComunidade: "Gdy znajomy dołącza do jednej z twoich społeczności",
    sounds: "Dźwięki",
    soundVolume: "Głośność dźwięków",
    soundSample: "Odsłuchaj",
    zonaDePerigo: "Strefa zagrożenia",
    exportImagens: "Dołącz obrazy",
    exportImagensNota: (tamanho: string): string => `Plik urośnie o ${tamanho}.`,
    exportNeedsAccountKey: "Zapisz plik konta na innym urządzeniu tego konta.",
    devicesLead: "Urządzenia tego konta. Każde ma tylko wiadomości otrzymane po swoim dołączeniu.",
    deviceAddedAt: (data: string): string => `urządzenie dodane ${data}`,
    thisDevice: "to urządzenie",
    devicesUnknown: "Nie udało się wczytać listy urządzeń.",
    revoke: "Odłącz",
    revokeTitle: "Odłączyć to urządzenie?",
    revokeBody:
      "Urządzenie opuszcza konto i wszystkie społeczności. Od następnego cyklu szyfrowania nie odczyta nowych wiadomości. Zachowuje to, co już ma, do następnego połączenia. Wtedy wylogowuje się i usuwa swoje dane.",
    revokeHonest: "Odłączenie blokuje odczyt od następnego cyklu szyfrowania. Urządzenie zachowuje to, co już ma, do następnego połączenia. Wtedy wylogowuje się i usuwa swoje dane.",
    revoking: "Odłączanie urządzenia…",
    revoked: "Urządzenie zostało odłączone.",
    revokePending: "podczas odłączania",
    revokeServerUnsupported: "Ten serwer nie może odłączać urządzeń.",
    revokeSelf: "To urządzenie nie może się samo odłączyć. Zrób to na innym urządzeniu.",
    ajuda: "Pomoc i diagnostyka",
    diagnostics: "Dziennik diagnostyczny",
    diagnosticsNote:
      "Przechowuje 200 ostatnich zdarzeń tej sesji, bez wiadomości i bez twojego tekstu. Jest usuwany po zamknięciu aplikacji. Skopiuj go, aby zgłosić problem.",
    diagnosticsCopy: "Skopiuj dziennik",
    blocked: "Zablokowani",
    blockedNote: "Lista trafia na twoje pozostałe urządzenia. Urządzenie ze starą wersją aplikacji jej nie zna.",
    blockedEmpty: "Nie zablokowano jeszcze nikogo.",
    blockedSince: (data: string): string => `od ${data}`,
    privacidade: "Prywatność",
    oQueGuarda: "Co przechowuje aplikacja",
    oQueGuardaTexto:
      "Wiadomości pozostają zaszyfrowane w sejfie tego urządzenia. Serwer nigdy nie ma ich w postaci jawnej. Dziennik diagnostyczny przechowuje 200 zdarzeń bez twojego tekstu i jest usuwany po zamknięciu aplikacji.",
    sincronizar: "Synchronizuj konto",
    sincronizarNota: "Ponownie prosi o społeczności, które się nie otwierają, i sprawdza znajomości oraz rozmowy. Nic nie usuwa.",
    aSincronizar: "Synchronizowanie…",
    repararSemLigacao: "Potrzebuje połączenia z serwerem.",
    repararNada: "Wszystkie społeczności się otwierają.",
    repararAmizadesFeito: "Sprawdzono znajomości.",
    repararFeito: (antes: number, depois: number): string =>
      depois === 0
        ? antes === 1
          ? "Wcześniej 1 społeczność się nie otwierała. Teraz się otwiera."
          : `Wcześniej ${antes} ${plural(antes, "społeczność się nie otwierała", "społeczności się nie otwierały", "społeczności się nie otwierało")}. Teraz otwierają się wszystkie.`
        : depois === 1
          ? "1 społeczność jest nadal zamknięta. Otworzy się, gdy ktoś z niej będzie online."
          : `${depois} ${plural(depois, "społeczność jest nadal zamknięta", "społeczności są nadal zamknięte", "społeczności jest nadal zamkniętych")}. Otworzą się, gdy ktoś z nich będzie online.`,
    diagnosticsCopied: "Skopiowano dziennik. Wklej go do zgłoszenia.",
    diagnosticsEmpty: "W tej sesji nie zarejestrowano jeszcze żadnych zdarzeń.",
    diagnosticsCount: (n: number): string => `${n} ${plural(n, "zdarzenie", "zdarzenia", "zdarzeń")}`,
    sobreVersao: (versao: string): string => `Orwell ${versao}`,
    codigoAberto: "Orwell jest projektem otwartoźródłowym, dostępnym na licencji AGPL-3.0.",
    codigoFonte: "Kod źródłowy",
    lockNow: "Wyloguj się",
    lockNote: "Zamyka sejf i zapomina sesję na tym urządzeniu. Konto zostaje i wraca po wpisaniu hasła.",
    memorizarSessao: "Nie wylogowuj mnie na tym urządzeniu",
    memorizarSessaoNota: "Gdy ta opcja jest włączona, Orwell otwiera się bez pytania o hasło. Aby znów pytał o hasło, wyłącz ją lub wyloguj się.",
    /** The desktop app on Linux, with no keyring. See `safeStorageProtege` in the main process. */
    memorizarSessaoSemPortaChaves:
      "To urządzenie nie ma otwartej bazy kluczy, więc Orwell nie zapisuje sesji. Nadal możesz zalogować się hasłem. Aby nie wylogowywać się, zainstaluj lub odblokuj GNOME Keyring albo KWallet i otwórz aplikację ponownie.",
    memorizarSessaoIndisponivel: "To urządzenie nie ma bezpiecznego miejsca, aby zapisać sesję.",
    sessaoNaoExpira: 'Gdy ta opcja jest włączona, sesja nie wygasa. Aby wygasła, wyłącz opcję "Nie wylogowuj mnie".',
    semPalavraPasse: "To konto nie ma hasła na tym urządzeniu. Aby móc się wylogować, ustaw hasło.",
    definirPalavraPasse: "Ustaw hasło",
    definirPalavraPasseNota: "Od teraz konto otwiera się na tym urządzeniu tym hasłem. Dzięki niemu możesz się wylogować. Konto zostaje i wraca po wpisaniu hasła.",
    palavraPasseDefinida: "Twoje konto ma teraz hasło na tym urządzeniu.",
    palavraPasseMudouNoutro:
      "Hasło do konta zostało zmienione na innym urządzeniu. Następnym razem otwórz konto nowym hasłem. Pliki zapisane wcześniej nadal otworzysz starym hasłem.",
    destroyAction: "Wymaż konto z tego urządzenia",
    destroyTitle: "Wymazać konto?",
    destroyBody: "Na serwerze nie ma kopii konta. Konto zostanie trwale usunięte.",
    destroyDetail:
      "Usuwa konto, społeczności, historię i zaproszenia z tego urządzenia. Nikt nie może ich przywrócić.",
    destroyConfirmLabel: 'Wpisz "wymaż", aby potwierdzić',
    destroyConfirmWord: "wymaż",
    destroyConfirm: "Wymaż na zawsze",
    destroySteps:
      "Przed usunięciem konto opuszcza wszystkie społeczności.",
    destroyOneTitle: "Wymazać konto z tego urządzenia?",
    destroyOneBody: "Konto pozostaje na twoich innych urządzeniach, razem ze społecznościami i znajomymi.",
    destroyOneDetail: "To urządzenie traci konto, wiadomości i pliki. To, co jest tylko na tym urządzeniu, przepadnie.",
    destroyOneListed: "To urządzenie pozostanie na liście urządzeń, dopóki nie usuniesz go na innym urządzeniu.",
    destroyBots: "Boty zainstalowane na tym urządzeniu opuszczą swoje społeczności.",
    destroyOneConfirm: "Wymaż z tego urządzenia",
    destroyUnknownBody: "To wymazuje konto tylko z tego urządzenia.",
    destroyUnknownDetail:
      "Jeśli to ostatnie urządzenie konta, konto opuszcza wszystkie społeczności i zostaje trwale usunięte.",
    destroyEverywhereAction: "Wymaż konto ze wszystkich urządzeń",
    destroyEverywhereTitle: "Wymazać konto ze wszystkich urządzeń?",
    destroyEverywhereDetail:
      "Konto opuszcza wszystkie społeczności. Twoje inne urządzenia wymażą swoją kopię przy następnym połączeniu.",
    destroyEverywhereConfirm: "Wymaż ze wszystkich urządzeń",
    destroyStepsJoin:
      "Dołączenie usuwa to konto z tego urządzenia. Najpierw konto informuje swoje kontakty i społeczności, kończy znajomości i opuszcza wszystkie społeczności. Jeśli parowanie się nie uda, nic nie zostanie usunięte.",
    destroyRetry: "Spróbuj ponownie",
    somPorTipo: "Osobny dźwięk dla każdego zdarzenia",
    somTipos: {
      directa: "Wiadomość prywatna",
      mencao: "Gdy ktoś cię oznaczy",
      canal: "Wiadomości w społecznościach",
      pedido: "Zaproszenie do znajomych",
      aceite: "Zaakceptowanie zaproszenia do znajomych",
      chamada: "Połączenie przychodzące",
      entrou: "Ktoś dołącza do pokoju głosowego",
      saiu: "Ktoś opuszcza pokój głosowy",
      ligado: "Nawiązanie połączenia",
      cotovelada: "Szturchnięcie",
      ticket: "Nowy ticket lub odpowiedź",
      publicacao: "Nowy post znajomego",
      actualizacao: "Dostępna aktualizacja",
      "mic-silenciado": "Wyciszenie mikrofonu",
      "mic-ligado": "Włączenie mikrofonu",
      "tudo-silenciado": "Wyciszenie wszystkiego (mikrofonu i dźwięku)",
      "tudo-ligado": "Włączenie wszystkiego (mikrofonu i dźwięku)",
      "amigo-online": "Znajomy jest online",
      "sala-afk": "Przeniesienie do pokoju AFK",
      "a-chamar": "Połączenie wychodzące (oczekiwanie na odpowiedź)",
      "voz-perdida": "Zerwanie połączenia",
      movido: "Moderator przenosi cię do innego pokoju",
      "transmissao-iniciada": "Rozpoczęcie transmisji",
      "transmissao-terminada": "Zakończenie transmisji",
      "espectador-entrou": "Ktoś zaczyna oglądać twoją transmisję",
      "espectador-saiu": "Ktoś przestaje oglądać twoją transmisję",
    },
    somOuvirTipo: (nome: string): string => `Odsłuchaj: ${nome}`,
    somVibrar: "Wibracje w telefonie",
    somChamadaComOcupado: 'Dzwonek połączenia przy statusie "Zajęty" lub "Niewidoczny"',
    somNota: 'Te dźwięki dotyczą tylko tego urządzenia. Statusy "Zajęty" i "Niewidoczny" wyciszają je wszystkie oprócz połączeń.',
  },

  /** The card after sign-in that offers notifications (iOS push, 1.4.10). See `pt.ts`. */
  propostaDeAvisos: {
    titulo: "Włącz powiadomienia",
    texto: "Otrzymuj powiadomienia o prywatnych wiadomościach i rozmowach, także gdy aplikacja jest zamknięta. Powiadomienie nie zawiera nazwy ani tekstu.",
    ligar: "Włącz",
    agoraNao: "Nie teraz",
    iosTitulo: "Dodaj Orwell do ekranu początkowego",
    iosTexto: "Na iPhonie powiadomienia trafiają tylko do aplikacji na ekranie początkowym. W Safari stuknij Udostępnij, a potem Do ekranu początkowego.",
    iosConta: "Aplikacja na ekranie początkowym ma własne dane. Otwórz ją, wybierz Zaloguj się za pomocą innego urządzenia i dodaj ją z tego urządzenia.",
    entendido: "OK",
  },
  notifications: {
    title: "Orwell",
    reportCopy: "Nowe zgłoszenie w społeczności",
    reportDecision: (decisao: "suspensa" | "sem-accao" | "escondida"): string =>
      decisao === "suspensa"
        ? "Rozpatrzyliśmy twoje zgłoszenie: konto zostało zawieszone."
        : decisao === "escondida"
          ? "Rozpatrzyliśmy twoje zgłoszenie: społeczność jest ukryta w Odkrywaj."
          : "Rozpatrzyliśmy twoje zgłoszenie: bez działań.",
    reportDecisionVias: "Jeśli się nie zgadzasz, napisz na orwell.eu@proton.me, skieruj sprawę do sądu lub złóż skargę do ANACOM.",
    newMessage: (room: string): string => `Nowa wiadomość w pokoju ${room}`,
    // With "Show names and text" off, or a room whose name is not known yet: no identifier, ever (12/11/2026).
    novaMensagem: "Masz nową wiadomość",
    newNotice: "Masz nowe powiadomienie",
    amigoOnline: (nome: string): string => `Użytkownik ${nome} jest online`,
    amigoOnlineDiscreto: "Znajomy jest online",
    abrirConversa: "Otwórz konwersację",
    amigoNaVoz: (nome: string, sala: string): string => `${nome} dołącza do pokoju głosowego ${sala}`,
    amigoNaVozDiscreto: "Znajomy dołączył do pokoju głosowego",
    amigoNoEcra: (nome: string, sala: string): string => `${nome} udostępnia ekran w pokoju ${sala}`,
    amigoNoEcraDiscreto: "Znajomy zaczął udostępniać ekran",
    amigoNaComunidade: (nome: string, canal: string): string => `${nome} dołącza do społeczności ${canal}`,
    amigoNaComunidadeDiscreto: "Znajomy dołączył do społeczności",
    // The room or channel name is not decrypted yet: the person, never the identifier (16/11/2026).
    amigoNaVozSemSala: (nome: string): string => `${nome} dołącza do pokoju głosowego`,
    amigoNoEcraSemSala: (nome: string): string => `${nome} udostępnia swój ekran`,
    amigoNaComunidadeSemNome: (nome: string): string => `${nome} dołącza do jednej z twoich społeczności`,
    juntarMe: "Dołącz",
    ver: "Oglądaj",
    abrir: "Otwórz",
    agoraMesmo: "przed chwilą",
    maisAmigosOnline: (n: number): string => `+${n} ${plural(n, "znajomy", "znajomych", "znajomych")} online`,
    maisAvisos: (n: number): string => `+${n} ${plural(n, "powiadomienie od znajomego", "powiadomienia od znajomych", "powiadomień od znajomych")}`,
  },

  invite: {
    title: "Link zaproszenia",
    expiresIn: "Wygasa za",
    usesFor: "Liczba użyć:",
    expiry1h: "1 godzinę",
    expiry1d: "1 dzień",
    expiry7d: "7 dni",
    expiryNever: "Nigdy",
    uses1: "1 osoba",
    uses5: "5 osób",
    uses25: "25 osób",
    usesUnlimited: "Bez limitu",
    yourLink: "Twój link",
    qrAlt: "Kod QR zaproszenia",
    linkCare:
      "Ustaw krótki czas ważności i małą liczbę użyć.",
    /** Desktop build only: an https link opens the browser, not this window. */
    desktopNote:
      "Na komputerze ten link otwiera się w przeglądarce. W aplikacji Orwell otwórz go z rozmowy.",
    waitingNote: "Przez ten link można dołączyć tylko wtedy, gdy to urządzenie jest online.",
    copyLink: "Kopiuj link",
    creating: "tworzenie…",
    createLink: "Utwórz link",
    linkCopied: "skopiowano link",
    activeTitle: "Aktywne zaproszenia",
    /* An invitation that ran out of time is not an invitation never made.
       See the Portuguese note: only expiry removes one from this list. */
    activeEmpty: "Brak aktywnych zaproszeń.",
    revoke: "Unieważnij",
    revoked: "Zaproszenie unieważnione.",
    neverExpires: "nigdy nie wygasa",
    expiresAt: (when: string): string => `wygasa ${when}`,
    /* How many times an invite was used, as the server counts it (1.4.5). */
    usesOf: (uses: number, maxUses: number | null): string =>
      uses === 0
        ? maxUses === null
          ? "Jeszcze nieużyty · bez limitu"
          : `Jeszcze nieużyty · 0 z ${maxUses} ${plural(maxUses, "użycia", "użyć", "użyć")}`
        : maxUses === null
          ? `Użyty ${uses} ${plural(uses, "raz", "razy", "razy")} · bez limitu`
          : `${uses} z ${maxUses} ${plural(maxUses, "użycia", "użyć", "użyć")}`,

    /* The invitation the page was opened with. It never joins by itself. */
    gateWaiting: "Masz oczekujące zaproszenie. Zaloguj się lub utwórz konto, aby je otworzyć.",
    gateInvalid: "Ten link zaproszenia jest nieprawidłowy. Poproś nadawcę o nowy link.",
    arrivedTitle: "Zaproszenie do społeczności",
    /* "The link says": the channel name is written into the link by its sender
       and is not verified. See the Portuguese note. */
    arrivedBody: (channel: string, server: string, quem?: string): string =>
      quem ? `Zaproszenie od użytkownika ${quem} do społeczności "${channel}" na serwerze ${server}. Nazwy mogą być fałszywe. Potwierdzisz je dopiero po dołączeniu. Czy chcesz poprosić o dołączenie?` : `Zaproszenie do społeczności "${channel}" na serwerze ${server}. Nazwa może być fałszywa. Potwierdzisz ją dopiero po dołączeniu. Czy chcesz poprosić o dołączenie?`,
    arrivedBodyUnnamed: (server: string): string =>
      `Zaproszenie do społeczności na serwerze ${server}. Nazwę społeczności zobaczysz dopiero po dołączeniu. Czy chcesz poprosić o dołączenie?`,
    arrivedMismatch: (appeared: string, named: string): string =>
      `Podczas oczekiwania na społeczność "${named}" pojawiła się społeczność "${appeared}". Jeśli dołączono przez link, podana w nim nazwa nie była prawdziwa.`,
    arrivedNote: "Osoby w społeczności zobaczą twój adres. Osoba, która utworzyła link, musi być online, aby cię wpuścić.",
    arrivedAccept: "Dołącz",
    arrivedDecline: "Nie teraz",
    otherServer: (theirs: string, mine: string): string =>
      `To zaproszenie pochodzi z serwera ${theirs}. Twoje konto jest na serwerze ${mine}. Możesz używać tylko zaproszeń ze swojego serwera.`,
    alreadyIn: (name: string): string => `Jesteś już w społeczności ${name}.`,
    alreadyInOpaco: "Jesteś już w tej społeczności.",
    arrivedMismatchOpaco: "Podczas oczekiwania na społeczność z zaproszenia pojawiła się inna społeczność. Sprawdź, gdzie dołączono.",
  },

  menu: {
    open: "Otwórz",
    joinCall: "Dołącz do rozmowy",
    joinVideo: "Dołącz do rozmowy wideo",
    invite: "Zaproś…",
    leaveCall: "Opuść rozmowę",
    properties: "Właściwości",
    renameRoom: "Zmień nazwę",
    /* "Mover" on the phone (option B): the cascade that replaces dragging. */
    mover: "Przenieś",
    moverParaCima: "Przenieś wyżej",
    moverParaBaixo: "Przenieś niżej",
    moverParaCategoria: "Do kategorii",
    renameRoomTitle: "Zmień nazwę pokoju",
    closeRoom: "Zamknij pokój",
    leave: "Opuść społeczność",
    remove: "Usuń społeczność",
    joinRoom: "Dołącz",
    newRoom: "Nowy pokój",
    newCategory: "Nowa kategoria",
    markRead: "Oznacz jako przeczytane",
    markReadDirect: "Oznacz jako przeczytane",
    renameCategory: "Zmień nazwę kategorii",
    criarSalaNaCategoria: "Utwórz pokój",
    categoryVisibility: "Kto widzi tę kategorię",
    deleteCategory: "Usuń kategorię",
  },

  roomSheet: {
    title: "Właściwości pokoju",
    lead: "Nazwa i kategoria zmieniają się dla wszystkich członków.",
    save: "Zapisz",
    saving: "Zapisywanie…",
    saved: "Zapisano właściwości pokoju.",
  },

  newRoom: {
    title: "Nowy pokój",
    lead: "Pokój w tej społeczności. Wszyscy członkowie społeczności widzą wszystkie pokoje.",
    nameLabel: "Nazwa",
    namePlaceholder: "Ogłoszenia",
    categoryLabel: "Kategoria",
    categoryPlaceholder: "Zostaw puste, aby nie grupować",
    kindLabel: "Rodzaj",
    kindText: "Tekst",
    kindVoice: "Głos",
    kindTickets: "Tickety",
    kindFeed: "Tablica",
    feedNote: "W tym pokoju są tylko posty, bez czatu. Posty publikują osoby, które mogą pisać w pokoju. Moderatorzy przypinają i ukrywają posty oraz blokują komentarze.",
    kindPolls: "Ankiety",
    pollsNote: "W tym pokoju są tylko ankiety, bez czatu. Każda ankieta ma własne komentarze. Ankiety tworzą osoby, które mogą pisać w pokoju.",
    kindVagas: "Join us",
    vagasNote: "Ten pokój pokazuje stronę z rolami dla wolontariuszy, bez czatu. Jest tylko do odczytu dla wszystkich.",
    ticketsNote:
      "Każda prośba o pomoc to ticket z własnym statusem.",
    note: "Ukrycie pokoju tylko porządkuje listę. Wszyscy członkowie społeczności mogą go czytać.",
    nameRequired: "Pokój musi mieć nazwę.",
    create: "Utwórz",
    creating: "Tworzenie…",
    created: "Utworzono pokój.",
    afkLabel: "Pokój AFK",
    afkNote: "Osoby, które pozostają wyciszone w pokoju głosowym, trafiają tu automatycznie. Społeczność może mieć tylko jeden pokój AFK.",
    privateLabel: "Pokój prywatny",
    privateOn: "Ten pokój widzą tylko założyciel, administratorzy i osoby, którym dasz dostęp. Wybierasz je w sekcji Dostęp.",
    privateOff: "Wszyscy członkowie społeczności widzą ten pokój.",
  },

  salaPrivada: {
    copiadaPor: (nome: string): string => `Skopiowane przez: ${nome}. Bez podpisu autora.`,
    cadeado: "Pokój prywatny",
    acesso: "Dostęp",
    acessoTitulo: (sala: string): string => `Kto widzi pokój ${sala}`,
    acessoLead: "Założyciel i administratorzy zawsze widzą ten pokój. Daj dostęp rolom lub osobom.",
    sempre: "Zawsze ma dostęp",
    fundador: "Założyciel",
    admins: "Administratorzy",
    cargos: "Role",
    pessoas: "Osoby",
    semCargos: "Ta społeczność nie ma jeszcze ról.",
    guardar: "Zapisz",
    aGuardar: "Zapisywanie…",
    guardado: "Dostęp zapisany.",
    porActualizar: (n: number): string =>
      `${n} ${plural(n, "osoba musi", "osoby muszą", "osób musi")} zaktualizować Orwella, aby widzieć ten pokój.`,
    tornarPrivada: "Ustaw jako prywatną",
    abrirATodos: "Otwórz dla wszystkich",
    eliminarTexto: "Pokój i jego wiadomości znikną u wszystkich. Tej operacji nie można cofnąć.",
    eliminada: (sala: string): string => `Usunięto "${sala}" wraz z wiadomościami.`,
    confirmarPrivadaTitulo: (categoria: string): string => `Ustaw kategorię ${categoria} jako prywatną`,
    confirmarPrivadaTexto:
      "Pokoje tej kategorii zobaczą tylko założyciel, administratorzy i role tej kategorii. Stare wiadomości przechodzą razem z pokojami. Członkowie, którzy mogli je wcześniej czytać, zachowują kopie na swoich urządzeniach.",
    confirmarAbrirTitulo: (sala: string): string => `Otwórz pokój ${sala} dla wszystkich`,
    confirmarAbrirTexto:
      "Wszyscy członkowie społeczności zobaczą ten pokój. Wszystkie jego stare wiadomości staną się widoczne dla wszystkich członków. Nie można ich ponownie ustawić jako prywatne.",
    confirmar: "Potwierdź",
    cancelar: "Anuluj",
  },

  soLeitura: {
    menu: "Kto pisze",
    title: "Kto pisze w tym pokoju",
    lead: "Każdy członek społeczności może czytać ten pokój. Wybierz, kto w nim pisze.",
    note: "Tę zasadę stosują aplikacje, a nie szyfrowanie. Zmieniona aplikacja nadal może wysyłać wiadomości. Aplikacje innych członków ich nie pokazują.",
    label: "Tylko do odczytu",
    rolesLabel: "Role, które mogą pisać",
    adminNote: "Administratorzy społeczności zawsze mogą pisać.",
    noRoles: "Ta społeczność nie ma jeszcze ról. Pisać mogą tylko administratorzy.",
    open: "Każdy członek może pisać w tym pokoju.",
    closed: "Tylko administratorzy i wybrane role mogą pisać. Pozostali członkowie mogą czytać i dodawać reakcje.",
    semEscrita: "Tylko niektóre role mogą pisać w tym pokoju.",
    save: "Zapisz",
    saving: "Zapisywanie…",
    saved: (sala: string): string => `Zapisano, kto pisze w ${sala}.`,
  },

  tickets: {
    /** The act a message carries, said in the language of who reads (20/11/2026). */
    actoAbriu: (assunto: string): string => `Otwarto ticket: ${assunto}`,
    actoFechou: (assunto: string): string => (assunto ? `Zamknięto ticket "${assunto}".` : "Zamknięto ten ticket."),
    actoEmCurso: (assunto: string): string =>
      assunto ? `Zmieniono status ticketu "${assunto}" na "W trakcie".` : "Zmieniono status tego ticketu na \"W trakcie\".",
    actoReabriu: (assunto: string): string => (assunto ? `Ponownie otwarto ticket "${assunto}".` : "Ponownie otwarto ten ticket."),
    title: "Tickety",
    empty: "W tym pokoju nie ma jeszcze ticketów.",
    emptyHint: "Otwórz ticket, aby poprosić o pomoc. Widzą go wszyscy członkowie tej społeczności.",
    open: "Otwórz ticket",
    subjectLabel: "Temat",
    subjectPlaceholder: "np. Zepsuta drukarka",
    subjectRequired: "Ticket musi mieć temat.",
    create: "Otwórz",
    creating: "Otwieranie…",
    stateOpen: "Otwarty",
    stateWorking: "W trakcie",
    stateClosed: "Zamknięty",
    filterAll: "Wszystkie",
    openedBy: (quem: string): string => `Otwarty przez ${quem}`,
    attendedBy: (quem: string): string => `${quem} obsługuje ten ticket`,
    unattended: "Nieobsłużony",
    take: "Przejmij",
    release: "Zrezygnuj",
    close: "Zamknij ticket",
    reopen: "Otwórz ponownie",
    delete: "Usuń ticket",
    deleteTitle: (assunto: string): string => `Usunąć ticket "${assunto}"?`,
    deleteConfirm: "Ticket znika z listy u wszystkich członków. Nie można go ponownie otworzyć. Kto już go przeczytał, nadal zna jego treść.",
    replyPlaceholder: "Odpowiedz w tym tickecie",
    send: "Odpowiedz",
    back: "Powrót do listy",
    count: (n: number): string => `${n} ${plural(n, "wiadomość", "wiadomości", "wiadomości")}`,
    noSubject: "Ticket bez tematu",
    noSubjectHint:
      "Pierwsza wiadomość tego ticketu jest sprzed twojego dołączenia do społeczności. Nie możesz jej zobaczyć.",
    partial:
      "Może tu brakować ticketów otwartych przed twoim dołączeniem do społeczności.",
    note: "Wszyscy członkowie społeczności mogą czytać tickety.",
  },

  newCategory: {
    title: "Nowa kategoria",
    lead: "Grupuje pokoje na liście. Po jej utworzeniu przeciągnij do niej pokoje.",
    nameLabel: "Nazwa",
    namePlaceholder: "Zarządzanie",
    nameRequired: "Kategoria musi mieć nazwę.",
    note: "Usunięcie kategorii nie usuwa jej pokoi.",
    create: "Utwórz",
    creating: "Tworzenie…",
    created: "Utworzono kategorię. Przeciągnij do niej pokoje.",
  },

  categoryProperties: {
    title: "Kto widzi tę kategorię",
    lead: "Wybierz, kto widzi pokoje w tej kategorii.",
    note: "Ukrycie jedynie porządkuje listę. Wszyscy członkowie społeczności nadal mogą czytać te pokoje. Aby oddzielić rozmowy, utwórz osobną społeczność.",
    audienceLabel: "Kto to widzi",
    everyoneOption: "Wszyscy",
    adminsOption: "Tylko administratorzy",
    rolesOption: "Wybrane role",
    rolesLabel: "Role",
    everyone: "Każdy członek społeczności",
    adminNote:
      "Administratorzy zawsze widzą wszystkie kategorie.",
    defaultRoomNote: "Domyślny pokój jest zawsze widoczny.",
    noRoles:
      "Ta społeczność nie ma jeszcze ról. Utwórz je we właściwościach społeczności.",
    noRolesYet: "Ta społeczność nie ma jeszcze ról.",
    creating: "Tworzenie…",
    save: "Zapisz",
    saving: "Zapisywanie…",
    saved: (categoria: string): string => `Zapisano, kto widzi ${categoria}.`,
    hides: (salas: number): string =>
      salas === 0
        ? "Żaden pokój jeszcze nie znika z listy: ograniczenie obejmie pokoje, które dodasz do tej kategorii."
        : `${salas} ${plural(salas, "pokój znika", "pokoje znikają", "pokoi znika")} z listy osób bez tych ról.`,
    hidesFromNonAdmins: (salas: number): string =>
      salas === 0
        ? "Żaden pokój jeszcze nie znika z listy: ograniczenie obejmie pokoje, które dodasz do tej kategorii."
        : `${salas} ${plural(salas, "pokój znika", "pokoje znikają", "pokoi znika")} z listy osób, które nie administrują społecznością.`,
  },

  /** The Members tab of channel properties (1.4.11). */
  membrosDaComunidade: {
    titulo: "Członkowie",
    procurar: "Szukaj członków",
    procurarRotulo: "Szukaj po nazwie lub adresie",
    ordenar: "Sortuj według",
    porCargo: "Rola",
    porNome: "Nazwa",
    porEntrada: "Dołączenie",
    contagem: (n: number): string => `${n} ${plural(n, "członek", "członków", "członków")}`,
    nenhum: "Żaden członek nie ma takiej nazwy.",
    online: "Online",
    offline: "Offline",
    fundador: "Założyciel",
    entrou: (data: string): string => `Dołączenie: ${data}`,
    antesDe: (data: string): string => `Tutaj przed ${data}`,
    entradaDesconhecida: "Data dołączenia nieznana",
    tu: "Ty",
    silenciadoAte: (hora: string): string => `Przerwa do ${hora}`,
    cargos: "Role",
    semCargos: "Brak ról",
    darCargo: "Nadaj rolę",
    darCargoRotulo: (nome: string): string => `Nadaj rolę: ${nome}`,
    tirarCargo: (cargo: string, nome: string): string => `Odbierz rolę ${cargo}: ${nome}`,
    accoes: (nome: string): string => `Działania: ${nome}`,
    verPerfil: "Otwórz profil",
    mensagem: "Wyślij wiadomość",
    silenciar: "Nałóż przerwę",
    levantarSilencio: "Zakończ przerwę",
    expulsar: "Wyrzuć",
    banir: "Zbanuj",
    fechar: "Zamknij",
    cargoDado: "Rola nadana.",
    cargoTirado: "Rola odebrana.",
    soCargosAbaixo: "Możesz nadawać i odbierać tylko role poniżej twojej najwyższej roli.",
  },
  /** The Moderation tab of channel properties (1.4.11): timeouts and slow mode. */
  moderacaoDaComunidade: {
    silenciadosTitulo: "Przerwy",
    silenciadosNota:
      "Osoba z przerwą nie może pisać, edytować ani reagować w tej społeczności. Urządzenia pozostałych członków ukrywają to, co napisze.",
    versoesAntigas: "Osoby ze starszą wersją aplikacji mogą tego nie przestrzegać, dopóki jej nie zaktualizują.",
    nenhumSilenciado: "Nikt nie ma przerwy.",
    silenciarAlguem: "Nałóż przerwę członkowi",
    escolherPessoa: "Członek",
    escolherPessoaRotulo: "Wyszukaj członka, któremu chcesz nałożyć przerwę",
    restante: (tempo: string): string => `zostało: ${tempo}`,
    ate: (hora: string): string => `do ${hora}`,
    por: (nome: string): string => `nałożona przez ${nome}`,
    levantar: "Zakończ",
    aLevantar: "Kończenie…",
    levantado: "Przerwa zakończona.",
    dialogoTitulo: (nome: string): string => `Przerwa dla ${nome}`,
    dialogoCorpo: "Na jak długo? Ta osoba może czytać, ale do końca przerwy nie może tu pisać, edytować ani reagować.",
    duracoes: ["10 minut", "1 godzina", "1 dzień", "1 tydzień"],
    outra: "Inny",
    outraRotulo: "Czas trwania",
    unidadeMinutos: "minuty",
    unidadeHoras: "godziny",
    unidadeDias: "dni",
    maximo: "Najdłuższa przerwa to 28 dni.",
    confirmar: "Nałóż przerwę",
    aSilenciar: "Zapisywanie…",
    silenciado: (nome: string, hora: string): string => `${nome} ma przerwę do ${hora}.`,
    lentoTitulo: "Tryb powolny",
    lentoNota: "Każdy członek czeka tyle czasu między dwiema wiadomościami w pokoju. Moderatorzy i osoby, które zarządzają pokojem, nie czekają.",
    sala: "Pokój",
    salaRotulo: (sala: string): string => `Tryb powolny w #${sala}`,
    desligado: "Wyłączony",
    segundos: (n: number): string => `${n} ${plural(n, "sekunda", "sekundy", "sekund")}`,
    minutos: (n: number): string => `${n} ${plural(n, "minuta", "minuty", "minut")}`,
    horas: (n: number): string => `${n} ${plural(n, "godzina", "godziny", "godzin")}`,
    dias: (n: number): string => `${n} ${plural(n, "dzień", "dni", "dni")}`,
    lentoGuardado: "Tryb powolny zapisany.",
    semSalas: "Ta społeczność nie ma pokoi tekstowych, w których możesz zmienić tryb powolny.",
    banimentosLink: "Zbanowane osoby są w zakładce Bany.",
    abrirBanimentos: "Otwórz Bany",
  },
  /** What the writing bar says about timeouts and slow mode (1.4.11). */
  escritaModerada: {
    silenciado: (hora: string): string => `Masz przerwę w tej społeczności do ${hora}. Możesz czytać, ale nie możesz pisać.`,
    lento: (tempo: string): string => `Tryb powolny jest włączony: jedna wiadomość co ${tempo}.`,
    espera: (segundos: number): string => `Możesz znowu pisać za ${segundos} ${plural(segundos, "sekundę", "sekundy", "sekund")}.`,
  },
  roomProperties: {
    title: "Właściwości społeczności",
    lead: "Nazwa i ikona, które widzą wszyscy. Zmieniają się u każdego członka.",
    nameLabel: "Nazwa",
    topicLabel: "Opis",
    topicPlaceholder: "Do czego służy ta społeczność",
    pickIcon: "Wybierz ikonę",
    clearIcon: "Usuń",
    iconTooBig: "Nie można użyć tego obrazu. Wybierz inny.",
    nameRequired: "Społeczność musi mieć nazwę.",
    discard: "Odrzucić zmiany?",
    save: "Zapisz",
    saving: "Zapisywanie…",
    saved: "Zapisano właściwości.",
    readOnly: "Tylko administratorzy społeczności mogą to zmienić.",
    noOwner:
      "Ta społeczność nie ma administratora. Dopóki tak jest, każdy członek może zmieniać te właściwości.",
    claim: "Przejmij administrację",
    claimed: "Od teraz administrujesz tą społecznością.",
    roleFounder: "Założyciel",
    roleAdmin: "Administrator",
    seccoesLabel: "Sekcje właściwości",
    seccoes: {
      geral: "Ogólne",
      salas: "Pokoje",
      cargos: "Role",
      membros: "Członkowie",
      convites: "Zaproszenia",
      moderacao: "Moderacja",
      banimentos: "Bany",
    },
    salasNota: 'Aby utworzyć pokój, użyj opcji "Nowy pokój" w menu społeczności. Aby zmienić nazwę pokoju lub go zamknąć, otwórz menu tego pokoju.',
    convitesBreve: 'Tutaj pojawi się lista zaproszeń do społeczności wraz z czasem ważności i liczbą użyć każdego z nich. Aby zaprosić kogoś teraz, wybierz "Zaproś" w menu społeczności.',
    banimentos: {
      titulo: "Bany",
      vazia: "Nikt nie ma bana w tej społeczności.",
      desde: (data: string, por: string): string => `Ban od ${data}, nałożony przez ${por}`,
      levantar: "Cofnij bana",
      aLevantar: "Cofanie…",
    },
    denuncias: {
      titulo: "Zgłoszenia",
      vazio: "Nikt jeszcze niczego nie zgłosił w tej społeczności.",
      nota: "Każde zgłoszenie przychodzi bez nazwy osoby, która je wysłała. Serwer również je otrzymał.",
      aLer: "Wczytywanie zgłoszeń…",
      motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Inne" },
      pessoaRotulo: "Zgłoszona osoba",
      canalRotulo: "Społeczność",
      salaRotulo: "Pokój",
      provaRotulo: "Dowód",
      notaRotulo: "Notatka",
      mensagensRotulo: "Wiadomości",
      porAbrir: (n: number): string =>
        n === 1
          ? "1 zgłoszenie czeka. Dotrze, gdy urządzenie z kluczem konta będzie online."
          : `${n} ${plural(n, "zgłoszenie czeka", "zgłoszenia czekają", "zgłoszeń czeka")}. Dotrą, gdy urządzenie z kluczem konta będzie online.`,
      nova: "Nowe",
      verificada: "Zweryfikowane",
      naoVerificada: "Niezweryfikowane",
      denunciada: "Zgłoszona wiadomość",
      semTexto: "Brak tekstu.",
      anexo: (nome: string, tipo: string): string => `Załącznik: ${nome} (${tipo})`,
    },
  },

  /**
   * An invite link opened in the browser before there is an open account (1.4.11).
   * People join a community only by opening its link: this is what the gate says.
   */
  ligacaoDeConvite: {
    gateWaiting: "Otwarto link zaproszenia do społeczności. Zaloguj się lub utwórz konto, a dołączysz do niej.",
    abrirNaApp: "Otwórz w aplikacji Orwell",
    continuarNoBrowser: "Kontynuuj w przeglądarce",
    abrirSempreNaApp: "Zawsze otwieraj linki zaproszenia w aplikacji",
    aAbrirApp: "Otwieranie aplikacji Orwell...",
    obterApp: "Pobierz aplikację Orwell",
    /** The download page, on the same server as this web app. */
    caminhoDasTransferencias: "/transferencias/",
    entrarTitulo: (nome: string): string => `Dołączyć do ${nome}?`,
    entrarTituloSemNome: "Dołączyć do tej społeczności?",
    entrarCorpo: (servidor: string): string =>
      `Otwarto link zaproszenia do społeczności na serwerze ${servidor}. Jeśli dołączysz, osoby w społeczności zobaczą twój adres i twój profil.`,
    entrarCorpoSemNome: (servidor: string): string =>
      `Otwarto link zaproszenia do społeczności na serwerze ${servidor}. Nazwę społeczności zobaczysz dopiero po dołączeniu. Jeśli dołączysz, osoby w społeczności zobaczą twój adres i twój profil.`,
  },

  prompts: {
    createRoomTitle: "Utwórz społeczność",
    nameLabel: "Nazwa",
    namePlaceholder: "ogólny",
    /** A friend link (an invite to Orwell) opened by somebody who is not in the Orwell community (1.4.5). */
    amigoEntrarTitulo: "Dołączyć do społeczności Orwella?",
    amigoEntrarCorpo:
      "Ten link to zaproszenie do Orwella. Nie jesteś w społeczności Orwella. Dołączyć teraz? Potem otworzy się profil osoby, która wysłała link.",
    amigoEntrarSim: "Dołącz",
    friendTitle: "Dodaj znajomego",
    personLabel: "Adres użytkownika",
    personPlaceholder: "@abc…:serwer",
    friendHint: "Otwiera profil tej osoby. Tam wyślesz zaproszenie do znajomych, z krótką wiadomością, jeśli chcesz.",
    friendConfirm: "Zobacz profil",
    seatDone: "Ta osoba jest teraz w społeczności.",
    seatAlready: "Ta osoba była już w społeczności.",
    cancel: "Anuluj",
    confirm: "Potwierdź",
  },

  confirmar: {
    cancelar: "Anuluj",
    descartarCorpo: "Twoje zmiany zostaną utracone.",
    /** Leaving something written and not sent (L-7, L-11, 1.4.20). */
    discardWritten: "Odrzucić to, co zostało napisane?",
    discardWrittenBody: "Napisany tutaj tekst zostanie utracony.",
    descartar: "Odrzuć",
  },

  convidar: {
    title: (canal: string): string => `Zaproś do ${canal}`,
    modosLabel: "Jak zaprosić",
    modoEndereco: "Za pomocą adresu",
    modoLink: "Za pomocą linku",
    modoMeter: "Dodaj teraz",
    enderecoAccao: "Wyślij zaproszenie",
    /** By address (12/2026): the person is seated at once, and the message says who invited them. */
    enderecoHint: "Ta osoba dołącza od razu i nie musi niczego akceptować. Dostaje wiadomość z informacją, kto ją zaprosił.",
    meterHint:
      "Osoba dołącza od razu, bez akceptacji. Widzi wiadomości od teraz, nie wcześniejsze.",
    meterAccao: "Dodaj teraz",
    meterPorProvar: "Dołączenie nie zostało jeszcze potwierdzone. Nic się nie zmieniło. Spróbuj ponownie za chwilę.",
    meterEspera: "Ta osoba została dodana przed chwilą. Poczekaj chwilę i spróbuj ponownie.",
    meterSemAparelho:
      "Ta osoba jest już w społeczności. Jedno z jej urządzeń dołączy, gdy się połączy.",
    escolherCanal: "Do której społeczności chcesz zaprosić?",
    /** The Orwell community (1.4.4): the invite is a link to Orwell, to the community and to your profile (1.4.5). */
    orwellTitulo: "Zaproś do Orwella",
    orwellCorpo:
      "Wyślij ten link znajomej osobie. Link otwiera Orwella. Ta osoba zakłada konto i dołącza do społeczności Orwella. Potem widzi twój profil.",
    orwellLigacao: "Twój link zaproszenia",
  },

  rooms: {
    /** The names rooms are born with, in the language of who reads (20/11/2026). */
    nomesDeOrigem: {
      geral: "ogólny",
      anuncios: "ogłoszenia",
      conversa: "czat",
      voz: "głosowy",
      apresentacoes: "przedstaw się",
      avarias: "błędy",
    },
    dropBefore: (nome: string): string => `Upuść tutaj, aby umieścić przed: ${nome}`,
    dropInCategory: (nome: string): string => `Upuść tutaj, aby dodać na końcu kategorii ${nome}`,
    dragCategory: (nome: string): string => `Przeciągnij kategorię ${nome} wraz z jej pokojami`,
    dropCategoryBefore: (nome: string): string => `Upuść tutaj, aby umieścić przed: ${nome}`,
    dropCategoryAfter: (nome: string): string => `Upuść tutaj, aby umieścić za: ${nome}`,
    categoryOrderPartial: (nomes: string): string => `Kolejność w ${nomes} się nie zmieniła. Przeciągnij ponownie.`,
    closedTitle: "Zamknięte",
    reopen: "otwórz ponownie",
    reopenTitle: (nome: string): string => `Pokaż ponownie: ${nome}`,
    reopened: (nome: string): string => `Pozycja ${nome} wróciła na listę.`,
    remove: "usuń",
    removeTitle: (nome: string): string => `Usuń ${nome}`,
    removeRoomTitle: (nome: string): string => `Usunąć "${nome}"?`,
    removeConfirm:
      "Pokój zniknie u wszystkich. Tej operacji nie można cofnąć. Jego wiadomości trafią do pokoju domyślnego.",
    removeAction: "Usuń pokój",
    removeVoiceNote: "Osoby, które rozmawiają w tym pokoju, opuszczą rozmowę.",
    removePollsNote: "Jego ankiety zostaną usunięte u wszystkich.",
    removed: (nome: string): string => `Usunięto "${nome}". Dotychczasowe wiadomości można przeczytać w pokoju domyślnym.`,
    closed: (nome: string): string => `Zamknięto "${nome}". Nic nie zostało usunięte.`,
    closedDefault:
      "Zamknięto pokój domyślny. Wiadomości bez pokoju nadal tam trafiają. Nic nie zostało usunięte.",
    showAgain: "Pokaż ponownie",
    mergeCategoryTitle: "Połączyć dwie kategorie?",
    mergeCategoryConfirm: (nome: string, quantos: number): string =>
      `Istnieje już kategoria o nazwie "${nome}". ${quantos === 1 ? "Pokój zostanie tam przeniesiony" : `${quantos} ${plural(quantos, "pokój zostanie tam przeniesiony", "pokoje zostaną tam przeniesione", "pokoi zostanie tam przeniesionych")}`}, a obie kategorie połączą się w jedną.`,
    mergeCategoryAction: "Połącz",
    categoryRenamed: (de: string, para: string): string => `"${de}" nazywa się teraz "${para}".`,
    categoryDeleted: (nome: string, quantos: number): string =>
      quantos === 0
        ? `Usunięto kategorię "${nome}".`
        : `Usunięto kategorię "${nome}". ${quantos === 1 ? "Pokój zostaje na liście." : `${quantos} ${plural(quantos, "pokój zostaje", "pokoje zostają", "pokoi zostaje")} na liście.`}`,
    categoryUndo: "Cofnij",
    categoryRestored: (nome: string): string => `Kategoria "${nome}" wróciła razem z pokojami.`,
    categoryRestoredEmpty: (nome: string): string => `Kategoria "${nome}" wróciła.`,
    // English does not agree the verb with the number; the parameter stays for the signature.
    categoryPartial: (nomes: string, _quantos: number): string =>
      `Nie udało się zmienić kategorii dla: ${nomes}. Sprawdź połączenie i spróbuj ponownie.`,
  },

  voiceMove: {
    group: "Przenieś do innego pokoju",
    menu: "Przenieś do",
    noCategory: "Brak kategorii",
    back: "Powrót",
    disconnect: "Rozłącz z rozmowy",
    disconnected: (nome: string): string => `Rozłączono ${nome} z rozmowy.`,
    disconnectedYou: (quem: string): string => `${quem} rozłączył cię z rozmowy.`,
    personTitle: (nome: string): string => `Przeciągnij ${nome} do innego pokoju lub kliknij, aby wybrać`,
    personMenuTitle: (nome: string): string => `Opcje dla ${nome}`,
    dropTitle: (sala: string): string => `Upuść tutaj, aby przenieść do ${sala}`,
    to: (sala: string): string => `Przenieś do ${sala}`,
    sent: (nome: string, sala: string): string => `Przeniesiono ${nome} do ${sala}.`,
    notMoved: (nome: string): string => `Nie przeniesiono ${nome}. Aplikacja tej osoby może jeszcze nadrabiać zaległości.`,
    notDisconnected: (nome: string): string => `Nie rozłączono ${nome}. Aplikacja tej osoby może jeszcze nadrabiać zaległości.`,
    moved: (quem: string, sala: string): string => `${quem} przeniósł cię do ${sala}.`,
    outraSala: "inny pokój głosowy",
  },

  formatacao: {
    barra: "Styl tekstu",
    negrito: "Pogrubienie",
    italico: "Kursywa",
    rasurado: "Przekreślenie",
    codigo: "Kod",
    coberto: "Ukryty tekst",
    dica: (nome: string, tecla: string): string => `${nome} (${tecla})`,
  },

  largar: {
    zona: "Upuść pliki tutaj, aby dołączyć je do wiadomości.",
  },

  /*
    The limits of a new account, said only when an action is refused (1.4.16, F21).
    The time left is short and always rounded up, never zero.
  */
  limitesDaConta: {
    minutos: (n: number): string => `${n} min`,
    horas: (n: number): string => `${n} h`,
    dias: (n: number): string => `${n} ${plural(n, "dzień", "dni", "dni")}`,
    porque: "Dlaczego ten limit?",
    consultar: "Zobacz limity",
    pedirAmizade: "Wyślij zaproszenie do znajomych",
  },

  emoji: {
    open: "Emoji",
    title: "Emoji",
    searchLabel: "Wyszukaj emoji po nazwie",
    searchPlaceholder: "Szukaj…",
    recents: "Często używane",
    results: "Wyniki",
    noResults: "Nie znaleziono emoji o takiej nazwie.",
    close: "Zamknij",
    tom: (nome: string) => `Kolor skóry: ${nome}`,
    tomTitulo: "Kolor skóry",
    tons: ["Domyślny", "Jasny", "Średnio jasny", "Średni", "Średnio ciemny", "Ciemny"] as readonly string[],
    categorias: {
      rostos: "Twarze",
      gestos: "Gesty i osoby",
      natureza: "Natura",
      comida: "Jedzenie i napoje",
      actividades: "Aktywności",
      viagens: "Podróże i miejsca",
      objectos: "Obiekty",
      simbolos: "Symbole",
      bandeiras: "Flagi",
    },
  },

  /** Mod+K, "Go to" (1.4.16). Everything it searches is on this device. */
  saltar: {
    titulo: "Przejdź do",
    campo: "Przejdź do pokoju, społeczności lub osoby",
    vazio: "Nic nie pasuje.",
    recentes: "Ostatnie",
    tipos: { sala: "Pokój", comunidade: "Społeczność", pessoa: "Osoba" },
    /** The community name in brackets: a proper name after "w" would need the locative case. */
    salaEm: (sala: string, comunidade: string): string => sala + " (społeczność " + comunidade + ")",
    ajuda: "Enter otwiera. Esc zamyka.",
  },

  personProfile: {
    openHint: (name: string): string => `Zobacz profil użytkownika ${name}`,
    title: (name: string): string => `Profil użytkownika ${name}`,
    postsListLabel: (name: string): string => `Posty użytkownika ${name}`,
    back: "Powróć do profilu",
    message: "Wiadomość",
    unknown:
      "Nie mamy jeszcze nazwy ani zdjęcia tej osoby. Pojawią się, gdy ta osoba udostępni je w społeczności, w której oboje jesteście.",
    emptyTitle: "Nic do przeczytania od tej osoby.",
    emptyBody:
      'Nie dotarły jeszcze żadne posty tej osoby. Wybierz "Poproś o posty", aby o nie poprosić.',
    askPosts: "Poproś o posty",
    askPostsHint: (name: string): string =>
      `Prosi ${name} o 30 ostatnich postów. Działa tylko wtedy, gdy ${name} jest online. Może to potrwać minutę. Starsze posty nie wrócą.`,
    askPostsSent: (name: string): string => `Wysłano prośbę do ${name}. Posty pojawią się, gdy dotrą.`,
    friendsTab: "Znajomi",
    friendsListLabel: (name: string): string => `Znajomi użytkownika ${name}`,
    backFromPage: "Wróć",
    tabsLabel: (name: string): string => `Sekcje profilu ${name}`,
    postsTab: "Posty",
    sharedTab: "Wspólne",
    friendsHidden: (name: string): string => `${name} nie pokazuje listy znajomych.`,
    friendsOnlyFriends: (name: string): string => `Lista znajomych ${name} jest widoczna tylko dla znajomych ${name}.`,
    friendsEmpty: (name: string): string => `Lista znajomych użytkownika ${name} jest pusta.`,
    sharedListLabel: (name: string): string => `Wspólne społeczności z ${name}`,
    sharedLoading: "Wyszukiwanie wspólnych społeczności.",
    sharedEmpty: "Nie macie wspólnych społeczności.",
    deafNote: (name: string): string => `To urządzenie nie może czytać postów użytkownika ${name}.`,
  },


  salaDeVotacoes: {
    nova: "Nowa ankieta",
    semAbertas: "Nie ma otwartych ankiet.",
    semFechadas: "Nie ma zamkniętych ankiet.",
    separadores: "Stan ankiet",
    abertas: "Otwarte",
    fechadas: "Zamknięte",
    deQuem: (nome: string, quando: string): string => `${nome}, ${quando}`,
    soLeitura: "W tym pokoju możesz jedynie głosować. Osoby z odpowiednią rolą tworzą ankiety.",
    eliminadaPeloAutor: "Ankieta usunięta przez jej autora.",
    eliminadaPorModeracao: "Ankieta usunięta przez moderację.",
    semPoder: "Ankieta osoby, która nie ma uprawnień do tworzenia ankiet.",
  },
  /*
    The comment thread under each poll (12/2026). A comment is a message of the polls
    room that answers the poll. STE100: short sentences, one word for one thing.
  */
  comentariosDaVotacao: {
    botao: (total: number): string => (total === 0 ? "Skomentuj" : `${total} ${plural(total, "komentarz", "komentarze", "komentarzy")}`),
    titulo: (pergunta: string): string => `Komentarze: ${pergunta}`,
    vazio: "Nie ma komentarzy. Napisz pierwszy.",
    campo: "Napisz komentarz",
    enviar: "Wyślij",
    responder: "Odpowiedz",
    responderA: (nome: string): string => `Odpowiedz: ${nome}`,
    aResponderA: (nome: string): string => `Odpowiadasz: ${nome}.`,
    cancelarResposta: "Anuluj odpowiedź",
    apagar: "Usuń",
    apagarDe: (nome: string): string => `Usuń komentarz: ${nome}`,
    apagarTitulo: "Usunąć ten komentarz?",
    apagarDeQuem: (nome: string): string => `Usunąć komentarz: ${nome}?`,
    apagarConfirmar: "Komentarz zniknie dla wszystkich członków. Osoby, które już go przeczytały, mogą go pamiętać.",
    apagadoPeloAutor: "Komentarz usunięty przez autora.",
    apagadoPorModeracao: "Komentarz usunięty przez moderację.",
    aEnviar: "Wysyłanie.",
    falhou: "Komentarz nie został wysłany.",
    tentarDeNovo: "Spróbuj ponownie",
    descartar: "Odrzuć",
    fechar: "Zamknij",
    soLeitura: "Nie możesz pisać w tym pokoju. Możesz czytać komentarze.",
  },

  votacao: {
    /* The New poll sheet, in the official community only (1.4.13). */
    avisoContasNovas: "W oficjalnej społeczności konta młodsze niż 5 dni nie mogą głosować.",
    criar: "Utwórz ankietę",
    titulo: "Nowa ankieta",
    perguntaLabel: "Pytanie",
    perguntaPlaceholder: "O co chcesz zapytać?",
    opcaoLabel: (numero: number): string => `Opcja ${numero}`,
    opcaoPlaceholder: "Odpowiedź",
    acrescentar: "Dodaj opcję",
    retirarOpcao: (numero: number): string => `Usuń opcję ${numero}`,
    opcoesCheias: (maximo: number): string => `Limit opcji to ${maximo}.`,
    confirmar: "Utwórz",
    nota: "Wszyscy tutaj widzą oddane głosy. Ustaw termin, a ankieta zamknie się sama, gdy czas minie.",
    votosVisiveis: "głosy są widoczne",
    votosVisiveisAjuda:
      "Wszyscy członkowie społeczności widzą, jak głosuje każda osoba.",
    total: (quantos: number): string => `${quantos} ${plural(quantos, "głos", "głosy", "głosów")}`,
    semVotos: "Nikt jeszcze nie zagłosował.",
    votarEm: (opcao: string): string => `Zagłosuj na ${opcao}`,
    retirarVoto: (opcao: string): string => `Wycofaj głos na ${opcao}`,
    /*
      Built with a loop and without `join`, like the Portuguese one: the brand
      boundary goes through ALL the catalogue's functions and calls them with a
      sample string. One that only knows how to work on an array breaks that audit.
    */
    quemVotou: (nomes: string[], restantes = 0): string => {
      let lista = ""
      for (let indice = 0; indice < nomes.length; indice += 1) {
        const nome = nomes[indice] ?? ""
        if (indice === 0) lista = nome
        else if (indice === nomes.length - 1 && restantes === 0) lista = `${lista} i ${nome}`
        else lista = `${lista}, ${nome}`
      }
      return restantes > 0 ? `${lista} i jeszcze ${restantes} ${plural(restantes, "osoba", "osoby", "osób")}` : lista
    },
    votoFalhou: "nie udało się zagłosować",
    linhaDeOpcao: (numero: number, texto: string): string => `${numero}. ${texto}`,
    linhaDoPrazo: (quando: string): string => `Ankieta zamyka się: ${quando}.`,
    prazoLabel: "Termin zakończenia",
    prazoSem: "Bez terminu",
    prazoDuracao: "Czas trwania",
    prazoData: "Data i godzina",
    duracaoLabel: "Jak długo pozostanie otwarta",
    unidadeHoras: "godz.",
    unidadeDias: "dni",
    dataLabel: "Zamyka się",
    prazoPassado: "Wybierz godzinę, która jeszcze nie minęła.",
    prazoLongo: (dias: number): string => `Termin zakończenia nie może być dłuższy niż ${dias} dni.`,
    fechaEm: (quando: string): string => `Kończy się: ${quando}`,
    fechouEm: (quando: string): string => `Zakończona: ${quando}`,
    fechada: "Ankieta zakończona",
    fechar: "Zakończ ankietę",
    fecharFeito: "Ta ankieta jest zamknięta.",
    eliminar: "Usuń ankietę",
    eliminarTitulo: "Usunąć tę ankietę?",
    eliminarConfirmar: "Ankieta zniknie ze społeczności i ze strony ankiet, a głosy przestaną się liczyć. Kto już ją widział, ten widział.",
    eliminarDeQuem: (nome: string): string => `Usunąć ankietę autorstwa ${nome}?`,
  },

  comunicarErro: {
    botao: "Zgłoś błąd",
    titulo: "Zgłoś błąd",
    descricao: "Co się stało?",
    descricaoAjuda: "Opisz, co się stało i co było widać. Nie wpisuj haseł.",
    detalhes: "Dołącz szczegóły techniczne",
    oQueVai: "Zostaną wysłane tylko te dane:",
    versao: (v: string): string => `Wersja aplikacji: ${v}`,
    plataforma: (p: string): string => `Typ: ${p === "electron" ? "aplikacja desktopowa" : p === "pwa" ? "zainstalowana aplikacja (PWA)" : "wersja przeglądarkowa"}`,
    sistema: (s: string, b: string): string => `System i przeglądarka: ${s}, ${b}`,
    lingua: (l: string): string => `Język: ${l}`,
    erros: (n: number): string => (n === 0 ? "Kody błędów: brak" : `Kody błędów (ostatnie ${n}):`),
    ligacao: (l: string): string => `Połączenie: ${l}`,
    sincronia: (s: string): string => `Synchronizacja: ${s}`,
    registo: "Dołączony jest także dziennik: czas, kody zdarzeń oraz miejsca wystąpienia błędów.",
    nuncaVai: "Nigdy nie wysyłamy: treści wiadomości, nazw społeczności, adresów innych osób, kluczy ani zawartości sejfu.",
    contacto: "Zezwól na kontakt",
    contactoAjuda: "Gdy to zaznaczysz, wyślemy też twój adres, abyśmy mogli ci odpowiedzieć.",
    enviar: "Wyślij",
    aEnviar: "Wysyłanie…",
    enviado: "Otrzymaliśmy zgłoszenie. Dziękujemy. Czytamy wszystkie zgłoszenia.",
    fechar: "Zamknij",
  },
  crashSignal: {
    titulo: "Automatyczny sygnał awarii",
    interruptor: "Wysyłaj sygnał, gdy aplikacja zatrzyma się z powodu błędu",
    nota: "Jeśli aplikacja zatrzyma się z powodu błędu lub zamknie się podczas używania, przy kolejnym uruchomieniu wyśle krótki sygnał. Zawiera on wersję aplikacji, etap, na którym działanie zostało przerwane, rodzaj urządzenia (telefon, komputer lub aplikacja desktopowa) oraz kilka liczników. Nie zawiera treści wiadomości, nazw ani adresów. To urządzenie wysyła maksymalnie trzy takie sygnały dziennie.",
    ultimo: (quando: string): string => `Ostatni sygnał, wysłano ${quando}:`,
    nenhum: "To urządzenie nie wysłało jeszcze sygnału.",
  },
  legal: {
    privacidade: "Prywatność",
    termos: "Regulamin",
    privacidadeUrl: "https://orwell.pt/privacy.html",
    termosUrl: "https://orwell.pt/terms.html",
    idadeEAceitacao: "Aby korzystać z aplikacji Orwell, musisz mieć ukończone 16 lat. Tworząc konto, akceptujesz Regulamin.",
  },
  comoFunciona: {
    titulo: "Jak działa Orwell",
    lead: "Sześć zasad opisujących, co dzieje się wewnątrz aplikacji Orwell. Każda z własną ilustracją.",
    cartaoLead: "Sześć krótkich zasad z ilustracjami. Pokazują, co wie o tobie serwer, co zostaje tylko na twoim urządzeniu i dlaczego Orwell działa właśnie w ten sposób.",
    ver: "Zobacz, jak to działa",
    lerMais: "Czytaj więcej",
    lerMenos: "Zwiń",
    umaContaChega: "Jedno konto wystarczy na wszystkie twoje urządzenia.",
    carteiro: {
      titulo: "Serwer to listonosz, który nie potrafi czytać",
      resumo: "Twoja wiadomość opuszcza urządzenie zamknięta w kopercie. Serwer odczytuje tylko adres społeczności i dostarcza kopertę.",
      mais: [
        "W innych komunikatorach wiadomość trafia na serwer otwarta. Firma przechowuje jej treść oraz dane o tym, kto, do kogo i kiedy ją napisał.",
        "Serwer Orwell przechowuje zamkniętą kopię dla osób, które były offline. Klucz otwierający kopertę istnieje wyłącznie na urządzeniach uczestników rozmowy.",
        "Nazywa się to szyfrowaniem end-to-end. Jednym końcem jest twoje urządzenie, a drugim urządzenie osoby, która czyta. Wszystko pomiędzy widzi tylko koperty.",
      ],
      desenho: "W innej aplikacji serwer otwiera wiadomość i zachowuje jej treść. W Orwellu serwer widzi wyłącznie zamkniętą kopertę oraz adres społeczności.",
      outraApp: "Inna aplikacja",
      orwell: "Orwell",
      ana: "Ana",
      rui: "Rui",
      ola: '"hej"',
      servidor: "serwer",
      leEGuarda: 'czyta i przechowuje "hej"',
      soAMorada: "widzi tylko adres społeczności",
      nota: ["Klucz otwierający tę", "kopertę istnieje wyłącznie na", "urządzeniach Any i Rui."],
    },
    chave: {
      titulo: "Konto to klucz, a nie e-mail z hasłem",
      resumo: "Gdy tworzysz konto, twoje urządzenie generuje klucz. Twój adres to skrót tego klucza, a serwer zna wyłącznie ten skrót.",
      mais: [
        "Klucz jest przechowywany w sejfie na urządzeniu. Hasło otwiera ten sejf i nigdy nie opuszcza urządzenia.",
        "Nikt poza tobą nie zna hasła, nawet serwer. Jeśli je zapomnisz, zaloguj się ponownie za pomocą innego urządzenia powiązanego z kontem i ustaw nowe.",
        "Plik eksportu to twoje konto. Każdy, kto ma ten plik i hasło, ma dostęp do konta. Chroń go tak, jak chronisz paszport.",
        "Serwer cię nie zna. Nie przechowuje twojego imienia, e-maila, numeru telefonu ani zdjęcia. Twoja nazwa i zdjęcie są przesyłane w zaszyfrowanych kopertach, wyłącznie do twoich znajomych.",
      ],
      desenho: "Klucz tworzy adres. Zarówno klucz, jak i wiadomości zostają w sejfie na urządzeniu. Hasło otwiera sejf. Serwer zna tylko adres.",
      oTeuAparelho: "twoje urządzenie",
      cofre: "sejf",
      chaveDaConta: "klucz konta",
      chavesDosCanais: "klucze społeczności",
      mensagensLidas: "przeczytane wiadomości",
      palavraPasse: "hasło",
      abre: "otwiera",
      resumoDaChave: "skrót klucza",
      endereco: "@duarte:orwell.pt",
      soIsto: "serwer: tylko tyle",
      semVolta: ["nie da się", "cofnąć"],
    },
    cofre: {
      titulo: "Sejf to jedyne miejsce, w którym istnieje historia",
      resumo: "Twoje urządzenie otwiera każdą wiadomość i zapisuje ją w zaszyfrowanym sejfie. Serwer przechowuje zamkniętą kopertę przez kilka dni, a potem ją usuwa.",
      mais: [
        "Klucze społeczności zmieniają się z każdą wiadomością, jak mechanizm zapadkowy, który obraca się tylko do przodu. Gdy urządzenie otwiera wiadomość, zużywa klucz przypisany do tego miejsca.",
        "Dlatego nie możesz ponownie poprosić serwera o już przeczytaną wiadomość. Jeśli stracisz sejf, stracisz też wiadomości.",
        "Nazywa się to utajnianiem z wyprzedzeniem (forward secrecy). Jeśli ktoś wykradnie dzisiejsze klucze, nie odczyta tego, o czym rozmawiano wczoraj.",
        'Wyszukiwanie działa lokalnie na twoim urządzeniu, wewnątrz sejfu. Opcja "Zamknij rozmowę" tylko ją ukrywa, ale nie usuwa.',
      ],
      desenho: "Sejf na urządzeniu przechowuje przeczytane wiadomości. Serwer przechowuje tylko zamknięte koperty przez kilka dni. Klucz społeczności zmienia się z każdą wiadomością i nie cofa się.",
      oTeuAparelho: "twoje urządzenie",
      cofre: "sejf",
      mensagensEmClaro: "przeczytane wiadomości",
      cifrado: "zamknięty hasłem",
      servidor: "serwer",
      envelopes: "zamknięte koperty",
      unsDias: "tylko przez kilka dni",
      catraca: "klucz zmienia się z każdą wiadomością i nigdy się nie cofa",
    },
    canal: {
      titulo: "Społeczność to grupa ze zmieniającym się kluczem",
      resumo: "Członkowie społeczności dzielą wspólny klucz. Za każdym razem, gdy ktoś dołącza lub odchodzi, klucz się zmienia, a każda taka zmiana nazywa się epoką.",
      mais: [
        "Osoba dołączająca do społeczności nie widzi wcześniejszej rozmowy. Zaproszenie daje miejsce w bieżącej epoce i nie ma klucza do poprzednich. Tablica i tickety docierają, ponieważ pozostali członkowie wysyłają je ponownie.",
        "Usunięcie osoby odbywa się na poziomie szyfrowania. Klucz się zmienia, a usunięta osoba nie ma już do niego dostępu. Ani serwer, ani zmodyfikowana aplikacja nie są w stanie tego obejść.",
        "Usunięcie społeczności nie usuwa wiadomości. Każdy przechowuje swoje wiadomości we własnym sejfie.",
        "Protokół grupowy to MLS (RFC 9420). Szyfrowanie jest hybrydowe i postkwantowe: aby złamać wiadomość, trzeba złamać obie połówki.",
      ],
      desenho: "Oś epok w społeczności. Rui dołącza w epoce 3 i czyta wiadomości od tego momentu. Nie odczytuje epok 1 i 2. Gdy Ana odchodzi, epoka zmienia się na 5 i Ana przestaje odczytywać wiadomości.",
      tempo: "czas",
      cadaCirculo: "każde kółko to epoka: nowy klucz grupy",
      ruiEntra: "Rui dołącza: to jego miejsce",
      anaSai: "Ana odchodzi",
      ruiLe: "Rui widzi wiadomości od tego miejsca",
      ruiNaoLe: "Rui tego nie widzi: to było wcześniej",
      anaLeu: "Ana widziała dotąd i zachowuje starsze wiadomości",
      anaNaoLe: "Ana tego nie widzi",
    },
    aparelhos: {
      titulo: "Jedno konto, wiele urządzeń",
      resumo: "Każde urządzenie ma własny klucz, a klucz konta go podpisuje.",
      mais: [
        "Wszystkie aktywne urządzenia na koncie mają klucz konta. Każde z nich może dodawać i odłączać inne urządzenia. Odłączone urządzenie traci tę możliwość.",
        "Aby dodać urządzenie, sparuj je. Sekret trafia z ekranu wprost do aparatu, przez kod QR lub link, i nigdy nie przechodzi przez serwer. Na obu ekranach pojawiają się trzy słowa. Jeśli są takie same, nikt nie przechwycił połączenia.",
        "Zaimportowanie pliku konta na innym urządzeniu dodaje je z własnym kluczem. Pozostałe urządzenia nadal działają i widzą nowe urządzenie. Parowanie również dodaje urządzenie. Nie twórz nowego konta.",
        "Odłączenie urządzenia sprawia, że przestaje ono widzieć wiadomości od następnej epoki. Zachowuje to, co już miało, do momentu ponownego połączenia. Wtedy wylogowuje się i usuwa swoje dane.",
      ],
      desenho: "Klucz konta podpisuje klucze pozostałych urządzeń. Parowanie odbywa się przez serwer w tymczasowym sejfie, którego serwer nie otwiera. Oba urządzenia porównują trzy słowa.",
      principal: "urządzenie z kontem",
      chaveDaConta: "klucz konta",
      chaveDoAparelho1: "klucz urządzenia 1",
      soEste: "tylko to urządzenie eksportuje, dodaje i odłącza",
      novo: "nowe urządzenie",
      chaveDoAparelho2: "klucz urządzenia 2",
      assinada: "podpisany przez konto",
      semChaveDaConta: "bez klucza konta",
      servidor: "serwer",
      cofreTemporario: "tymczasowy sejf, zamknięty",
      segredo: "sekret trafia przez kod QR lub link, z ekranu do aparatu, nigdy przez serwer",
      seisPalavras: "oba ekrany pokazują trzy słowa: jeśli są takie same, nikt nie przechwycił połączenia",
    },
    servidor: {
      titulo: "Co widzi serwer",
      resumo: "Serwer widzi zamknięte koperty, adresy społeczności oraz adresy bez nazw. Nie widzi treści, autora ani głosu.",
      mais: [
        "Zna: jeden adres dla każdego konta, społeczności, do których należy każde konto, oraz liczbę urządzeń każdego konta. Widzi koperty o rozmiarze zaokrąglonym do bloków 512 bajtów i wie, z dokładnością do minuty, że ktoś napisał w społeczności.",
        "Nie zna: treści wiadomości, autora wiadomości, nazw, zdjęć, reakcji, wzmianek, załączników, głosu ani wideo. Nie ma hasła ani skrótu hasła.",
        "Znane ograniczenie: w prywatnej rozmowie oba adresy są częścią adresu tej rozmowy. Ktoś z dostępem do bazy danych serwera widzi, kto z kim rozmawia (tylko po adresach, bez nazw). Nie widzi jednak treści rozmowy. To kolejna rzecz, którą poprawimy w protokole.",
      ],
      desenho: "Dwie kolumny. Co serwer zna: adresy, społeczności, koperty tego samego rozmiaru, czas. Czego nie zna: treści, autora, nazw, głosu i wideo, hasła.",
      sabe: "Zna",
      naoSabe: "Nie zna",
      listaSabe: ["jeden adres na każde konto", "społeczności każdego konta", "koperty tych samych rozmiarów", "czas co do minuty"],
      listaNaoSabe: ["tekst", "kto to napisał", "nazwy i zdjęcia", "głos i wideo", "hasło"],
    },
  },


  musica: {
    partilharAudio: "Udostępnij dźwięk",
    partilharAudioAria: (aPartilhar: boolean): string =>
      aPartilhar ? "Udostępniasz dźwięk. Otwórz listę." : "Udostępnij dźwięk.",
    fechar: "Zamknij",
    fontes: "Skąd pochodzi dźwięk",
    fonte: (fonte: string): string => {
      switch (fonte) {
        case "separador":
          return "Karta przeglądarki"
        case "sistema":
          return "Dźwięk systemu"
        case "janela":
          return "Jedno okno lub aplikacja"
        default:
          return "Pliki lub lista"
      }
    },
    porqueNao: (codigo: string): string => {
      switch (codigo) {
        case "separador-sem-browser":
          return "Ta przeglądarka nie udostępnia dźwięku karty."
        case "sistema-so-na-app":
          return "Tylko w aplikacji desktopowej, na Windowsie lub macOS 14.2 lub nowszym."
        case "sistema-sem-browser":
          return "Ta przeglądarka nie udostępnia dźwięku systemu."
        case "separador-linux":
          return "Na Linuxie aplikacja nie ma dostępu do dźwięku karty."
        case "sistema-linux":
          return "Na Linuxie aplikacja nie ma dostępu do dźwięku systemu."
        case "janela-sem-browser":
          return "Żadna przeglądarka nie udostępnia dźwięku jednego okna. Tylko w aplikacji desktopowej, na Windowsie i macOS."
        case "janela-linux":
          return "Na Linuxie aplikacja nie ma dostępu do dźwięku jednego okna."
        default:
          return "Niedostępne w tej wersji."
      }
    },
    escolherFicheiros: "Wybierz pliki",
    escolherPasta: "Wybierz folder",
    formatos: "pliki .mp3, .m4a, .ogg, .flac albo .wav.",
    nenhumAudio: "Żaden z tych plików nie jest plikiem dźwiękowym. Wybierz pliki .mp3, .m4a, .ogg, .flac albo .wav.",
    listaVazia: "Ta lista jest pusta. Wybierz pliki do odtworzenia.",
    lista: "Lista",
    tocar: "Odtwórz",
    pausar: "Wstrzymaj",
    saltar: "Pomiń",
    baralhar: "Losowo",
    parar: "Zatrzymaj",
    pararAria: "Zakończ udostępnianie dźwięku",
    tocarEsta: (nome: string): string => `Odtwórz ${nome}`,
    remover: (nome: string): string => `Usuń ${nome} z listy`,
    /* The phone's way to reorder the list (option B): a finger cannot drag. */
    subir: (nome: string): string => `Przenieś ${nome} w górę`,
    aTocar: (nome: string): string => `Obecnie odtwarzane: ${nome}`,
    emPausa: "Muzyka wstrzymana",
    volumeLocal: "Głośność dla ciebie",
    volumeDaMusica: (nome: string): string => `Głośność muzyki ${nome}`,
    origem: (fonte: string): string => {
      switch (fonte) {
        case "separador":
          return "Karta przeglądarki"
        case "janela":
          return "Okno"
        default:
          return "Dźwięk systemu"
      }
    },
    escolherFonte: "Wybierz i udostępnij",
    aPartilharFonte: (origem: string): string => `Udostępniasz: ${origem}`,
    pararFonte: "Zatrzymaj ten dźwięk",
    notaDaFonte: (fonte: string, secretaria: boolean): string => {
      if (fonte === "separador") {
        return secretaria
          ? "Aplikacja nie ma kart. Wybierz okno przeglądarki. Przesyłany jest dźwięk całego systemu."
          : "Wybierz kartę w oknie wyboru przeglądarki. Pole dźwięku jest już zaznaczone. Inni nie widzą karty."
      }
      if (fonte === "janela") {
        return "Wybierz okno. System nie rozdziela dźwięku jednego okna: przesyłany jest dźwięk całego systemu. Inni nie widzą okna."
      }
      return secretaria
        ? "Przesyłane jest wszystko, co odtwarza komputer. Inni nie widzą ekranu."
        : 'Wybierz cały ekran i zaznacz pole "Udostępnij też dźwięk systemu". Inni nie widzą ekranu.'
    },
    ecoNaApp: "W aplikacji ten dźwięk może zawierać również głosy z rozmowy. Pozostali mogą słyszeć samych siebie z opóźnieniem. Aby temu zapobiec, wycisz dźwięk rozmowy.",
  },
  definicoesNovas: {
    sessao: "Sesja",
    bloquearSozinho: "Wygasanie sesji",
    bloquearSozinhoNota: "Jeśli nie używasz Orwella przez ten czas, sesja na tym urządzeniu się kończy. Aby wrócić, zaloguj się hasłem. Podczas rozmowy sesja się nie kończy.",
    tempoDeBloqueio: (minutos: number): string => (minutos === 0 ? "Nigdy" : minutos < 60 ? `${minutos} min` : `${minutos / 60} h`),
    pausar: "Wstrzymaj",
    pausarNota: "Wycisza na pewien czas wszystko oprócz rozmów.",
    duracaoDaPausa: (duracao: "1h" | "8h" | "amanha"): string =>
      duracao === "1h" ? "1 h" : duracao === "8h" ? "8 h" : "Do jutra",
    emPausaAte: (hora: string, amanha: boolean): string =>
      amanha ? `Wstrzymano do jutra, do ${hora}. Dzwonią tylko połączenia.` : `Wstrzymano do ${hora}. Dzwonią tylko połączenia.`,
    retomar: "Wznów",
    entrarSilenciado: "Dołączaj do rozmów z wyciszonym mikrofonem",
    ecraLigadoNaChamada: "Pozostaw ekran włączony podczas rozmowy",
    ecraLigadoNaChamadaNota: "Tylko gdy Orwell jest na wierzchu. Zużywa więcej energii.",
    camaraAparelho: "Urządzenie",
    camaraDoSistema: "Domyślna systemowa",
    camarasNenhuma: "Urządzenie nie ma podłączonej kamery.",
    camarasSemNome: 'Nazwy kamer pokażą się po jednorazowym otwarciu kamery. Użyj opcji "Podgląd kamery".',
    espelhar: "Lustrzane odbicie obrazu",
    espelharNota: "Tylko dla ciebie. Inni widzą cię normalnie.",
    previa: "Podgląd kamery",
    previaFechar: "Zamknij podgląd",
    previaFalhou: "Kamera nie została otwarta. Sprawdź uprawnienia systemu.",
    previaEmChamada: "Jesteś w rozmowie. Podgląd otworzy się, gdy połączenie dobiegnie końca.",
    quemMeEncontra: "Kto może mnie znaleźć",
    pedidosDeAmizade: "Kto może wysyłać mi zaproszenia do znajomych",
    regraDosPedidos: (regra: "todos" | "amigos-de-amigos" | "ninguem"): string =>
      regra === "todos" ? "Wszyscy" : regra === "amigos-de-amigos" ? "Znajomi znajomych" : "Nikt",
    pedidosNota:
      "Zaproszenie od kogoś spoza tej reguły nie pojawia się i nie wydaje dźwięku. Znajomi znajomych to osoby, z którymi dzielisz społeczność lub znajomego.",
    mostrarOnline: "Pokaż, gdy jestem online",
    mostrarOnlineNota: 'Gdy to jest wyłączone, inni zawsze widzą cię jako "Niewidoczny".',
    enviarRegisto: "Wyślij",
    aEnviarRegisto: "Wysyłanie…",
    registoEnviado: "dziennik wysłany, dziękujemy",
    enviarRegistoNota: '"Wyślij" wysyła dziennik do serwera, z twoim adresem i wersją aplikacji. Bez wiadomości. Serwer przechowuje go przez 30 dni.',
  },
  aneis: {
    away: "zaraz wracam",
  },
  overlayDeJogo: {
    titulo: "Nakładka gry",
    ligar: "Pokazuj nakładkę gry",
    nota: "Podczas rozmowy nakładka wyświetla pokój głosowy oraz to, kto mówi, na wierzchu gry. Pokazuje się tylko wtedy, gdy okno Orwella nie jest na pierwszym planie. Przeciągnij ją w inne miejsce. Kliknij dwukrotnie, aby przywrócić ją na środek.",
    /** On Linux the pill takes no mouse (Electron does not forward it): no drag. */
    notaLinux: "Podczas rozmowy nakładka wyświetla pokój głosowy oraz to, kto mówi, na wierzchu gry. Pokazuje się tylko wtedy, gdy okno Orwella nie jest na pierwszym planie. Na Linuxie pozostaje na środku u góry.",
    /** Linux on Wayland: a window cannot be placed or kept on top there. */
    semWayland: "W tej sesji Wayland Orwell nie może wyświetlić nakładki. Działa w sesji X11.",
    ecraInteiro:
      'Wyświetla się na wierzchu gier w oknie oraz na pełnym ekranie. Niektóre stare gry w trybie wyłącznego pełnego ekranu jej nie pokazują: dla nich wybierz "okno bez ramek".',
    opacidade: "Krycie tła",
    repor: "Przenieś na środek u góry",
    atalhoNota: 'Aby pokazać lub schować nakładkę podczas rozmowy, użyj skrótu z sekcji "Skróty klawiszowe".',
    entrou: "dołącza do pokoju",
    saiu: "wychodzi z pokoju",
  },
  copiarId: {
    de: (nome: string): string => `Skopiuj ID użytkownika ${nome}`,
    proprio: "Skopiuj swoje ID",
    copiado: "skopiowano ID",
  },
  silencio: {
    silenciar: "Wycisz powiadomienia",
    ativar: "Włącz powiadomienia",
    marca: "Powiadomienia wyciszone",
  },
  /** The keyboard shortcuts list (Mod+/) and what Esc and Shift+Esc say (1.4.16). */
  atalhos: {
    titulo: "Skróty klawiszowe",
    grupos: { navegacao: "Nawigacja", mensagens: "Wiadomości", formatacao: "Formatowanie", voz: "Głos" },
    salaAcima: "Przejdź do pokoju powyżej",
    salaAbaixo: "Przejdź do pokoju poniżej",
    saltar: "Przejdź do pokoju, społeczności lub osoby",
    marcarSala: "Oznacz pokój jako przeczytany",
    marcarComunidade: "Oznacz społeczność jako przeczytaną",
    estaLista: "Pokaż tę listę",
    editarUltima: "Edytuj swoją ostatnią wiadomość (gdy pole tekstowe jest puste)",
    responder: "Odpowiedz na wiadomość, która ma fokus",
    enviar: "Wyślij wiadomość",
    novaLinha: "Zacznij nową linię",
    lida: "Pokój oznaczony jako przeczytany.",
    comunidadeLida: "Społeczność oznaczona jako przeczytana.",
  },
  respostas: {
    responder: "Odpowiedz",
    aResponderA: "Odpowiedź dla",
    mencionar: "@ Wzmianka",
    mencionarLigado: "Autor zostanie oznaczony. Kliknij, aby to wyłączyć.",
    mencionarDesligado: "Autor nie zostanie oznaczony. Kliknij, aby to włączyć.",
    cancelar: "Anuluj odpowiedź",
    anuncio: (nome: string) => `Odpowiedź dla ${nome}. Esc anuluje.`,
    irPara: (nome: string) => `Przejdź do wiadomości od ${nome}`,
    imagem: "Obraz",
    vazia: "Wiadomość bez tekstu",
    apagada: "Oryginalna wiadomość została usunięta.",
    ausente: "Oryginalna wiadomość nie jest przechowywana na tym urządzeniu.",
    porCarregar: "Załaduj oryginalną wiadomość",
  },
  leitorDeEcra: {
    lista: (sala: string) => "Wiadomości w " + sala,
    linha: (quem: string, texto: string) => quem + ": " + texto,
    imagem: "obraz",
    ficheiro: "plik",
    votacao: "ankieta",
    spoiler: "ukryty tekst",
    muitas: (n: number) => n + " " + plural(n, "nowa wiadomość", "nowe wiadomości", "nowych wiadomości"),
  },
  etiquetas: {
    cargo: "rola",
    semAcesso: "brak-dostępu",
    seccaoCanais: "Społeczności",
    irParaSala: (nome: string) => `Otwórz pokój ${nome}`,
  },
  reaccoes: {
    reagir: "Reaguj",
    outra: "Dodaj inną reakcję",
    quem: (nomes: readonly string[], emoji: string) =>
      nomes.length === 1
        ? `Reakcja ${emoji}: ${nomes[0]}`
        : nomes.length <= 3
          ? `Reakcja ${emoji}: ${Array.from(nomes).slice(0, -1).join(", ")} i ${nomes[nomes.length - 1]}`
          : `Reakcja ${emoji}: ${Array.from(nomes).slice(0, 3).join(", ")} i ${nomes.length - 3} ${plural(nomes.length - 3, "inna osoba", "inne osoby", "innych osób")}`,
    rotulo: (emoji: string, n: number, minha: boolean) =>
      `${emoji}: ${n} ${plural(n, "reakcja", "reakcje", "reakcji")}${minha ? ", w tym twoja. Kliknij, aby usunąć." : ". Kliknij, aby dodać swoją."}`,
    falhou: "Nie udało się dodać reakcji. Spróbuj ponownie.",
    rapida: (emoji: string, minha: boolean) => (minha ? `Usuń ${emoji}` : `Dodaj ${emoji}`),
    verReaccoes: "Zobacz reakcje",
    titulo: "Reakcje",
    separador: (emoji: string, n: number) => `${emoji}: ${n} ${plural(n, "osoba", "osoby", "osób")}`,
    lista: (emoji: string) => `Kto zareagował ${emoji}`,
    fechar: "Zamknij",
    rapidasTitulo: "Szybkie reakcje",
    rapidasNota:
      "Te trzy pojawiają się po najechaniu na wiadomość oraz przy dłuższym przytrzymaniu. Pusty slot pokazuje emoji, którego używasz najczęściej.",
    casa: (n: number, emoji: string | null) => (emoji ? `Miejsce ${n}: ${emoji}. Kliknij, aby zmienić.` : `Miejsce ${n}: puste. Kliknij, aby wybrać.`),
    escolherCasa: (n: number) => `Szybka reakcja dla slotu ${n}`,
    limparCasa: (n: number) => `Wyczyść slot ${n}`,
    repor: "Użyj najczęściej używanych",
  },
  transmissao: {
    ecra: "Udostępnianie ekranu",
    musica: "Odtwarzanie muzyki",
    ambos: "Udostępnianie ekranu i muzyki",
    musicaDe: (nome: string): string => `${nome} odtwarza muzykę`,
  },
  contas: {
    mudar: "Przełącz konto",
    titulo: "Przełącz konto",
    lead: "Konto, które opuszczasz, pozostaje na tym urządzeniu zamknięte.",
    semNome: "Konto bez nazwy",
    abreSozinha: "Otwiera się bez pytania o hasło.",
    pedeFrase: "Pyta o hasło.",
    acrescentar: "Dodaj kolejne konto",
    acrescentarNota: "Tworzysz, importujesz lub parujesz kolejne konto. To konto pozostaje na tym urządzeniu.",
    nenhumaOutra: "Na tym urządzeniu nie ma jeszcze żadnego innego konta.",
  },
  juntar: {
    entrada: "Połącz z innym kontem",
    entradaNota: "Masz dwa konta? Połącz to konto z kontem głównym. To konto zniknie z tego urządzenia.",
    titulo: "Połącz z innym kontem",
    lead: "To urządzenie stanie się urządzeniem twojego konta głównego. To konto zostanie usunięte.",
    passa: "Co przechodzi: twoi znajomi i twoje społeczności dostają powiadomienie. Jednym kliknięciem dodają konto główne lub je zapraszają.",
    naoPassa: "Co nie przechodzi: historia, profil ani ustawienia.",
    assinado: "To konto podpisuje powiadomienie. Decydują osoby, które je otrzymają.",
    passos: "Trzy kroki: sparuj z kontem głównym, powiadom kontakty i społeczności, usuń to konto.",
    comecar: "Rozpocznij",
    avisando: "Aplikacja powiadamia twoje kontakty i społeczności.",
    apagando: "Aplikacja usunie to konto z urządzenia.",
    feitoTitulo: "Konta połączone",
    feito: (principal: string): string => `To urządzenie należy teraz do ${principal}. To konto zostało usunięte.`,
    feitoNota: "Twoje kontakty widzą powiadomienie, gdy otworzą aplikację.",
    continuar: "Kontynuuj",
    voltarAoInicio: "Powrót do początku",
  },
  barra: {
    lista: "Komendy",
    descricao: {
      me: "Napisz czynność w trzeciej osobie. Wyświetla się kursywą.",
      away: "Ustaw własny status. Bez tekstu polecenie go usuwa.",
      estado: "Ustaw własny status. Bez tekstu polecenie go usuwa.",
      nick: "Zmień swój pseudonim w tej społeczności. Bez tekstu polecenie go usuwa.",
      topic: "Zmień temat tej społeczności.",
      kick: "Usuń osobę z tej społeczności.",
    },
    meVazio: "Po /me napisz, co robisz.",
    estadoPosto: "Własny status został ustawiony.",
    estadoApagado: "Własny status został usunięty.",
    estadoLongo: (max: number): string => `Własny status może mieć maksymalnie ${max} znaków.`,
    estadoIndisponivel: "Nie możesz tu zmienić własnego statusu. Zrobisz to w profilu konta.",
    topicVazio: "Po /topic napisz temat.",
    topicPosto: "Temat został zmieniony.",
    kickVazio: "Po /kick napisz nazwę osoby.",
  },
  saiuDeBeta: {
    titulo: "Orwell wyszedł z bety.",
    texto:
      "Dziękujemy za testowanie Orwella. Zmieniliśmy sposób przechowywania rozmów, więc serwer wie teraz jeszcze mniej. Konta z bety nie przechodzą do nowej wersji. Przepraszamy: musisz utworzyć nowe konto.",
    criarContaNova: "Utwórz nowe konto",
  },

  salaAfk: {
    marca: "AFK",
    marcaTitulo: "Pokój AFK: brak głosu i brak tekstu.",
    semVozNemTexto: "Pokój AFK nie ma głosu ani tekstu.",
    movido: (minutos: number): string => `Mikrofon był wyciszony przez ${minutos} min. Przeniesiono cię do pokoju AFK.`,
    voltar: "Wróć",
    voltarPara: (sala: string): string => `Wróć do ${sala}`,
    fechar: "Zamknij powiadomienie",
    seccaoTitulo: "Pokój AFK",
    seccaoLead:
      "Osoby w pokoju głosowym z wyciszonym mikrofonem przechodzą do pokoju AFK automatycznie. Nie ma tam głosu ani tekstu.",
    salaLabel: "Pokój AFK",
    nenhuma: "Brak",
    tempoLabel: "Czas wyciszenia",
    minutos: (minutos: number): string => `${minutos} min`,
    guardar: "Zapisz",
    guardado: "Zapisano pokój AFK.",
    semSalasDeVoz: "Ta społeczność nie ma pokoi głosowych. Najpierw utwórz pokój głosowy.",
  },

  denunciar: {
    menu: "Zgłoś…",
    tituloPessoa: (nome: string): string => `Zgłoś ${nome}`,
    tituloMensagem: (nome: string): string => `Zgłoś wiadomość użytkownika ${nome}`,
    motivoLegenda: "Dlaczego zgłaszasz?",
    motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Inne (wymagana notatka)" },
    nota: "Notatka",
    notaObrigatoria: "Notatka (wymagana)",
    notaDica: "Opisz krótko, co się stało.",
    boaFe: "Potwierdzam, że w dobrej wierze uważam to zgłoszenie za dokładne i kompletne.",
    contactoLegenda: "Kontakt",
    nome: "Imię",
    email: "E-mail",
    contactoNota: "Opcjonalnie. Tylko my widzimy imię i e-mail.",
    previsualizacaoTitulo: "Co opuszcza urządzenie",
    previsualizacaoNota: "Tylko to opuszcza urządzenie. Edytowana wiadomość jest wysyłana w pierwotnej treści autora.",
    semMensagens: "Żadna wiadomość nie jest wysyłana. Wysyłany jest tylko adres danej osoby.",
    resumoTitulo: "Zgłoszenie zawiera również",
    rotulos: {
      pessoa: "Adres zgłoszonej osoby",
      canal: "Społeczność",
      sala: "Pokój",
      motivo: "Powód",
      nota: "Notatkę",
      boaFe: "Dobrą wiarę",
      contacto: "Dane kontaktowe",
      versao: "Wersję aplikacji",
    },
    boaFeConfirmada: "potwierdzono.",
    mostrarEnderecos: "Pokaż adresy",
    enderecosNota: "Adresy również trafiają do zgłoszenia.",
    passosRotulo: "Kroki zgłoszenia",
    passos: { motivo: "Powód", rever: "Sprawdź", enviar: "Wyślij" },
    passoFeito: "gotowe",
    denunciadaPilula: "Zgłoszono",
    avisoTitulo: "Zanim wyślesz",
    aPreparar: "Przygotowywanie zgłoszenia…",
    aviso: "Założyciel społeczności otrzyma kopię zgłoszenia bez twojej nazwy. W małej rozmowie może się domyślić, kim jesteś.",
    continuar: "Kontynuuj",
    voltar: "Powrót",
    enviar: "Wyślij zgłoszenie",
    aEnviar: "Wysyłanie…",
    enviada: "Wysłano zgłoszenie.",
  },

  chamadaEcraBloqueado: {
    avisoPwaIphone:
      "Na iPhonie zainstalowana aplikacja wyłącza mikrofon, gdy ekran jest zablokowany. Inni przestają cię słyszeć. Gdy odblokujesz ekran, mikrofon ponownie się włącza. Aby rozmawiać przy zablokowanym ekranie, otwórz Orwella w Safari.",
  },

  appDesactualizada: {
    titulo: "Zaktualizuj Orwella",
    texto: "Ta wersja Orwella jest nieaktualna. Nie może się połączyć. Pobierz nową wersję ze strony pobierania i zainstaluj ją.",
    textoWeb: "Ta wersja Orwella jest nieaktualna. Przeładuj stronę, aby pobrać nową wersję.",
    dadosFicam: "Twoje wiadomości i konto zostają na tym urządzeniu. Nowa wersja je otworzy.",
    descarregar: "Otwórz stronę pobierania",
    recarregar: "Przeładuj stronę",
  },
  contaSuspensa: {
    titulo: "Konto zawieszone",
    medida: "Podjęty środek: zawieszenie konta.",
    motivo: (motivo: string): string => `Powód: ${motivo}`,
    motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Inne" },
    duracao: (desde: string, ate: string): string => `Od ${desde} do ${ate}.`,
    ateARevisao: (desde: string): string => `Od ${desde}, do czasu ponownego rozpatrzenia.`,
    ambito: (texto: string): string => `Zakres: ${texto}`,
    factos: (texto: string): string => `Stan faktyczny: ${texto}`,
    origem: {
      denuncia: "Wynika ze zgłoszenia.",
      autoridade: "Wynika z polecenia organu.",
      operador: "Decyzja operatora.",
    },
    semMeiosAutomaticos: "Nie użyto środków automatycznych: sprawę przejrzał i ocenił człowiek.",
    norma: (texto: string): string => `Zasada lub klauzula: ${texto}`,
    viasTitulo: "Co możesz zrobić",
    notaRevisao: "Uwagi do ponownego rozpatrzenia",
    notaDica: "Napisz, dlaczego twoim zdaniem decyzja jest błędna.",
    pedirRevisao: "Poproś o ponowne rozpatrzenie",
    aEnviar: "Wysyłanie…",
    revisaoEnviada: "Wysłano prośbę o ponowne rozpatrzenie.",
    revisaoPedida: (quando: string): string => `Prośba o ponowne rozpatrzenie została wysłana: ${quando}.`,
    decisao: {
      mantida: "Ponowne rozpatrzenie: zawieszenie zostało utrzymane.",
      levantada: "Ponowne rozpatrzenie: zawieszenie zostało zniesione.",
    },
    notaDaDecisao: (nota: string): string => `Uwagi do decyzji: ${nota}`,
    tribunais: "Możesz zgłosić się do sądu.",
    anacom: "Możesz złożyć skargę do ANACOM, koordynatora ds. usług cyfrowych w Portugalii.",
    semAviso: "Nie udało się wczytać powiadomienia. Spróbuj ponownie później.",
    tentarOutraVez: "Spróbuj ponownie",
  },

  /* The Marketplace (official bots, 12/2026). See `screens/marketplace/`. */
  explore: {
    title: "Odkrywaj",
    lead: "Publiczne społeczności na tym serwerze. Wiadomości i pokoje pozostają zaszyfrowane.",
    searchLabel: "Szukaj społeczności",
    sortLabel: "Sortuj społeczności",
    sort: { tendencias: "Popularne", novas: "Nowe", membros: "Najwięcej członków" },
    members: (n: number): string => (n === 1 ? "Około 1 członka" : `Około ${n.toLocaleString("pl-PL")} ${plural(n, "członka", "członków", "członków")}`),
    emptyTitle: "Nie ma jeszcze publicznych społeczności",
    emptyBody: "Społeczności są prywatne. Założyciele mogą dodać swoją do Odkrywaj we Właściwościach.",
    noMatchTitle: "Żadna społeczność nie pasuje",
    noMatchBody: "Sprawdź pisownię lub spróbuj innego słowa.",
    errorTitle: "Nie udało się otworzyć Odkrywaj",
    tryAgain: "Spróbuj ponownie",
    join: "Dołącz",
    open: "Otwórz",
    joining: "Dołączanie",
    close: "Zamknij",
    report: "Zgłoś",
    switchLabel: "Odkrywaj lub Marketplace",
    /** The official community's card (1.4.13): kept by the server, public on purpose. */
    oficialDescricao: "Oficjalna społeczność Orwella.",
    /* The community properties, Invites tab (1.4.9). The privacy wording lives only in `privacy`, so it can change in one place. */
    linksTitle: "Linki zaproszenia",
    linksLead: "Link pozwala dołączyć od razu, nawet gdy nikt ze społeczności nie jest online.",
    linkCreate: "Utwórz link zaproszenia",
    membersVisible: "Każdy, kto ma link, widzi, kim są członkowie.",
    linkCopy: "Kopiuj",
    linkCopied: "Skopiowano",
    linkRemove: "Usuń",
    linkExpires: (data: string): string => `Działa do ${data}`,
    linksNone: "Nie ma jeszcze linków zaproszenia.",
    /* The Invites tab, redesigned (1.4.15): how long a new link works, the new link, and the list. */
    linksNoneHint: "Utwórz link powyżej. Link działa najwyżej przez 30 dni. Możesz go usunąć w każdej chwili.",
    expiryLabel: "Link działa przez",
    expiryDays: (dias: number): string => `${dias} ${plural(dias, "dzień", "dni", "dni")}`,
    linkNewTitle: "Nowy link",
    linkNewHint: "Skopiuj go i wyślij osobom, które chcesz zaprosić.",
    linksActive: "Aktywne linki",
    linkMadeBy: (quem: string, data: string): string => `Utworzono ${data}, autor: ${quem}`,
    sectionTitle: "Odkrywaj",
    statePrivate: "Prywatna. Tej społeczności nie ma w Odkrywaj.",
    stateUnknown: "Nie udało się odczytać stanu społeczności. Pozostaje bez zmian.",
    statePublic: (data: string): string => `Publiczna w Odkrywaj od ${data}.`,
    stateHidden: "Orwell ukrył ten wpis.",
    stateContested: "Osoba, która ją opublikowała, straciła rolę lub opuściła społeczność. Opublikuj ją ponownie, aby została w Odkrywaj.",
    toggle: "Pokazuj tę społeczność w Odkrywaj",
    confirmTitle: "Zanim upublicznisz tę społeczność",
    confirmPoints: [
      ["Każdy może ją znaleźć i do niej dołączyć.", "Nazwa, opis, ikona i przybliżona liczba członków stają się publiczne w Odkrywaj."],
      ["Każdy, kto ma link z zaproszeniem, widzi, kim są członkowie."],
      ["Wiadomości, pokoje i rozmowy pozostają zaszyfrowane end-to-end.", "Publiczny jest tylko wpis."],
      ["Żadnych treści seksualnych.", "Społeczności z treściami seksualnymi lub o seksualnym podtekście nie mogą być w Odkrywaj. Wpisy łamiące tę zasadę są usuwane, a powtarzające się przypadki mogą skończyć się blokadą."],
      ["Odpowiadasz za to, co pokazuje wpis.", "Nazwa, opis i ikona muszą być odpowiednie dla wszystkich."],
    ],
    confirmCheck: "Rozumiem, a ta społeczność nie ma treści seksualnych.",
    descriptionLabel: "Opis w Odkrywaj",
    slots: (usadas: number): string => `Masz ${usadas} z 4 publicznych społeczności.`,
    makePublic: "Upublicznij",
    cancel: "Anuluj",
    removeConfirm: "Usunąć z Odkrywaj? Wpis zostanie usunięty z serwera. Członkowie zostają.",
    remove: "Usuń z Odkrywaj",
    rejected: (n: number): string => (n === 1 ? "1 wpis zmieniono po podpisaniu. Nie jest pokazywany." : `${n} ${plural(n, "wpis", "wpisy", "wpisów")} zmieniono po podpisaniu. Nie są pokazywane.`),
    /* The person who published the listing loses the role (1.4.11, T61). */
    signerDemoteTitle: (nome: string): string => `Odebrać rolę administratora osobie ${nome}?`,
    signerDemoteResign: (nome: string): string => `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Jeśli odbierzesz tę rolę, społeczność zostanie opublikowana ponownie z twojego konta.`,
    signerDemoteLimit: (nome: string): string =>
      `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Masz już 4 publiczne społeczności. Jeśli odbierzesz tę rolę, społeczność zniknie z Odkrywaj, chyba że inny administrator opublikuje ją ponownie.`,
    signerExpelResign: (nome: string): string => `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Jeśli wyrzucisz osobę ${nome}, społeczność zostanie opublikowana ponownie z twojego konta.`,
    signerExpelLimit: (nome: string): string =>
      `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Masz już 4 publiczne społeczności. Jeśli wyrzucisz osobę ${nome}, społeczność zniknie z Odkrywaj, chyba że inny administrator opublikuje ją ponownie.`,
    signerBanResign: (nome: string): string => `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Jeśli zbanujesz osobę ${nome}, społeczność zostanie opublikowana ponownie z twojego konta.`,
    signerBanLimit: (nome: string): string =>
      `Osoba ${nome} opublikowała tę społeczność w Odkrywaj. Masz już 4 publiczne społeczności. Jeśli zbanujesz osobę ${nome}, społeczność zniknie z Odkrywaj, chyba że inny administrator opublikuje ją ponownie.`,
    resigned: "Społeczność zostaje w Odkrywaj, opublikowana z twojego konta.",
    /* What a member who does not manage the community sees (1.4.11, T62). */
    publicNotice: "Ta społeczność jest publiczna w Odkrywaj.",
    publicBell: (comunidade: string): string => `Społeczność ${comunidade} jest teraz publiczna w Odkrywaj. Każdy, kto ma link, widzi, kim są członkowie.`,
    /* The left column (1.4.16, P20). See `en.ts`. */
    columnLabel: "Sekcje Odkrywaj",
    sortTitle: "Sortuj",
    yoursTitle: "Twoje publiczne społeczności",
    yoursChip: "Twoje",
    yoursEmptyTitle: "Nie masz publicznych społeczności",
    yoursEmptyBody: "Otwórz Właściwości społeczności i wybierz Pokazuj tę społeczność w Odkrywaj.",
    yoursManage: (nome: string): string => `Otwórz Właściwości: ${nome}`,
  },

  marketplace: {
    title: "Marketplace",
    lead: "Dodawaj narzędzia do swoich społeczności. Bot jest członkiem społeczności, tak jak osoba. Czyta tylko to, co czyta członek. Bota skonfigurujesz tylko w aplikacji Orwell.",
    sectionsLabel: "Sekcje Marketplace",
    sections: { featured: "Polecane", bots: "Boty", themes: "Motywy", emojis: "Emoji", community: "Społeczność" },
    comingSoon: "Wkrótce",
    soon: {
      emojis: "Pakiety emoji i naklejek dla społeczności.",
      community: "Gotowe szablony społeczności.",
    },
    themes: {
      aurora: { name: "Aurora", what: "Zorza polarna, deszcz i barwione szkło za aplikacją." },
      apply: "Zastosuj",
      remove: "Usuń",
      inUse: "W użyciu",
    },
    official: "Oficjalny",
    bots: {
      rss: { name: "Źródła RSS", what: "Publikuje w pokoju nowe pozycje ze źródeł RSS i Atom." },
      github: { name: "GitHub", what: "Publikuje nowe wydania, issues i pull requesty z repozytoriów GitHub." },
      uptime: { name: "Uptime", what: "Sprawdza adresy stron. Daje znać, gdy strona przestaje działać i gdy znów działa." },
      welcome: { name: "Powitanie i zasady", what: "Wita nowych członków. Daje rolę członkom, którzy akceptują zasady." },
    },
    manifest: {
      label: "Uprawnienia",
      reads: "Czyta",
      sends: "Wysyła",
      connects: "Łączy się z",
      needs: "Potrzebuje",
      read: {
        nothing: "Nic w społeczności",
        "member-joins": "Kto dołącza do społeczności",
        "reactions-on-own-message": "Reakcje na swoją wiadomość z zasadami",
      },
      send: {
        messages: "Wiadomości w wybranych przez ciebie pokojach",
        mentions: "Oznaczenie każdego nowego członka",
        "role-assignments": "Jedną rolę członkom, którzy akceptują zasady",
      },
      network: {
        "feed-urls": "Adresy źródeł, które podasz",
        "github-api": "API GitHuba",
        "github-webhooks": "Webhooki GitHuba, na porcie twojego komputera",
        "checked-urls": "Adresy stron, które podasz",
      },
      networkNone: "Nic poza Orwellem",
      runs: "Działa",
      runsLocal: "Na twoim urządzeniu, gdy aplikacja jest otwarta",
      runsHosted: "Na serwerze botów Orwella, w płatnej usłudze (wkrótce). Bot na serwerze to członek, którego klucze są na tym serwerze.",
      write: "Prawo do pisania w swoich pokojach",
      power: { gerircargos: "Prawo do zarządzania rolami" } as Record<string, string>,
      rate: (n: number): string => `Maksymalnie ${n} ${plural(n, "wiadomość", "wiadomości", "wiadomości")} na minutę`,
    },
    add: "Dodaj do społeczności",
    readOnly: "Bota może dodać tylko założyciel lub administrator, który może zapraszać osoby.",
    /** A bot that cannot run in a browser (12/2026): its card opens this short sheet, never an error. */
    needsApp: {
      title: (bot: string): string => `${bot}: tylko w aplikacji Orwell`,
      body: "Tego bota skonfigurujesz tylko w aplikacji Orwell. Pobierz aplikację na Windows lub macOS i tam dodaj bota.",
      windows: "Pobierz aplikację na Windows",
      macos: "Pobierz aplikację na macOS",
      url: "https://orwell.pt/transferencias/",
      close: "Zamknij",
    },
    /** The left column of the Marketplace (12/2026), and the Installed tab on a phone. */
    column: {
      title: "Moje boty",
      label: "Moje boty i ich powiadomienia",
      empty: "Na tym urządzeniu nie ma jeszcze botów. Wybierz bota, aby go dodać.",
      notices: "Powiadomienia",
      /** On each bot in My bots (1.4.11): where it runs. */
      runsHere: "Działa na twoim urządzeniu",
      noticeError: (bot: string): string => `Bot ${bot} zatrzymał się z powodu błędu.`,
      noticeWaiting: (bot: string): string => `Bot ${bot} czeka na dołączenie do swojej społeczności.`,
      suggest: "Zaproponuj bota",
      suggestHint: "Napisz do zespołu Orwella w oficjalnej społeczności.",
      openSettings: (bot: string): string => `Ustawienia: ${bot}`,
      installedTab: "Zainstalowane",
    },
    /** The groups of the setup panel (12/2026). */
    grupos: {
      profile: "Profil",
      where: "Gdzie publikuje",
      settings: "Ustawienia",
    },
    form: {
      runtime: "Gdzie działa bot",
      local: "Na tym urządzeniu",
      localHint: "Bot działa lokalnie. Gdy zamkniesz aplikację, bot się zatrzymuje.",
      localUptime: "Alerty Uptime nie działają, gdy aplikacja jest zamknięta.",
      hosted: "Na naszych serwerach",
      hostedHint: "Bot jest online cały czas.",
      hostedTip: "Aby dowiedzieć się więcej, napisz do zespołu Orwella w oficjalnej społeczności.",
      soon: "Wkrótce",
      photo: "Zdjęcie profilowe",
      photoHint: "Członkowie widzą to zdjęcie obok nazwy bota.",
      choosePhoto: "Wybierz zdjęcie",
      removePhoto: "Usuń zdjęcie",
      community: "Społeczność",
      room: "Pokój",
      defaultRoom: "Pokój domyślny",
      name: "Nazwa bota",
      nameHint: "Najwyżej 12 znaków. Członkowie widzą ją obok wiadomości bota.",
      defaultName: { rss: "Wiadomości", github: "GitHub", uptime: "Uptime", welcome: "Powitanie" },
      roomFor: { rss: "Pokój na wiadomości", github: "Pokój na aktualizacje", uptime: "Pokój na alerty", welcome: "Pokój na powitanie" },
      feeds: "Źródła",
      feedUrl: (n: number): string => `Adres źródła ${n}`,
      feedInterval: (n: number): string => `Jak często czytać źródło ${n}`,
      addFeed: "Dodaj źródło",
      removeFeed: (n: number): string => `Usuń źródło ${n}`,
      preview: "Tak wygląda nowa pozycja",
      previewTitle: "Tytuł nowej pozycji",
      repos: "Repozytoria",
      repo: (n: number): string => `Repozytorium ${n} (właściciel/nazwa)`,
      addRepo: "Dodaj repozytorium",
      removeRepo: (n: number): string => `Usuń repozytorium ${n}`,
      githubInterval: "Jak często czytać GitHuba",
      githubLocal: "Na tym urządzeniu bot czyta GitHuba co jakiś czas. GitHub nie może wysyłać webhooków na to urządzenie.",
      events: "Zdarzenia",
      eventNames: { releases: "Wydania", issues: "Issues", pulls: "Pull requesty" },
      sites: "Adresy stron do sprawdzania",
      site: (n: number): string => `Adres ${n}`,
      addSite: "Dodaj adres",
      removeSite: (n: number): string => `Usuń adres ${n}`,
      checkInterval: "Jak często sprawdzać",
      failures: "Nieudane sprawdzenia przed alertem",
      failuresOption: (n: number): string => (n === 1 ? "1 nieudane sprawdzenie" : `${n} ${plural(n, "nieudane sprawdzenie", "nieudane sprawdzenia", "nieudanych sprawdzeń")} z rzędu`),
      everyMinutes: (n: number): string =>
        n === 1440 ? "Raz dziennie" : n % 60 === 0 ? (n === 60 ? "Co godzinę" : `Co ${n / 60} ${plural(n / 60, "godzinę", "godziny", "godzin")}`) : n === 1 ? "Co minutę" : `Co ${n} ${plural(n, "minutę", "minuty", "minut")}`,
      everySeconds: (n: number): string =>
        n % 3600 === 0 ? (n === 3600 ? "Co godzinę" : `Co ${n / 3600} ${plural(n / 3600, "godzinę", "godziny", "godzin")}`) : n % 60 === 0 ? (n === 60 ? "Co minutę" : `Co ${n / 60} ${plural(n / 60, "minutę", "minuty", "minut")}`) : `Co ${n} ${plural(n, "sekundę", "sekundy", "sekund")}`,
      welcomeText: "Wiadomość powitalna",
      welcomeTextHint: "Wpisz {member} tam, gdzie ma się pojawić oznaczenie nowego członka.",
      welcomeDefault: "Witaj, {member}!",
      rulesText: "Zasady. Zostaw puste, jeśli nie ma zasad.",
      rulesRoom: "Pokój na zasady",
      sameRoomAsWelcome: "Ten sam pokój co powitanie",
      rulesRoomHint: "Gdy ktoś dołączy, bot publikuje zasady ponownie i usuwa starą kopię. Nowi członkowie nie widzą wiadomości sprzed dołączenia.",
      emoji: "Emoji akceptacji zasad",
      role: "Rola po akceptacji zasad",
      noRole: "Bez roli",
      roleHint: "Daj roli bota prawo do zarządzania rolami, powyżej tej roli.",
      noRoles: "Nie możesz nadawać ról w tej społeczności. Bot nie nada żadnej roli.",
      welcomePreview: "Podgląd",
      sampleMember: "Ana",
      cancel: "Anuluj",
      make: "Dodaj bota",
      making: "Dodawanie bota…",
      editTitle: (bot: string): string => `Edytuj: ${bot}`,
      save: "Zapisz",
      saving: "Zapisywanie…",
    },
    problems: {
      channel: "Wybierz społeczność.",
      rooms: "Wybierz pokój.",
      name: "Wpisz nazwę, najwyżej 12 znaków.",
      feeds: "Wpisz adres, który zaczyna się od https:// lub http://.",
      feedInterval: "Wybierz, jak często czytać to źródło.",
      repos: "Wpisz repozytorium jako właściciel/nazwa, na przykład torvalds/linux.",
      sites: "Wpisz adres, który zaczyna się od https:// lub http://.",
      interval: "Wybierz, jak często.",
      failures: "Wybierz liczbę od 1 do 10.",
      role: "Nie możesz nadać tej roli. Wybierz inną rolę.",
      events: "Wybierz co najmniej jedno zdarzenie.",
      port: "Wpisz port od 1 do 65535.",
      welcomeText: "Wpisz wiadomość powitalną.",
      rulesText: "Wpisz zasady albo wybierz brak roli.",
      emoji: "Wpisz jedno emoji.",
    } as Record<string, string>,
    installed: {
      title: "Na tym urządzeniu",
      lead: "Te boty działają w tej aplikacji, gdy jest otwarta. Ich konta i klucze zostają na tym urządzeniu.",
      status: { starting: "Uruchamianie", waiting: "Czeka na dołączenie do społeczności. Nie zamykaj aplikacji.", running: "Działa", stopped: "Zatrzymany", off: "Wyłączony", error: "Błąd" },
      switchLabel: "Bot włączony",
      edit: "Edytuj",
      remove: "Usuń bota",
      removing: "Usuwanie…",
    },
  },
}

/**
 * The core's own error strings, said as sentences.
 *
 * The source is already English, so an entry missing here degrades to the raw
 * message and stays readable. That is the one map whose fallback is NOT the
 * Portuguese base, and `strings.ts` says why.
 */
export const errosPl: Record<string, FraseDeErro> = {
  "vault is locked": "Sejf jest zablokowany.",
  "no vault to open": "Na tym urządzeniu nie ma sejfu.",
  "vault holds no identity": "Sejf nie zawiera żadnej tożsamości.",
  "wrong passphrase, or the vault is damaged": "Nieprawidłowe hasło.",
  "this vault was written by a newer version of the app":
    "Ten sejf został utworzony w nowszej wersji aplikacji. Zaktualizuj aplikację przed jego otwarciem. Otwarcie sejfu w tej wersji usunęłoby dane, których nie potrafi odczytać.",
  "this vault is from the beta": "Ten sejf pochodzi z wersji beta. Nie otwiera się w tej wersji.",
  "this account file is from the beta": "Ten plik pochodzi z wersji beta. Nie można go wczytać w tej wersji.",
  "clipboard unavailable": "Nie udało się skopiować. Zaznacz tekst i skopiuj go klawiaturą.",
  "could not save the update choice": "Nie udało się zapisać wyboru. Spróbuj ponownie.",
  "clipboard text is invalid": "Nie udało się skopiować tego tekstu.",
  "this device cannot remember the session": "To urządzenie nie ma gdzie bezpiecznie zapisać sesji.",
  "this vault has no passphrase to remember": "To konto nie ma tu ustawionego hasła. Nie ma sesji do zapamiętania.",
  "this vault already has a passphrase": "To konto ma już ustawione hasło na tym urządzeniu.",
  "the current passphrase is not right": "Obecne hasło jest nieprawidłowe.",
  "this vault has no passphrase to change": "To konto nie ma tu ustawionego hasła. Najpierw je ustaw.",
  "this is not the account password": "To nie jest hasło do konta. Wpisz hasło, którego używasz na innych urządzeniach.",
  "the account password is missing": "Wpisz hasło konta, aby dokończyć.",
  "sync this device before you change the password": "Zsynchronizuj to urządzenie przed zmianą hasła",
  "the system did not confirm that it is you": "System nie potwierdził twojej tożsamości. Spróbuj ponownie.",
  "could not load this screen": "Ten ekran się nie wczytał. Odśwież Orwell.",
  "you cannot see this post": "Nie masz dostępu do tego postu. Widzą go tylko znajomi autora.",
  "the app screen stopped working": "Ekran aplikacji przestał działać. Twoje wiadomości są bezpieczne. Odśwież, aby kontynuować. Jeśli trwała synchronizacja, wznowi się po odświeżeniu.",
  "a folder cannot be attached": "Nie możesz dołączyć folderu. Wybierz pliki.",
  "no member has that name": "Nikt w tej społeczności nie ma tej nazwy.",
  "more than one member has that name": "Tę nazwę ma więcej niż jedna osoba. Wpisz @ i wybierz osobę.",
  "you cannot use this command": "Nie masz uprawnień do użycia tego polecenia.",
  "this command needs a community": "To polecenie działa tylko w społeczności.",
  // The new-account refusals (1.4.16, F21): the founder's approved texts. The detail carries `tempo` (and `segundos`).
  "a new account sends one message every few seconds here": (d) => {
    if (!(typeof d["tempo"] === "string" && typeof d["segundos"] === "number")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    const s = d["segundos"] as number
    return `Nowe konta mogą wysyłać jedną wiadomość co ${s} ${plural(s, "sekundę", "sekundy", "sekund")}. Ten limit kończy się za ${x}.`
  },
  "a new account shares images, files and gifs here later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    return `Obrazy, pliki i GIF-y udostępnisz w tej społeczności za ${x}.`
  },
  "a new account sends links as text here for now": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    return `Podgląd linków będzie dostępny za ${x}. Do tego czasu linki będą widoczne jako tekst.`
  },
  "a new account creates communities later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    return `Nowe społeczności utworzysz za ${x}.`
  },
  "a new account creates rooms later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    return `Nowe pokoje utworzysz za ${x}.`
  },
  "a new account votes in polls later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Twoje konto jest nowe. Przez kilka dni niektóre funkcje są ograniczone."
    const x = d["tempo"] as string
    return `W ankietach zagłosujesz za ${x}.`
  },
  "a new account starts a private conversation with a friend request": "Aby rozpocząć prywatną rozmowę, najpierw wyślij zaproszenie do znajomych.",
  "there is no such account on this device": "Tego konta nie ma już na tym urządzeniu.",
  "could not reach the homeserver": "Nie udało się połączyć z serwerem.",
  "the server did not take the log": "Serwer nie przyjął dziennika zdarzeń. Skopiuj go i wklej do zgłoszenia.",
  "too many logs sent": "W tej godzinie wysłano już 10 dzienników zdarzeń. Spróbuj ponownie później lub skopiuj dziennik.",
  "the server did not take the report": "Serwer nie przyjął zgłoszenia. Spróbuj ponownie później.",
  "too many reports sent": "Wysłano za dużo zgłoszeń. Spróbuj ponownie później.",
  "the bug report is not valid": "Brakuje opisu lub jest on za długi. Popraw go i wyślij ponownie.",
  "too many bug reports sent": "Wysłano już dziś 5 raportów o błędach. Spróbuj ponownie jutro.",
  "the server did not take the bug report": "Serwer nie przyjął raportu o błędzie. Spróbuj ponownie później.",
  "this server does not send notifications when the app is closed": "Ten serwer nie wysyła powiadomień, gdy aplikacja jest zamknięta.",
  "the browser refused the notification subscription": "Przeglądarka odrzuciła powiadomienia przy zamkniętej aplikacji. Sprawdź uprawnienia witryny.",
  "the server refused the notification subscription": "Serwer odrzucił powiadomienia dla tego urządzenia. Spróbuj ponownie później.",
  "the device clock is off": "Zegar na tym urządzeniu jest źle ustawiony. Popraw godzinę i spróbuj ponownie.",
  "could not read the report inbox": "Serwer odesłał odpowiedź, której nie możemy odczytać. Spróbuj ponownie później.",
  "this server does not accept new accounts": "Ten serwer nie przyjmuje nowych kont.",
  "the account check did not pass": "Aplikacja nie mogła przygotować konta. Spróbuj ponownie.",
  "this network created many accounts today": "Dzisiaj utworzono w tej sieci wiele kont. Wpisz kod zaproszenia lub wklej link zaproszenia.",
  "this new account opened all the new channels it can today":
    "Twoje konto jest nowe. Wykorzystano już dzisiejszy limit nowych społeczności. Spróbuj ponownie jutro.",
  "this account created all the channels it can": (detalhe) => {
    if (detalhe["convite"] === true) {
      return "Nie możesz utworzyć linku dla tej społeczności. Osoba, która ją utworzyła, ma już maksymalną liczbę społeczności."
    }
    if (detalhe["contaNova"] === true) return "Twoje konto jest nowe. W ciągu pierwszych 3 dni możesz utworzyć 1 społeczność."
    const maximo = detalhe["maximo"]
    return typeof maximo === "number" ? `Liczba utworzonych społeczności: ${maximo}. Jedno konto nie może utworzyć ich więcej.` : "Utworzono maksymalną liczbę społeczności dla jednego konta."
  },
  "this account created all the rooms it can": (detalhe) => {
    const max = detalhe["max"]
    if (detalhe["newAccount"] === true && typeof max === "number") {
      return `Twoje konto jest nowe. Limit pokoi w pierwszych 3 dniach: ${max}.`
    }
    return typeof max === "number" ? `Liczba utworzonych pokoi: ${max}. Jedno konto nie może utworzyć ich więcej. Usuń pokój, aby utworzyć nowy.` : "Utworzono maksymalną liczbę pokoi dla jednego konta. Usuń pokój, aby utworzyć nowy."
  },
  "the message could not be sent": "Nie wysłano wiadomości. Wyślij ją ponownie.",
  /* Explore (1.4.9). */
  "explore is not available on this server": "Ten serwer nie ma strony Odkrywaj.",
  "you may not change this community in explore": "Tylko założyciel i administratorzy mogą to zmienić.",
  "too many public communities": "Masz już 4 publiczne społeczności. Najpierw usuń jedną z Odkrywaj.",
  "the server refused the explore listing": "Serwer nie przyjął wpisu. Spróbuj ponownie.",
  "this community cannot be listed": "Ta społeczność nie może być w Odkrywaj.",
  "the explore icon is too large": "Ikona jest za duża dla Odkrywaj.",
  "the explore listing did not verify": "Ten wpis zmieniono po podpisaniu. Nie został otwarty.",
  "too many explore requests": "Za dużo żądań. Poczekaj chwilę i spróbuj ponownie.",
  "explore is full": "Odkrywaj na tym serwerze jest pełne.",
  "the explore description is not valid": "Napisz opis, który ma najwyżej 300 znaków.",
  "orwell hid this listing": "Orwell ukrył ten wpis.",
  "the proof of the role is missing": "To urządzenie nie może jeszcze potwierdzić twojej roli. Poproś założyciela, aby nadał ci ją ponownie.",
  /* Invite links (1.4.9). */
  "the invite link card did not open": "Ten link zaproszenia się nie otworzył. Poproś o nowy link.",
  "the invite link is not valid": "To nie jest prawidłowy link zaproszenia. Sprawdź, czy skopiowano go w całości.",
  "this server does not open invite links": "Ten serwer nie otwiera linków zaproszenia.",
  "an administrator's device cannot check invite links yet": "Jeden z administratorów używa starszej wersji Orwella. Linki zaproszenia zaczną działać, gdy wszyscy administratorzy zaktualizują aplikację.",
  "a device of this account cannot check invite links yet": (detalhe: DetalheDoErro): string => {
    const nazwa = detalhe["device"]
    return typeof nazwa === "string" && nazwa !== ""
      ? `Jedno z twoich urządzeń (${nazwa}) używa starszej wersji Orwella. Otwórz Orwella na tym urządzeniu, aby go zaktualizować, albo odłącz to urządzenie.`
      : "Jedno z twoich urządzeń używa starszej wersji Orwella. Otwórz Orwella na tym urządzeniu, aby go zaktualizować, albo odłącz to urządzenie."
  },
  "the invite link is no longer valid": "Ten link zaproszenia teraz nie działa. Został usunięty albo wygasł, albo nikt ze społeczności nie otworzył Orwella od ostatniej zmiany. Poproś o nowy link.",
  "this community has too many invite links": "Ta społeczność ma za dużo linków zaproszenia. Najpierw usuń jeden.",
  "the server refused the invite link": "Serwer nie przyjął linku zaproszenia. Spróbuj ponownie.",
  "this new account cannot send images, files or gifs in the common room yet":
    "Twoje konto jest nowe. We wspólnym pokoju możesz wysyłać obrazy, pliki i GIF-y po 24 godzinach.",
  "this new account added all the people it can today":
    "Twoje konto jest nowe. Dodano już maksymalną liczbę osób na dziś. Spróbuj ponownie jutro.",
  "this new account must send a friend request first":
    "Twoje konto jest nowe. Najpierw wyślij zaproszenie do znajomych. Gdy druga osoba je zaakceptuje, możesz wysyłać jej wiadomości.",
  "this server needs a registration invite":
    "Ten serwer przyjmuje nowe konta tylko z kodem zaproszenia.",
  "the registration invite is not valid":
    "Ten kod zaproszenia jest nieprawidłowy lub został już użyty.",
  "account-suspended": "Twoje konto na tym serwerze jest zawieszone. Przeczytaj powód i poproś o ponowne rozpatrzenie.",
  "the server did not take the review request": "Serwer nie przyjął prośby o ponowne rozpatrzenie. Spróbuj ponownie później.",
  "the report needs a note": 'Napisz notatkę. Powód "Inne" jej wymaga.',
  "the report needs the good-faith confirmation": "Potwierdź, że zgłaszasz w dobrej wierze.",
  "the founder copy could not be sealed": "Nie udało się zaszyfrować kopii dla założyciela społeczności. Zgłoszenie wysłano bez niej.",
  "vault storage is full":
    "Pamięć na tym urządzeniu jest pełna. Usuń stare obrazy lub rozmowy. Dopóki tego nie zrobisz, nic nowego nie będzie tu zapisywane.",
  "this is not an enclave account file": "Ten plik nie jest plikiem konta Orwell.",
  "an export passphrase is required": "Wybierz hasło dla eksportowanego pliku.",
  "this platform cannot protect a vault without a passphrase":
    "To urządzenie wymaga hasła do ochrony sejfu.",
  "the caption does not match the formatted text": "Nie udało się wysłać tego postu. Jego zwykły tekst i formatowanie się nie zgadzają. Napisz go ponownie.",
  "a poll cannot carry formatted text": "Ankieta nie może mieć formatowania. Usuń formatowanie i spróbuj ponownie.",
  "the formatted text is not valid": "Tego formatowania nie można wysłać. Usuń je i spróbuj ponownie.",
  "you cannot post in this room": "Nie możesz publikować w tym pokoju.",
  "you cannot do this in this room": "Nie możesz tego zrobić w tym pokoju. Poproś osobę, która go moderuje.",
  "you may not delete this post": "Ten post może usunąć tylko jego autor albo osoba, która moderuje pokój.",
  "this link is not valid": "Ten link jest nieprawidłowy. Użyj adresu, który zaczyna się od https:// lub http://.",
  "this device cannot shrink images": "To urządzenie nie może zmniejszać obrazów. Wybierz mniejszy.",
  "this is not an image this device can read": "To nie jest obraz, który to urządzenie potrafi odczytać.",
  "this image is too large even after compression": "Ten obraz jest za duży nawet po kompresji. Wybierz inny.",
  "could not compress this image": "Nie udało się skompresować tego obrazu.",

  /* Vault and account. */
  "this vault needs the system keychain": "Ten sejf wymaga bezpiecznego magazynu kluczy systemu. To urządzenie go nie obsługuje.",
  "the vault file is damaged": "Plik sejfu jest uszkodzony. Zaimportuj konto ponownie.",
  "this account is no longer valid on this server": "To konto nie jest już ważne na tym serwerze. Utwórz nowe konto.",
  "this vault already holds an account": "W tym sejfie znajduje się już konto. Dołączyć może tylko urządzenie bez konta.",
  "local storage failed": "Nie udało się otworzyć pamięci tego urządzenia. Odśwież stronę.",
  "this browser blocks storage":
    "Ta przeglądarka blokuje zapisywanie danych witryny. Zezwól na zapisywanie danych dla tej witryny lub użyj innej przeglądarki.",
  "the app reloaded too many times":
    'Aplikacja przeładowała się wiele razy w krótkim czasie, więc została zatrzymana. Twoje wiadomości są bezpieczne na tym urządzeniu. Kliknij "Odśwież", aby otworzyć aplikację ponownie.',
  "this tab no longer writes": "Ta karta nie łączy się już z serwerem. Skorzystaj z drugiej karty lub odśwież obecną.",
  "this tab no longer writes to the vault": "Ta karta niczego już nie zapisuje. Konto jest teraz obsługiwane w innej karcie. Odśwież tę kartę.",
  "could not leave every channel, account kept": (detalhe) => {
    const canais = detalhe["canais"]
    const quantos = typeof canais !== "number" || canais < 1 ? "wszystkich społeczności" : canais === 1 ? "1 społeczności" : `${canais} społeczności`
    return `Nie udało się opuścić ${quantos}. Konto nie zostało usunięte. Sprawdź połączenie i spróbuj ponownie.`
  },

  /* Server and connection. */
  "no connection to the server": "Brak połączenia z serwerem. Aplikacja próbuje połączyć się ponownie.",
  "the server refused the login": "Serwer odrzucił logowanie. Spróbuj ponownie.",
  "the server did not answer in time": "Serwer nie odpowiedział na czas. Spróbuj ponownie.",
  "the server did not confirm the send": "Serwer nie potwierdził wysłania. Sprawdź połączenie i spróbuj ponownie.",
  "the connection dropped": "Połączenie zostało przerwane.",
  "the session ended": "Sesja wygasła. Otwórz aplikację ponownie.",
  "unexpected answer from the server": "Serwer zwrócił nieoczekiwaną odpowiedź. Spróbuj ponownie.",

  /* Channels, invites and members. */
  "not a member of this channel": "Nie należysz do tej społeczności.",
  "you may not invite in this channel": "Twoja rola nie pozwala zapraszać osób do tej społeczności.",
  "that person is already in this channel": "Ta osoba jest już w tej społeczności.",
  "that person has no invite keys": "Ta osoba nie ma kluczy zaproszenia. Poproś ją o otwarcie aplikacji, a potem spróbuj ponownie.",
  "no invite key verifies": "Nie udało się dodać tej osoby. Żaden klucz zaproszenia nie jest prawidłowy.",
  "that person's invite key expired": "Zaproszenie tej osoby wygasło. Poproś ją o otwarcie aplikacji, a potem spróbuj ponownie.",
  "could not add that person to this channel": "Nie udało się dodać tej osoby do tej społeczności.",
  "a direct conversation has no administration":
    "Rozmowa prywatna między dwiema osobami nie ma administracji. Obie strony są równe.",
  "only an administrator may manage roles": "Tylko administrator tej społeczności może tworzyć, usuwać lub nadawać role.",
  "the role needs an id and a name": "Rola wymaga identyfikatora i nazwy.",
  "the admin role is built in": "Rola administratora jest częścią każdej społeczności. Nie można jej usunąć.",
  "the founder cannot lose the role": "Założyciel społeczności nie może stracić tej roli.",
  "that role does not exist in this channel": (detalhe) => {
    const papel = detalhe["role"]
    return typeof papel === "string" && papel !== "" ? `Rola "${papel}" nie istnieje w tej społeczności.` : "Ta rola nie istnieje w tej społeczności."
  },
  "to leave, forget the channel": 'Nie możesz wyrzucić siebie. Aby wyjść, użyj opcji "Opuść społeczność".',
  "you may not expel in this channel": "Twoja rola nie pozwala usuwać osób z tej społeczności.",
  "this channel has no recorded founder":
    "Ta społeczność nie ma jeszcze tu zapisanego założyciela. Nie można cofnąć usunięcia.",
  "the founder cannot be expelled": "Nie można usunąć założyciela społeczności.",
  "that person is not in this channel": "Tej osoby nie ma w tej społeczności.",
  "to change room, join it": "Aby zmienić pokój, dołącz do niego.",
  "to leave the call, leave it": 'Aby opuścić rozmowę, użyj opcji "Opuść rozmowę".',
  "the everyone role is built in": 'Rola "Wszyscy" jest częścią każdej społeczności. Nie można jej usunąć ani przypisać konkretnej osobie.',
  "only the founder may change the founder role": "Tylko założyciel może zmienić nazwę i kolor roli Założyciel.",
  "the founder role is built in": "Rola Założyciel powstaje razem ze społecznością. Nie można jej usunąć ani nadać innej osobie.",
  "the role colour must be a hex code of six digits": "Kolor musi być kodem hex z sześcioma cyframi, np. #3366cc.",
  "the role icon must be a small png image": "Ikona musi być obrazem. Wybierz inny obraz.",
  "the role icon must be one emoji": "Ikona musi być jednym emoji.",
  "you may not change the permissions of this room": "Nie możesz zmienić uprawnień tego miejsca.",
  "you may not write in this room": "Nie możesz pisać w tym pokoju. Pisać mogą tylko wybrane role.",
  "text does not go in a voice room": "To jest pokój głosowy. Nie można tu pisać. Pisz w pokoju tekstowym.",
  "a call does not go in a text room": "To jest pokój tekstowy. Nie można tu zacząć rozmowy. Dołącz do pokoju głosowego.",
  "you may not share your screen in this room": "Udostępnianie ekranu jest tu ograniczone do wybranych ról. Poproś administratora społeczności o nadanie tego uprawnienia.",
  "you may not move people in this channel": "Twoja rola nie pozwala przenosić osób w tej społeczności.",
  "the server was too busy to take the voice order": "Serwer jest zajęty. Osoba nie została przeniesiona. Spróbuj ponownie za minutę.",
  "you may not manage this private room": "Twoja rola nie pozwala zarządzać tym prywatnym pokojem.",
  "not a private room": "Ten pokój nie jest prywatny.",
  "a private room cannot hold private rooms": "Nie można utworzyć prywatnego pokoju w prywatnym pokoju.",
  "you already administer this channel": "Już administrujesz tą społecznością.",
  "this channel already has an administrator": "Ta społeczność ma już administratora.",
  "only an administrator may edit this channel":
    "Tylko administrator tej społeczności może zmieniać jej ustawienia i pokoje.",
  "the channel needs a name": "Społeczność wymaga nazwy.",
  "the category needs a name": "Kategoria wymaga nazwy.",
  "the room needs a name": "Pokój wymaga nazwy.",
  "the default room cannot be deleted": "Nie można usunąć domyślnego pokoju. Trafiają do niego wiadomości bez przypisanego pokoju.",
  "that room id is reserved": "Ten identyfikator jest zarezerwowany. Nie może być pokojem.",
  "you may not pin in this channel": "Twoja rola nie pozwala przypinać wiadomości w tej społeczności.",
  "the room has the maximum of pinned messages": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number" ? `W tym pokoju osiągnięto limit przypiętych wiadomości (${maximo}). Najpierw odepnij jedną.` : "W tym pokoju osiągnięto już maksymalną liczbę przypiętych wiadomości. Najpierw odepnij jedną."
  },
  "this room was never published": "Nikt jeszcze nie opublikował tego pokoju. Nie możesz tu przypinać.",
  "the ticket needs a subject": "Ticket wymaga tematu.",
  "only an attendant or the author may change the ticket":
    "Tylko osoby obsługujące tickety w tej społeczności lub autor tego ticketu mogą zmienić jego stan.",
  "you may not attend tickets in this channel": "Twoja rola nie pozwala obsługiwać ticketów w tej społeczności.",
  "the reply needs text": "Odpowiedź wymaga tekstu.",
  "a feed channel cannot be deleted": "Nie możesz usunąć tablicy. Znajdują się w niej posty.",
  "a direct conversation cannot be deleted": "Nie można usunąć rozmowy między dwiema osobami. Możesz ją opuścić.",
  "the common room belongs to the server": "Wspólny pokój należy do tego serwera. To serwer decyduje, czy istnieje.",
  "you may not delete this channel": "Twoja rola nie pozwala usunąć tej społeczności.",
  "only the author or a moderator may delete this message":
    "Tylko autor wiadomości lub moderator społeczności może ją usunąć.",
  "only the author or a moderator may close this poll":
    "Tylko twórca ankiety lub moderator społeczności może ją zamknąć.",
  "you may not create polls in this channel":
    "Nie możesz tworzyć ankiet w tej społeczności. Poproś administratora społeczności o nadanie tego uprawnienia.",
  "a poll goes only in a polls room": "Ankietę można dodać tylko w pokoju ankiet. Otwórz pokój ankiet i utwórz ją tam.",
  "the reaction emoji is not valid": "Ta reakcja jest nieprawidłowa. Wybierz inne emoji.",
  "the app sent a request this version does not read": "Aplikacja wysłała żądanie, którego ta wersja nie obsługuje. Zamknij aplikację i otwórz ją ponownie.",
  "this device is not receiving this channel":
    "Nie odbierasz nowych wiadomości w tym pokoju. Aplikacja prosi ponownie o twoje miejsce.",
  "no member online has the older messages":
    "Żaden inny członek nie jest teraz online. Starsze wiadomości pochodzą od nich. Spróbuj ponownie, gdy ktoś będzie online.",
  "only a closed ticket can be deleted": "Możesz usunąć tylko zamknięty ticket. Najpierw go zamknij.",
  "you may not moderate in this channel": "Twoja rola nie pozwala moderować tej społeczności.",
  "the nickname is too long": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number" ? `Pseudonim jest za długi. Limit znaków: ${maximo}.` : "Pseudonim jest za długi."
  },
  "a nickname belongs to a channel": "Pseudonim działa tylko w społeczności. W rozmowach dwóch osób i na tablicy nie ma pseudonimów.",
  "that is not a valid invite link": "Ten link zaproszenia jest nieprawidłowy.",
  "that invite is from another server": "To zaproszenie pochodzi z innego serwera.",
  "could not prepare the entry": "Nie udało się przygotować wejścia. Spróbuj ponownie.",
  "that invite no longer exists": "To zaproszenie już nie istnieje.",
  "that invite expired": "To zaproszenie wygasło. Poproś drugą osobę o ponowne zaproszenie.",
  "this device has no seat in this channel": "Serwer odmówił. To urządzenie nie ma miejsca w tej społeczności.",

  /* Calls and media. */
  "the call could not be set up on this server":
    "Nie udało się uruchomić rozmowy na tym serwerze. Spróbuj ponownie. Jeśli to się powtórzy, skopiuj diagnostykę w Ustawieniach.",
  "the call has no send path": "Rozmowa nie ma ścieżki wysyłania. Dołącz do rozmowy ponownie.",
  "the call dropped and did not come back": "Rozmowa została przerwana i nie udało się jej wznowić. Dołącz ponownie.",
  "you joined the call on another device": (detalhe) =>
    typeof detalhe["aparelho"] === "string" ? `Dołączono do rozmowy na urządzeniu ${detalhe["aparelho"]}.` : "Dołączono do rozmowy na innym urządzeniu.",

  /* Notices from the core that are not errors, told by the same table (I9). */
  "you are no longer a member of this channel": "Nie należysz już do tej społeczności.",
  "an invitation to this channel can no longer be opened, a new seat was requested":
    "Tego zaproszenia nie da się już otworzyć. Poprosiliśmy o nowe miejsce.",

  /* Files and images. */
  "too large to send": "To jest za duże, aby to wysłać. Użyj mniejszego obrazu.",
  "unreadable image": "Nie udało się odczytać tego obrazu. Wybierz inny.",

  /* Friends, feed and profile. */
  "a friend request is already pending": "Już wysłano zaproszenie do tej osoby. Poczekaj na odpowiedź.",
  "that person is blocked": "Ta osoba jest zablokowana. Najpierw ją odblokuj.",
  "this device cannot start a new conversation":
    "To urządzenie nie może rozpocząć nowej rozmowy. Zacznij ją na urządzeniu, na którym utworzono konto. Wtedy rozmowa pojawi się też tutaj.",
  "the other account is not known to the server": "Serwer nie zna tego konta. Sprawdź adres i spróbuj ponownie.",
  "this device has not received this conversation yet":
    "Ta rozmowa nie dotarła jeszcze na to urządzenie. Połącz urządzenie, na którym utworzono konto i spróbuj ponownie.",
  "this conversation is waiting for the other person":
    "Ta rozmowa wymaga drugiej osoby. Gdy otworzy ona aplikację, rozmowa otworzy się ponownie.",
  "this device does not know the account feed yet":
    "To urządzenie nie zna jeszcze tablicy konta. Połącz urządzenie, na którym utworzono konto i spróbuj ponownie.",
  "the display name is too long": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number" ? `Nazwa jest za długa. Limit znaków: ${maximo}.` : "Nazwa jest za długa."
  },
  "there is no friend request to cancel": "Nie ma żadnego zaproszenia do anulowania.",
  "you cannot block yourself": "Nie możesz zablokować siebie.",
  "that is not an account address": "To nie jest adres konta.",
  "too many friends to show": "Lista ma ponad 500 osób. Wybierz mniej.",
  "your feed has people who are not friends": "Na twojej tablicy są osoby, które nie są znajomymi. Połącz się i spróbuj ponownie.",

  /* Devices and pairing. */
  "this device has no account key": "Dodawać urządzenie możesz tylko na urządzeniu głównym. To urządzenie nim nie jest.",
  "this server cannot pair devices": "Ten serwer nie obsługuje jeszcze parowania urządzeń.",
  "this version of the app cannot do that": "Ta wersja aplikacji nie obsługuje jeszcze tej funkcji. Zaktualizuj aplikację.",
  "not a pairing link": "To nie jest link parowania.",
  "a pairing with this code already exists": "Parowanie z tym kodem już trwa. Wygeneruj nowy kod.",
  "this code is no longer open": "Ten kod nie jest już aktywny. Poproś o nowy na urządzeniu głównym.",
  "another device already joined this code": "Inne urządzenie dołączyło już z tym kodem. Wygeneruj nowy na urządzeniu głównym.",
  "too many pairing attempts": "Zbyt wiele prób parowania. Odczekaj minutę.",
  "the other device disconnected": "Drugie urządzenie rozłączyło się przed zakończeniem.",
  "the pairing code expired": "Kod wygasł. Wygeneruj nowy.",
  "a third device tried to join": "Trzecie urządzenie próbowało dołączyć z tym kodem. Nic nie zostało dodane. Wygeneruj nowy kod.",
  "the words were not the same": "Słowa na obu urządzeniach nie były takie same. Nic nie zostało dodane.",
  "pairing cancelled": "Anulowano.",
  "the other device did not answer in time": "Drugie urządzenie nie odpowiedziało na czas.",
  "the certificate is not from this account": "Otrzymany certyfikat nie pochodzi z tego konta. Nic nie zostało zapisane.",
  "the server refused the device list": "Serwer nie zaakceptował listy urządzeń. Nic nie zostało dodane.",
  /* The short pairing code (1.3.26). */
  "the pairing code is not right": "Kod jest nieprawidłowy. Nic nie zostało dodane. Wygeneruj nowy kod na nowym urządzeniu i wpisz go ponownie.",
  "this pairing code is wrong or expired": "Ten kod jest nieprawidłowy, wygasł lub został już użyty. Spójrz ponownie na kod na nowym urządzeniu.",
  "the short pairing code expired": "Kod wygasł. Wygeneruj nowy kod.",
  "that is not a pairing code": "Wpisz 6 znaków kodu.",
  "this server cannot pair with a short code": "Ten serwer nie obsługuje jeszcze krótkich kodów. Na urządzeniu z kontem otwórz Ustawienia › Dodaj urządzenie i odczytaj jego kod tutaj.",
  "this pairing code is for another server": "Ten kod jest przeznaczony dla innego serwera. Użyj urządzenia z kontem na tamtym serwerze.",
  "this account already has four devices": "To konto ma już cztery urządzenia.",

  /* Phase 5 (20/10/2026): the end of «Error 900». */

  /* Vault and account. */
  "this vault needs a passphrase": "Ten sejf wymaga hasła. Wpisz je, aby otworzyć sejf.",
  "no identity loaded": "Konto nie jest jeszcze otwarte. Odczekaj chwilę i spróbuj ponownie.",
  /* Join accounts (phase 8.2). */
  "there is no account to join": "To urządzenie nie zostało jeszcze sparowane z drugim kontem. Zacznij od nowa z linkiem.",
  "could not leave every channel, nothing was deleted": (detalhe) => {
    const canais = detalhe["canais"]
    const quantos = typeof canais !== "number" || canais < 1 ? "wszystkich społeczności" : canais === 1 ? "1 społeczności" : `${canais} społeczności`
    return `Nie udało się opuścić ${quantos}. To konto nie zostało usunięte. Sprawdź połączenie i spróbuj ponownie.`
  },
  "the account could not be switched":
    "To urządzenie nie przeniosło się na drugie konto. To konto pozostaje na urządzeniu. Otwórz je swoim hasłem.",
  "this account did not become another": "To konto nie zostało zmienione na inne.",
  "an account cannot be joined to itself": "Ten link pochodzi z tego samego konta. Konto nie może dołączyć samo do siebie.",
  "the other device stopped waiting, nothing was deleted":
    "Urządzenie głównego konta przestało czekać. To konto nie zostało usunięte. Zacznij od nowa z linkiem.",

  /* Server and connection. */
  "the connection was replaced": "Nowe połączenie zastąpiło to połączenie. Spróbuj ponownie.",
  "this address belongs to another key":
    "Ten adres należy do innego klucza na tym serwerze. To konto nie może się tu zalogować.",
  "the key does not match the address": "Klucz nie pasuje do adresu konta. Serwer nie pozwala na logowanie.",
  "the server closed the connection": (detalhe) => {
    const codigo = detalhe["codigo"]
    const base = "Serwer zamknął połączenie. Aplikacja próbuje połączyć się ponownie."
    return typeof codigo === "string" && codigo !== "" ? `${base} Kod serwera: ${codigo}.` : base
  },
  "the server refused a message that was too large":
    "Serwer odrzucił wiadomość, ponieważ była za duża. Wyślij mniejszą.",

  /* Channels. */
  "unknown ticket state": "Taki stan ticketu nie istnieje.",
  "this channel was recreated": (detalhe) => {
    const nome = detalhe["nome"]
    const canal = typeof nome === "string" && nome !== "" ? `Społeczność "${nome}"` : "Ta społeczność"
    return `${canal} utraciła swój stan i została utworzona ponownie. Zaproś jej członków ponownie.`
  },
  "this channel no longer exists here":
    "Ta społeczność nie istnieje już na serwerze lub to urządzenie straciło w niej miejsce. To, co tu napiszesz, do nikogo nie dotrze. Opuść społeczność i poproś o nowe zaproszenie.",
  "some channels could not be read": (detalhe) => {
    const quantos = detalhe["quantos"]
    if (typeof quantos !== "number" || quantos < 1) {
      return "Nie udało się odczytać niektórych społeczności na tym urządzeniu. Te społeczności nie są wyświetlane."
    }
    return quantos === 1 ? "Nie udało się odczytać 1 społeczności na tym urządzeniu. Ta społeczność nie jest wyświetlana." : `Nie udało się odczytać ${quantos} społeczności na tym urządzeniu. Te społeczności nie są wyświetlane.`
  },
  "that invite reached its limit": "To zaproszenie osiągnęło maksymalną liczbę użyć. Poproś o nowe zaproszenie.",
  "this invite link is wrong": "Ten link zaproszenia jest nieprawidłowy. Poproś osobę, która cię zaprosiła, o nowy link.",
  "too many invite lookups": "Zbyt wiele wyszukiwań zaproszeń. Odczekaj minutę i spróbuj ponownie.",
  "too many invite requests": "Zbyt wiele próśb o zaproszenie. Odczekaj minutę i spróbuj ponownie.",
  "the server does not open this channel address":
    'Serwer nie otwiera społeczności o tym adresie. Użyj opcji "Utwórz społeczność".',
  "this server does not open short invite links":
    "Serwer nie otwiera krótkich linków zaproszeń. Poproś osobę, która cię zaprosiła, o długi link.",
  "this message cannot be reported": "Nie możesz zgłosić tej wiadomości.",

  /* Browser errors. */
  "the browser or the system did not allow this":
    "Przeglądarka lub system nie udzieliły zezwolenia. Sprawdź uprawnienia i spróbuj ponownie.",
  "no microphone or camera was found": "Do tego urządzenia nie podłączono mikrofonu ani kamery.",
  "the microphone or the camera is busy": "Mikrofon lub kamera są używane przez inną aplikację. Zamknij ją i spróbuj ponownie.",
  "no microphone or camera fits": "Żaden mikrofon ani kamera na tym urządzeniu nie spełnia tych ustawień. Wybierz inny w Ustawieniach.",
  "the browser stopped the operation": "Przeglądarka przerwała tę operację. Spróbuj ponownie.",
  "the browser was not ready": "Przeglądarka nie była na to gotowa. Spróbuj ponownie.",
  "the browser blocked this for safety": "Przeglądarka zablokowała to ze względów bezpieczeństwa. Sprawdź uprawnienia tej witryny.",
  "this browser cannot do that": "Ta przeglądarka nie obsługuje tej funkcji. Użyj innej przeglądarki lub aplikacji desktopowej.",

  /* Calls. */
  "could not open the microphone": (detalhe) => `Nie udało się otworzyć mikrofonu. ${whyItDidNotOpen(detalhe)}`,
  "could not open the camera or the microphone": (detalhe) =>
    `Nie udało się otworzyć kamery lub mikrofonu. ${whyItDidNotOpen(detalhe)}`,
  "call signalling failed": "Nie udało się wysłać sygnału połączenia. Sprawdź połączenie.",
  "that person did not answer the call": "Ta osoba nie odebrała połączenia. Być może już wyszła.",
  "the network blocks the call to that person":
    "Nie udało się połączyć z osobą w rozmowie. Sieć po jednej ze stron blokuje połączenia.",
  "no relay server for the call": "Brak serwera przekaźnikowego dla rozmowy. Połączenie może się nie udać w przypadku osób w innej sieci.",
  "no stun or turn server for a direct call":
    "Ten serwer nie ma STUN ani TURN. Połączenie bezpośrednie łączy tylko osoby w tej samej sieci. Nie korzystamy z serwerów firm trzecich.",
  "you are not in a call": "Nie bierzesz udziału w rozmowie. Dołącz do rozmowy, a potem udostępnij ekran.",
  "this call server carries only voice":
    "Serwer tej rozmowy obsługuje tylko głos. Obraz nie jest przesyłany. Nic nie zostało udostępnione.",
  "the afk room has no voice and no text": "Pokój AFK nie obsługuje głosu ani tekstu.",
  "only a voice room can be the afk room": "Pokojem AFK może być tylko pokój głosowy.",
  "the call is too large to share a screen": (detalhe) => {
    const pessoas = detalhe["pessoas"]
    const tecto = detalhe["tecto"]
    const fim = "Aby udostępnić ekran, w rozmowie musi być mniej osób."
    if (typeof pessoas !== "number" || typeof tecto !== "number") {
      return `W rozmowie jest za dużo osób, aby udostępnić ekran. ${fim}`
    }
    return detalhe["caminho"] === "directo" ? `Liczba osób w rozmowie: ${pessoas}. Ekran trafia bezpośrednio do każdej osoby. Powyżej ${tecto} osób twoje połączenie nie wystarcza i rozmowa zostaje przerwana, razem z dźwiękiem. ${fim}` : `Liczba osób w rozmowie: ${pessoas}. Serwer wysyła ekran osobno do każdej osoby. Powyżej ${tecto} osób serwer nie ma wystarczającej przepustowości. ${fim}`
  },
  "this device cannot share the screen from the app": "To urządzenie nie pozwala aplikacji udostępniać ekranu.",
  "could not share the screen": "Nie udało się udostępnić ekranu. Sprawdź uprawnienia systemowe.",
  "the system did not give the screen sound":
    "System nie udostępnił dźwięku ekranu. Pozostałe osoby widzą ekran, ale go nie słyszą. W systemie macOS otwórz Ustawienia systemowe › Prywatność i ochrona › Nagrywanie ekranu i dźwięku systemowego, włącz Orwell i otwórz aplikację ponownie.",
  "the screen sound would carry the call":
    "Dźwięk nie został wysłany. Zawiera tu też głosy z rozmowy, więc inni słyszeliby samych siebie. Aby wysłać dźwięk, zaktualizuj przeglądarkę lub udostępnij kartę.",
  "this system cannot share the screen sound":
    "Ten system nie pozwala udostępniać dźwięku ekranu. Pozostałe osoby widzą ekran, ale go nie słyszą.",
  "the browser did not give the screen sound":
    "Przeglądarka nie udostępniła dźwięku ekranu. Pozostałe osoby widzą ekran, ale go nie słyszą. Aby wysłać dźwięk, udostępnij ekran ponownie: wybierz kartę lub zaznacz pole dźwięku w oknie wyboru przeglądarki.",
  "someone already shares a screen in this call":
    "W tej rozmowie udostępniane są już 2 ekrany. To maksimum. Poczekaj, aż jedno udostępnianie się zakończy.",
  "the call has the maximum of cameras": "W tej rozmowie osiągnięto już maksymalną liczbę kamer. Najpierw wyłącz jedną kamerę.",
  "the call is full": "Ta rozmowa jest pełna. Serwer nie pomieści więcej osób.",
  "the server is full of broadcasts": "Serwer obsługuje już maksymalną liczbę transmisji. Spróbuj ponownie za chwilę.",
  "no media key for this person yet": (detalhe) => {
    const nome = detalhe["nome"]
    const quem = typeof nome === "string" && nome !== "" ? nome : "jednej osoby w tej rozmowie"
    return `Nie słychać jeszcze ${quem}: brakuje klucza rozmowy. Dźwięk włączy się sam, gdy klucz dotrze.`
  },
  "the microphone keeps stopping": "Twój mikrofon zatrzymywał się kilkukrotnie. Opuść rozmowę i dołącz ponownie.",
  "the sound of this person is not here yet": (detalhe) => {
    const nome = detalhe["nome"]
    const quem = typeof nome === "string" && nome !== "" ? nome : "jednej osoby w tej rozmowie"
    return `Nie słychać jeszcze ${quem}. Aplikacja ponownie prosi o dźwięk.`
  },
  "your media is not going out yet": (detalhe) => {
    const fonte = detalhe["fonte"]
    if (fonte === "camara") return "Twoja kamera jeszcze nie nadaje: trwa przygotowywanie szyfrowania."
    if (fonte === "ecra") return "Twój ekran nie jest jeszcze udostępniany: trwa przygotowywanie szyfrowania."
    if (fonte === "ecra-som") return "Dźwięk twojego ekranu jeszcze nie jest wysyłany: trwa przygotowywanie szyfrowania."
    if (fonte === "musica") return "Twoja muzyka jeszcze nie jest wysyłana: trwa przygotowywanie szyfrowania."
    return "Twój mikrofon jeszcze nie nadaje: trwa przygotowywanie szyfrowania."
  },
  "the call media could not be encrypted": (detalhe) => {
    const fonte = detalhe["fonte"]
    const base = "Szyfrowanie rozmowy nie było gotowe. Nic nie jest wysyłane bez szyfrowania."
    if (fonte === "camara") return `${base} Pozostałe osoby nie widzą twojej kamery.`
    if (fonte === "ecra") return `${base} twój ekran nie został udostępniony.`
    if (fonte === "ecra-som") return `${base} Pozostałe osoby widzą twój ekran, ale nie słyszą jego dźwięku.`
    if (fonte === "musica") return `${base} twoja muzyka nie została wysłana.`
    return `${base} Jesteś poza rozmową. Dołącz ponownie.`
  },
  "this device is in too many calls": "To urządzenie bierze udział w zbyt wielu rozmowach. Najpierw opuść jedną rozmowę.",
  "too many call requests": "Zbyt wiele żądań połączenia w ciągu tej minuty. Odczekaj minutę.",
  "this server does not relay call media": "Ten serwer nie przekazuje dźwięku ani obrazu rozmów.",
  "join the call first": "Najpierw dołącz do rozmowy.",
  "the call server refused the request": "Serwer rozmów odrzucił żądanie. Spróbuj ponownie.",
  "could not announce you in the call": "Nie udało się poinformować pozostałych o twoim dołączeniu. Opuść rozmowę i dołącz ponownie.",
  "the call media key failed": "Klucz rozmowy się nie odnowił. Opuść rozmowę i dołącz ponownie.",
  "the call media failed": "Połączenie w rozmowie nie powiodło się. Opuść rozmowę i dołącz ponownie.",
  "audio-invalid-profile": "Ten profil głosu nie istnieje. Wybierz profil z listy.",
  "audio-invalid-stage": "Ten etap głosu nie istnieje. Wybierz etap z listy.",
  "audio-invalid-strength": "Siła tłumienia musi mieścić się w zakresie od 0 do 100 %.",
  "audio-preference-save-failed": "Wybór dotyczy tego urządzenia. Nie udało się zapisać go na koncie.",
  "audio-preview-unavailable": "Ta przeglądarka nie obsługuje przetwarzania głosu. Wypróbuj inną przeglądarkę lub aplikację.",
  "audio-preview-failed": "Nie udało się otworzyć mikrofonu, aby odsłuchać głos. Sprawdź uprawnienia mikrofonu.",
  "audio-invalid-threshold": "Próg wejścia audio musi mieścić się w zakresie od -80 do 0 dB.",
  "audio-meter-denied": "Przeglądarka nie pozwala Orwellowi korzystać z mikrofonu. Nadaj Orwellowi uprawnienia do mikrofonu i otwórz ten ekran ponownie.",
  "audio-meter-failed": "Mikrofon się nie otworzył. Zamknij inne aplikacje, które z niego korzystają, i otwórz ten ekran ponownie.",

  /* Files and pages. */
  "could not read the page": "Nie udało się odczytać strony.",

  /* Video in posts (508 to 514). */
  "the video is too large": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `Wideo jest za duże. Maksymalny rozmiar to ${Math.round(detalhe["max"] / 1_048_576)} MB.`
      : "Wideo jest za duże.",
  "the video is too long": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number" ? `Wideo jest za długie. Maksymalny czas to ${detalhe["max"]} s.` : "Wideo jest za długie.",
  "this video format is not accepted": "Ten format wideo nie jest obsługiwany. Użyj MP4, WebM lub MOV.",
  "the video upload was cancelled": "Przesyłanie wideo zostało anulowane. Post został usunięty.",
  "could not read this video": "To urządzenie nie może odczytać tego wideo. Wybierz inne.",
  "a video upload is already in progress": "Wideo już się przesyła. Poczekaj, aż proces się zakończy.",
  "the video upload failed": "Przesyłanie wideo zostało przerwane. Post został usunięty. Opublikuj go ponownie.",
  "the video compression was cancelled": "Kompresja wideo została anulowana. Wideo nie zostało dołączone.",
  "this video cannot be sent safely":
    "Tego wideo nie można bezpiecznie wysłać. Orwell nie może usunąć jego ukrytych danych, np. miejsca, w którym je nagrano. Wyeksportuj je ponownie z innej aplikacji i spróbuj jeszcze raz.",
  "the original image is too large to send": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `Oryginał jest za duży, aby go wysłać. Maksymalny rozmiar to ${Math.round(detalhe["max"] / 1024)} KB.`
      : "Oryginał jest za duży, aby go wysłać.",
  "the attachment request failed": "Żądanie pliku nie powiodło się. Spróbuj ponownie.",

  /* The media store on this device (520 to 522). */
  "media store is full": "Pamięć na obrazy na tym urządzeniu jest pełna. Nowe obrazy nie są tu zapisywane.",
  "media store failed": "Nie udało się zapisać obrazu na tym urządzeniu.",
  "media blob is damaged": 'Obraz na tym urządzeniu jest uszkodzony. Użyj opcji "Pobierz", aby pobrać go ponownie.',
  "conversation archive page is missing": "Strona starszych wiadomości nie otworzyła się na tym urządzeniu. Kliknij ponownie, aby przejść do wcześniejszych.",
  "media blob could not be opened now": "Obraz się teraz nie otworzył. Nadal jest na tym urządzeniu. Spróbuj ponownie.",

  /* Friends and feed. */
  "too many friend lists in a row":
    "Wyświetlana lista znajomych zmieniła się 3 razy z rzędu. Nowa lista zostanie wysłana wraz z kolejnym postem.",

  /* Devices. */
  "this device is not on the account's list":
    "Serwer nie rozpoznaje tego urządzenia jako urządzenia należącego do konta. To urządzenie nie może się zalogować.",
  /* Account state between devices. Programming errors of the interface, but they reach the screen if they happen. */
  "read mark channel is invalid": "Znacznik odczytu nie ma prawidłowego kanału. Znacznik nie został zapisany.",
  "read mark time is invalid": "Znacznik odczytu nie ma prawidłowego czasu. Znacznik nie został zapisany.",
  "preference key is invalid": "Nazwa tego ustawienia jest nieprawidłowa. Ustawienie nie zostało zapisane.",
  "preference value is too long": "To ustawienie jest za długie. Ustawienie nie zostało zapisane.",
  "too many preferences": (detalhe) =>
    typeof detalhe["tecto"] === "number" ? `To konto ma już maksymalną liczbę ustawień (${detalhe["tecto"]}). Nowe ustawienie nie zostało zapisane.` : "To konto osiągnęło już maksymalną liczbę ustawień. Nowe ustawienie nie zostało zapisane.",
  "archive channel is invalid": "Ta rozmowa nie ma prawidłowego kanału. Rozmowa nie została zarchiwizowana.",

  /* Device revocation. */
  "device-revoke-no-account-key": "Tylko urządzenie główne może odłączać urządzenia. Odłącz je z urządzenia głównego.",
  "device-revoke-unsupported": "Ten serwer nie obsługuje odłączania urządzeń. Nic się nie zmieniło.",
  "device-key-invalid": "Klucz tego urządzenia jest nieprawidłowy. Nic się nie zmieniło.",
  "device-revoke-self": "Nie możesz odłączyć tego urządzenia z niego samego. Odłącz je z innego urządzenia.",
  /* The fifth device and device names (1.4.0). */
  "device-replace-self": "To urządzenie dodaje nowe urządzenie, więc nie może się wylogować. Wybierz inne urządzenie.",
  "device-replace-last-key": "To ostatnie urządzenie główne konta, więc nie może się wylogować. Wybierz inne urządzenie.",
  "device-replace-not-in-manifest": "Tego urządzenia nie ma teraz na liście konta. Wybierz ponownie.",
  "this account is full, so choose the device that leaves": "To konto ma 4 urządzenia. Wybierz urządzenie, które ma się wylogować.",
  "device-rename-invalid": "Wpisz nazwę, która ma od 1 do 40 znaków.",
  "device-revoke-manifest-unread": "Nie udało się odczytać listy urządzeń konta. Nic się nie zmieniło. Spróbuj ponownie.",
  "device-not-in-manifest": "To urządzenie nie znajduje się na liście konta. Nic się nie zmieniło.",
  "device-revoke-manifest-refused": (detalhe) =>
    detalhe["reason"] === "no-answer" ? "Serwer nie odpowiedział na czas. To urządzenie jest już oznaczone jako odłączone. Powtórz, aby dokończyć odłączanie." : "Serwer nie zaakceptował nowej listy urządzeń. Nic się nie zmieniło. Spróbuj ponownie.",
  "device-revoke-incomplete": (detalhe) =>
    Array.isArray(detalhe["channels"]) ? `Urządzenie opuściło konto, ale nadal znajduje się w ${detalhe["channels"].length} społecznościach. Powtórz odłączenie, aby dokończyć.` : "Urządzenie opuściło konto, ale nadal znajduje się w niektórych społecznościach. Powtórz odłączenie, aby dokończyć.",
  "device-revoked": "To urządzenie opuściło konto.",
  "pairing-unfinished": "To urządzenie nie dokończyło dołączania do konta. Zaloguj się ponownie.",
  "public-room-banned": "Moderator usunął to konto ze społeczności Orwella. Nie możesz tam czytać ani pisać.",
  "public-room-migration-failed": "Niektóre pokoje społeczności Orwella nie zostały jeszcze przeniesione. Aplikacja wkrótce spróbuje ponownie.",
  "the public room could not be read": "Nie udało się teraz odczytać społeczności Orwella. Aplikacja spróbuje ponownie sama.",
  "public-room-join-failed": "Aplikacja nie mogła teraz dołączyć do społeczności Orwella. Spróbuje ponownie sama.",
  "the public room refused this send": (detalhe) =>
    detalhe["code"] === "pub-banido"
      ? "Moderator usunął to konto ze społeczności Orwella. Nie możesz tam pisać."
      : detalhe["code"] === "pub-ritmo"
        ? "Wysłano za dużo wiadomości. Poczekaj minutę i spróbuj ponownie."
        : detalhe["code"] === "pub-grande"
          ? "Ta wiadomość jest za duża dla społeczności Orwella. Wyślij mniejszy plik."
          : detalhe["code"] === "pub-tipo"
            ? "Społeczność Orwella nie przyjmuje tego rodzaju wiadomości."
            : "Społeczność Orwella nie przyjęła tej wiadomości. Spróbuj ponownie.",
  "public-event-too-large": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `To jest za duże dla społeczności Orwella. Maksymalny rozmiar to ${Math.round(detalhe["max"] / 1024)} KB, tekst i zdjęcia razem.`
      : "Ta wiadomość jest za duża dla społeczności Orwella. Wyślij mniejszy plik.",
  "this server has no public room": "Ten serwer nie ma społeczności Orwella.",
  "could not join the voice room": "Nie udało się dołączyć do tego pokoju głosowego. Spróbuj ponownie.",
  "you may not ban this person here": "Nie możesz zbanować tej osoby w tej społeczności.",
  "you are timed out in this community": "Masz przerwę w tej społeczności. Możesz znowu pisać, gdy się skończy.",
  "slow mode is on in this room, wait before you write again": "W tym pokoju jest włączony tryb powolny. Poczekaj chwilę i wyślij ponownie.",
  "you may not time out this person here": "Nie możesz nałożyć przerwy tej osobie w tej społeczności.",
  "the timeout length is not valid": "Wybierz przerwę od 1 minuty do 28 dni.",
  "you may not change slow mode in this room": "Nie możesz zmienić trybu powolnego w tym pokoju.",
  "this account is banned from this channel": "Ta osoba ma bana w tej społeczności. Moderator musi najpierw cofnąć bana.",
  "the server records the founder of the public room": "Serwer zapisuje, kto założył społeczność Orwella. Nikt nie może jej przejąć.",
  "the public room has no seats to repair": "Społeczność Orwella nie ma miejsc do naprawy.",
  "the older messages did not load": "Starsze wiadomości się nie wczytały. Spróbuj ponownie.",
  "this room is not a feed room in the public community": "Ten pokój w publicznej społeczności nie jest pokojem tablicy.",
  "this server does not support public feed rooms": "Ten serwer nie obsługuje jeszcze pokoi tablicy w tej społeczności.",
  "the public room has no posts or polls": "Społeczność Orwella nie ma postów ani ankiet.",
  "friend requests go in a direct conversation, not in the public room":
    "Zaproszenie do znajomych wyślij w rozmowie prywatnej. Społeczność Orwella go nie przenosi.",
  "this account file is from a device that left the account":
    "Ten plik nie otwiera już konta. Użyj nowszego pliku.",
  "this account is full, so the file cannot add a device":
    "To konto ma już cztery urządzenia. Usuń jedno na innym urządzeniu i spróbuj ponownie.",
  "this account file cannot add a device":
    "Ten plik nie może dodać urządzenia. Zapisz nowy plik na innym urządzeniu należącym do konta.",
  "the server did not add this device to the account": "Serwer nie dodał tego urządzenia do konta. Spróbuj ponownie.",
  "account-channel-foreign":
    "W kanale konta znajdowało się urządzenie nienależące do tego konta. To urządzenie opuściło ten kanał. Stan przechodzi dalej po ponownym utworzeniu kanału.",
  "this call server does not carry music": "Ten serwer rozmów nie obsługuje jeszcze muzyki. Rozmowa trwa dalej bez niej.",
  "could not read this audio file": (detalhe) =>
    typeof detalhe["nome"] === "string" && detalhe["nome"] !== "" ? `Nie udało się odczytać "${detalhe["nome"]}". Lista przechodzi do kolejnego pliku.` : "Nie udało się odczytać tego pliku. Lista przechodzi do kolejnego pliku.",
  "could not play this audio file": 'Przeglądarka nie pozwoliła na odtworzenie pliku. Naciśnij "Odtwórz" ponownie.',
  "the chosen source gave no sound": "Wybrane źródło nie przekazało dźwięku. Udostępnij ponownie: w oknie wyboru przeglądarki zaznacz pole dźwięku.",
  "this device does not give the system sound": "To urządzenie nie przekazuje dźwięku systemowego do aplikacji. Wymagany jest system Windows lub macOS 14.2 lub nowszy.",
  "could not capture this sound source": "Nie udało się przechwycić tego źródła dźwięku. Sprawdź uprawnienia systemowe.",
  "this device cannot capture a sound source": "Ta przeglądarka nie pozwala przechwytywać dźwięku ze źródła. Użyj plików lub aplikacji desktopowej.",
  "the system does not allow recording the sound":
    "System macOS nie pozwala aplikacji nagrywać dźwięku. Otwórz Ustawienia systemowe › Prywatność i ochrona › Nagrywanie ekranu i dźwięku systemowego, włącz Orwell i otwórz aplikację ponownie.",
  "the system does not allow the microphone":
    "System macOS nie pozwala Orwellowi korzystać z mikrofonu. Otwórz Ustawienia systemowe › Prywatność i ochrona › Mikrofon, włącz Orwell i otwórz aplikację ponownie.",
  "the system does not allow the camera":
    "System macOS nie pozwala Orwellowi korzystać z kamery. Otwórz Ustawienia systemowe › Prywatność i ochrona › Kamera, włącz Orwell i otwórz aplikację ponownie.",
  "you may not add a bot to this community": "Bota może dodać tylko założyciel lub administrator, który może zapraszać osoby. Poproś jedną z tych osób, aby go dodała.",
  "the bot could not be removed": "Aplikacja nie mogła usunąć bota. Spróbuj ponownie.",
  "a bot does not run in the public community": "Bot nie działa w publicznej społeczności Orwella. Wybierz inną społeczność.",
  "this bot needs the desktop app": "Ten bot czyta strony internetowe. W przeglądarce nie może tego robić. Użyj aplikacji Orwell na Windows lub macOS.",
}

/** Why the microphone or the camera did not open, by the name of the browser error. See `porqueNaoAbriu` in `pt.ts`. */
function whyItDidNotOpen(detalhe: DetalheDoErro): string {
  switch (detalhe["nome"]) {
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "To urządzenie nie ma podłączonego mikrofonu."
    case "NotReadableError":
    case "TrackStartError":
      return "Używa go inna aplikacja."
    case "OverconstrainedError":
      return "Wybrane urządzenie nie pasuje. Wybierz inne w Ustawieniach."
    default:
      return "Sprawdź uprawnienia systemu."
  }
}
