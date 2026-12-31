import type { DetalheDoErro, FraseDeErro } from "../lib/codigosDeErro.js"
import type { Traducao } from "../strings.js"

/**
 * The interface in English. A partial overlay on the Portuguese base.
 *
 * Anything missing here falls through to `pt.ts`, key by key, so this file can
 * grow a screen at a time without ever putting a raw key on screen. What it
 * must NOT do is leave a single screen half and half: a settings pane with
 * three English labels and two Portuguese ones reads as a bug, not as work in
 * progress. Translate by group, and finish the group.
 *
 * Three rules that are not style:
 *
 * - **No em dashes.** The Portuguese copy does not use them in interface text
 *   and neither does this. A colon or a full stop carries the same weight
 *   without the width.
 * - **Watch the width.** English is usually shorter than Portuguese, and that
 *   is not free either: a dozen scripts in `scripts/medir-*.mjs` assert pixel
 *   geometry, and a button that shrinks moves everything beside it. Where a
 *   label sits in a fixed slot next to others, this keeps roughly the
 *   Portuguese length rather than the shortest possible wording.
 * - **Same signature.** A function here takes exactly the arguments the
 *   Portuguese one takes, and the compiler enforces it. The plural branches
 *   have to be reproduced, not simplified: "1 room" and "4 rooms" are two
 *   sentences in both languages.
 *
 * The voice is the Portuguese voice: blunt about what the app cannot do, never
 * cheerful about failure, and it says "channel", "category" and "room" for the
 * three levels of the hierarchy. Never "server" for a channel: what you join
 * is a channel, and the homeserver is a different animal that learns as little
 * as possible. See `terminologia.test.ts`, which holds that line in Portuguese.
 */
/** Reasons 1 to 7, shared by the report sheet and the founder inbox. See `pt.ts`. */
const MOTIVOS_DA_DENUNCIA = {
  1: "Sexual abuse of children",
  2: "Threats or incitement to violence",
  3: "Harassment or stalking",
  4: "Intimate images without consent",
  5: "Fraud, phishing or spam",
  6: "Hate speech",
  7: "Other illegal content",
} as const

export const en: Traducao = {
  common: {
    close: "Close",
    remove: "Remove",
    retry: "Try again",
    you: "You",
    copyFailed: "could not copy",
    unsupported: "this version of the app does not do that yet",
    cancel: "Cancel",
    connectionOnline: "connected",
    connectionConnecting: "connecting…",
    connectionReconnecting: "reconnecting…",
    connectionOffline: "no connection",
    /** How long ago, and the limits next to a field (20/11/2026). */
    tempo: {
      agoraMesmo: "just now",
      haMinutos: (n: number): string => `${n} min ago`,
      haHoras: (n: number): string => `${n} h ago`,
      ontem: "yesterday",
      hojeAs: (hora: string): string => `today, ${hora}`,
    },
    maximo: (limite: string): string => `(max. ${limite})`,
    /** The header of the diagnostic log the person copies (20/11/2026). */
    diagnostico: {
      titulo: "Orwell: diagnostic log",
      gerado: (quando: string): string => `generated: ${quando}`,
      conta: (quem: string): string => `account: ${quem}`,
      ligacao: (estado: string): string => `connection: ${estado}`,
      canais: (n: number): string => `channels: ${n}`,
      eventos: (n: number): string => `events: ${n}`,
    },
    pasteNotImage: "The pasted content is not an image the app can read. Use PNG, JPEG, GIF, WebP or AVIF.",
    imageShrunk: (de: string, para: string): string => `Image reduced from ${de} to ${para}.`,
    gifParado: (tem: string, maximo: string): string =>
      `The GIF is ${tem}. To stay animated, the maximum is ${maximo}. It is now still.`,
    gifParadoNaMensagem: "This GIF is too large to animate. It will be sent as a still image.",
    imagesShrunk: (n: number, de: string, para: string): string => `${n} images reduced from ${de} to ${para}.`,
    spoilerShow: "Show hidden text",
  },

  media: {
    noutroAparelho: "This image is stored on another device.",
    ficheiroNoutroAparelho: "This file is stored on another device.",
    trazer: "Fetch",
    aTrazer: "Fetching...",
    ninguemTem: "No device of this account and no connected member has this image. Try again later.",
    // Copy and save what a message carries: one short verb per button; the numbered forms say which picture.
    copiarImagem: "Copy image",
    copiarImagemN: (numero: number): string => `Copy image ${numero}`,
    descarregar: "Download",
    descarregarN: (numero: number): string => `Download image ${numero}`,
    descarregarFicheiro: (nome: string): string => `Download ${nome}`,
    copiarLigacao: "Copy message link",
    imagemCopiada: "Image copied.",
    imagemSemSuporte: "This browser cannot copy images.",
    imagemRecusada: "The browser did not allow the copy.",
    ligacaoCopiada: "Link copied.",
    semBytes: "This image is no longer on this device.",
  },

  connection: {
    banner: "No connection. Trying to reconnect…",
    semLigacaoHa: (tempo: string): string => `No connection for ${tempo}.`,
    duracao: (minutos: number): string =>
      minutos < 1
        ? "less than 1 min"
        : minutos < 60
          ? `${minutos} min`
          : Math.floor(minutos / 60) === 1
            ? "1 hour"
            : `${Math.floor(minutos / 60)} hours`,
    ligarAgora: "Connect now",
    tentaSozinha: "The app tries again automatically. This button tries now.",
    aLigar: "Connecting…",
    composerEspera: "Sends later",
    separadorParado: "This tab no longer connects to the server. Close the other tabs or reload.",
    anexosOffline: "Images and files need a connection.",
  },

  ficheiroDaConta: {
    nomeDoFicheiro: "account.enclave",
  },

  /** See the Portuguese note. The word "update" does not appear on a button on
   *  purpose: none of this updates anything. */
  actualizacao: {
    titulo: "There is a newer version of Orwell",
    versoes: (instalada: string, disponivel: string): string =>
      `You have ${instalada} installed. Version ${disponivel} is out.`,
    versoesComNome: (instalada: string, disponivel: string, nome: string): string =>
      `You have ${instalada} installed. Version ${disponivel} "${nome}" is out.`,
    nota: "Download the new version. Install it over this one.",
    descarregar: "Go to the downloads page",
    dispensar: "Dismiss",
    dispensarTitulo: (versao: string): string => `Stop telling me about ${versao}`,
    somaRotulo: "Installer SHA-256",
    somaNota: "Check this sum after downloading. If it does not match, do not install.",
    webTexto: "New version. Reload to continue.",
    webDetalhe: "This tab no longer sends or receives.",
    /** With a call open (1.4.17): the tab stops when the call ends. Reloading ends the call. */
    webTextoEmChamada: "New version. Reload after the call.",
    webDetalheEmChamada: "If you reload now, the call ends.",
    webRecarregar: "Reload",
    emVerificacao: (quando: string): string => `New version in verification. It installs from ${quando}.`,
    emVerificacaoNota: "The app installs it by itself, or asks you first. You do not need to download it.",
  },

  separadores: {
    titulo: "You already have Orwell open in another tab.",
    texto: "Your account works in only one tab at a time.",
    usar: "Use this tab",
    aPedir: "Asking the other tab…",
    nota: "When you use this tab, the other one stops. If you close the other one, this one opens by itself.",
    semProteccao: "This browser cannot protect against two open tabs. Use Orwell in one tab only.",
    semResposta: "The other tab does not answer. Use this one anyway?",
    forcar: "Use this one anyway",
    temConvite: "This tab has an invite. Select \"Use this tab\" to open it.",
    temEmparelhamento: "This tab has a pairing link. Select \"Use this tab\" to open it.",
    outroEscritor: "Close the other Orwell tabs and reload.",
  },

  errors: {
    codigo: (n: number): string => `Error ${n}`,
    desconhecido: "The app does not know this error.",
    boot: "Could not open the local storage of this device.",
    crashTitle: "Something went wrong.",
    crashCallEnded: "The call ended. Your microphone, camera and screen share are off.",
    reload: "Reload",
    reloadLoopTitle: "The app stopped reloading.",
    membersFailed: "Could not load the members.",
  },

  gate: {
    splashTitle: "Orwell",
    splashBody: "Opening…",
    /**
     * "Did you know?" on the opening screen (1.3.40): one tip per start, in a
     * shuffle-bag order per device (`dicas.ts`). A plain array: adding a tip is
     * one line here and one in the other catalog, in the same place. Each claim was checked against the code before it shipped.
     */
    dicas: [
      "The server stores your messages encrypted and cannot read them.",
      "The server does not store who wrote each message.",
      "Your name and your picture are encrypted. The server does not see them.",
      "Voice and video calls are end-to-end encrypted, also in group rooms.",
      "Orwell does not ask for a phone number or an email to create an account.",
      "Orwell has no ads and does not sell data. There is no data to sell.",
      "Orwell's code is open (AGPL-3.0). Anyone can read it and check it.",
      "Orwell's server is in Europe.",
      "Your account lives on your device. Keep your account file in a safe place.",
      "You can use the same account on up to 4 devices.",
      "If you lose all your devices and your account file, no one can recover the account. Not even us.",
      "In Settings you can see the devices where your account is open.",
      "In the feed, your posts only show to your friends.",
      "You can report a problem from inside the app, in Settings.",
      "Orwell is built as a public service.",
      "Your messages are encrypted on your device before they leave it.",
      "Orwell uses MLS, an open standard for group encryption (RFC 9420).",
      "In group calls, the server only passes encrypted sound and video. It cannot hear or see them.",
      "Your history is stored encrypted on your devices.",
      "Your password never leaves your device.",
      "The app has no trackers and no usage analytics.",
      "Orwell is independent. It has no investors.",
      "Anyone can run their own Orwell server.",
      "To move your account to a new device, use your account file.",
      "Orwell works in the browser and as an app for Windows and Mac.",
      "You can change the app language in Settings.",
      "Found a bug? Report it in the app or on GitHub.",
      "Orwell has no ads. It runs on the people who support it.",
    ],
    server: "Server",
    serverInvalid: "This server address is not valid.",
    /** The proof of work of a new account, before its first connection (1.3.26). */
    aPrepararConta: (percentagem: number) => `Preparing the account… ${percentagem} %`,
    advanced: "Advanced options",
    vaultExists: "There is already an account on this device.",
    goToUnlock: "Sign in to the account on this device",
    importImagensEmFalta: (n: number): string =>
      n === 1
        ? "The account is in. 1 image did not stay on this device. You can get it from another device."
        : `The account is in. ${n} images did not stay on this device. You can get them from another device.`,
    memorizarFalhou: "You are in, but the session could not be remembered on this device.",
    canalOficial: "Join the official Orwell community",
  },

  /** The way in (21/11/2026): the approved mock-ups, word for word in Portuguese. See `pt.ts`. */
  entrada: {
    bemVindo: "Welcome to Orwell",
    criarConta: "Create account",
    comFicheiro: "Sign in with the account file",
    comOutroAparelho: "Sign in with another device",
    voltar: "Back",
    nome: "Name",
    palavraPasse: "Password",
    palavraPasseOutraVez: "Type the password again",
    /** 1.4.16 F10a: the create screen with an invite on the page, and the eye on the one password field. */
    jaTenhoConta: "I already have an account",
    mostrarPalavraPasse: "Show the password",
    esconderPalavraPasse: "Hide the password",
    conviteNaPagina: "You opened an invite to a community.",
    entrarNoConvite: "Join the community of this invite",
    minimo: "Minimum 8 characters.",
    curta: "The password has fewer than 8 characters.",
    diferentes: "The passwords are not the same.",
    tenhoConvite: "I have an invite code",
    codigoDeConvite: "Invite code",
    aCriar: "Creating the account…",
    versaoAntiga: "This version of Orwell is old. Update to create an account.",
    actualizar: "Update",
    guardarTitulo: "Save the account file",
    guardarTexto: "You need it to sign in to your account on another device.",
    guardarFicheiro: "Save the file",
    aPrepararFicheiro: "Preparing the file…",
    faixa: "You have not saved the account file yet.",
    faixaGuardar: "Save",
    guardado: "Account file saved.",
    /** After a browser download: the page cannot know if the file is there (L-5, 1.4.20). */
    haveFileTitle: "Do you have the file?",
    haveFileBody: (name: string): string => `The download started. Look for "${name}" in the downloads of this device.`,
    haveFile: "I have the file",
    escolherFicheiro: "Choose file",
    arrastarOu: "Drag the file here or",
    escolheO: "choose it",
    trocar: "Change",
    entrar: "Sign in",
    aEntrar: "Signing in…",
    ola: (nome: string): string => `Hello, ${nome}`,
    olaSemNome: "Hello",
    manterSessao: "Keep me signed in",
    aAbrir: "Opening…",
    esqueci: "I forgot my password",
    outraConta: "Use another account",
    esquecesteTitulo: "Did you forget your password?",
    esquecesteTexto: "Sign in another way and choose a new password.",
    removido: "This device left the account.",
    voltarAConta: "Back to an account on this device",
  },

  /** Sign in with another device, on both sides (21/11/2026). See `pt.ts`. */
  juntarAparelho: {
    novoLead: "On the device that has your account, open Settings › Add a device.",
    lerCamara: "Read the code with the camera",
    colarCodigo: "Or paste the code",
    continuar: "Continue",
    codigoInvalido: "This is not a code to add a device.",
    aLigar: "Connecting to the other device…",
    palavrasTitulo: "Are the words the same?",
    palavrasNoNovo: "Compare them with the screen of the other device.",
    palavrasNaConta: "Compare them with the screen of the new device.",
    sim: "Yes, add the device",
    nao: "They are not the same",
    confirmadoAqui: "Now confirm on the other device.",
    aReceber: "Getting your conversations…",
    estasDentro: "You are in",
    palavraPasseDaConta: "Account password",
    /* After Erro 140 (S4, 21/11/2026): the way out for a person who forgot the account password. */
    forgotAccountPassword:
      "Forgot the account password? Tap Cancel. On your other device, open Settings › Account and security › Change the password, and choose I forgot the current password. Then add this device again.",
    abrir: "Open Orwell",
    falhou: "The device was not added.",
    titulo: "Add a device",
    contaLead: "On the new device, choose Sign in with another device. Then read this code with its camera.",
    copiarCodigo: "Copy the code",
    codigoCopiado: "Code copied.",
    aEspera: "Waiting for the new device…",
    concluido: "The new device is in the account.",
    qrAlt: "Code to read with the camera of the new device",
    novoNaConta: "New device on your account",
    fuiEu: "It was me",
    remover: "Remove",
  },

  /** Settings › Account and security (21/11/2026). See `pt.ts`. */
  contaESeguranca: {
    titulo: "Account and security",
    mudar: "Change the password",
    guardarFicheiro: "Save the account file",
    aparelhos: "Devices",
    juntar: "Add a device",
    actual: "Current password",
    /* S4 (21/11/2026): a change proven by the open vault. */
    forgotCurrent: "I forgot the current password",
    forgotCurrentNote:
      "This device is open, so it can change the password without the current one. Your other devices take the new password when they connect.",
    nova: "New password",
    novaOutraVez: "Type the new password again",
    nota: "The account has one password on all its devices. The new one replaces it on all of them: devices that are off change when they connect. Account files you saved before still open with the old password.",
    mudada: "Password changed. Your other devices take it when they connect. Save a new file now.",
    guardarNovo: "Save a new account file",
  },

  pairing: {
    joinLead:
      "On the device that has the other account, open Settings › Add a device. Then read the code with the camera, or paste the code here.",
    scan: "Read the code with the camera",
    scanning: "Point the camera at the code on the other device.",
    stopScan: "Stop the camera",
    cameraDenied: "The browser did not give access to the camera. Paste the code.",
    cameraUnavailable: "This device has no camera. Paste the code.",
    pasteLabel: "Or paste the code",
    pasteAction: "Continue",
    linkInvalid: "This is not a code to add a device.",
    keyLead: "Choose a password for this device.",
    connecting: "Connecting to the other device…",
    waitingHost: "Waiting for the other device…",
    sasLead: "Compare the words on the two screens.",
    sasSame: "Yes, they are the same",
    sasDifferent: "They are not the same",
    sasConfirmedHere: "Now confirm on the other device.",
    receivingState: "Receiving your data…",
    stateMissing: "Your data did not arrive in time. It arrives when the two devices are connected.",
    profileMissing: "Your profile did not arrive from the main device yet. It arrives when the two devices are connected.",
    doneHostBody: "The new device gets messages now. The old conversations go from here to it. Keep this device on until the history arrives.",
    noAccountKey: "Add or remove devices on another device of the account.",
    serverUnsupported: "This server cannot pair devices yet.",
    gateHasAccount: "This device already has an account. To pair, use a device without an account.",
    gateInvalid: "This pairing link cannot be read.",
    fromChat: "This link adds one of your devices. Open it only on the new device, never from a chat.",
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
      outro: "Device",
    },
    nomePadrao: (tipo: string, cliente: string): string => (cliente ? `${tipo} · ${cliente}` : tipo),
    semNome: (data: string): string => `Device added on ${data}`,
    ultimoUso: (data: string): string => `Last used ${data}`,
    usadoHoje: "Used today",
    sai: (nome: string, quando: string): string => `This account has 4 devices. ${nome}, ${String(quando).toLowerCase()}, will be signed out.`,
    saiCurto: (nome: string): string => `${nome} will be signed out.`,
    nenhumPodeSair: "This account has 4 devices, and no device can sign out for the new device. Remove a device first.",
    escolherOutro: "Choose another device",
    escolherTitulo: "Which device signs out?",
    escolherLead: "The new device takes the place of the device you choose. The device you choose signs out and leaves every channel.",
    escolherConfirmar: "Choose this device",
    protegidoEste: "This device. It adds the new device, so it stays.",
    protegidoChave: "The last main device of the account. It stays.",
    renomear: "Rename",
    renomearTitulo: "Rename the device",
    renomearCampo: "Name",
    renomearPadrao: "Use the default name",
    renomearGuardar: "Save",
    renomeado: "The device has a new name.",
    remover: "Remove",
    substituido: (data: string): string => `A new device took the place of this device on ${data}.`,
    cheioTitulo: "This account has 4 devices",
    cheioLead: "To add this device, one device must sign out. The device that signs out leaves every channel.",
    cheioConfirmar: "Sign out the device and continue",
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
    newTitle: "Sign in with another device",
    newLead: "On the device that has your account, open Settings › Add a device.",
    orType: "or type the code",
    lasts: "The code works one time, for 5 minutes.",
    newCode: "New code",
    showCode: "Show a code on this device",
    qrAlt: "Code to read with the camera of the device that has the account",
    hostTitle: "Add a device",
    camera: "Camera",
    typeLabel: "Or type the code",
    continue: "Continue",
    invalid: "Type the 6 characters of the code.",
  },
  rail: {
    profile: "Me",
    chat: "Communities",
    social: "Feed",
    people: "Friends",
    settings: "Settings",
    explore: "Explore",
    /** The rail button of Explore, as label and tooltip (1.4.13): its own button, named in full. */
    exploreCommunities: "Explore communities",
    marketplace: "Marketplace",
    support: "Support Orwell on Ko-fi",
    menu: "Open the side panel",
    porAtender: (quantas: number): string => (quantas === 1 ? "1 unattended" : `${quantas} unattended`),
    /** A nudge not seen yet, in words, for the Friends button (`AvisosDoCarril`). */
    cotoveladaPorVer: (nome: string): string => `${nome} nudged you.`,
    /* The rail notices without a number (20/11/2026), said to whoever cannot
       see the shapes. Why each one exists is written in `linguas/pt.ts`. */
    porLer: "Unread messages",
    chamada: "Call in progress",
    semLigacao: "No connection",
  },

  /* The phone layout (option B, 20/11/2026): four tabs at the bottom, and each
     conversation pushed over its list. Why each sentence exists is in `linguas/pt.ts`. */
  telemovel: {
    separadores: "Main sections",
    comunidades: "Communities",
    mensagens: "Messages",
    amigos: "Friends",
    explorar: "Explore",
    marketplace: "Marketplace",
    tu: "You",
    voltar: "Back",
    carril: "Your channels",
    novaComunidade: "Create channel",
    perfil: "Your profile",
    mural: "Feed",
    definicoes: "Settings",
    mensagensPorLer: (quantas: number): string =>
      quantas === 1 ? "1 unread conversation" : `${quantas} unread conversations`,
  },


  sidebar: {
    /** A link's wait: only the device that made the link lets people in (12/2026). */
    aEsperaDeEntrada: "waiting for the person who made the link",
    /** An accepted invite whose seat did not happen at once: the inviter's device gives it. */
    esperaPorQuemConvidou: (nome: string): string => `waiting for ${nome} to come online`,
    aEntrarNoCanal: "joining the channel",
    canalAEntrar: "Your channel",
    chegouOutroNome: "the channel that arrived has another name",
    cancelar: "Cancel",
    cancelarEspera: (nome: string): string => `Stop waiting for ${nome}`,
    cancelarEsperaSemNome: "Stop waiting",
    canalDoConvite: "Channel from the invite",
    /**
     * The name of a community we are in while its name has not arrived (1.4.7).
     * The address is not a name: the list, the header and the call dock show this.
     */
    nomeDaComunidadeACarregar: "Loading the community name…",
    esperaCancelada: "You stopped waiting. If you get in later, the channel shows up here.",
    headerProfile: "Me",
    headerChat: "Communities",
    headerSocial: "Feed",
    headerSettings: "Settings",
    newPost: "New post",
    createRoom: "Create channel",
    newRoom: "New room",
    criarSalaNaCategoria: "Create room",
    criarSalaNaCategoriaRotulo: (categoria: string): string => `Create room in ${categoria}`,
    editProfile: "Edit profile",
    noRoomsBefore: "You have no channels yet. Create one with the ",
    noRoomsAfter: " beside it.",
    /**
     * Why the "+" is grey when the account cannot create more channels
     * (1.3.26): the tooltip of the blocked button, on hover, focus and tap
     * (`BlockedButton`).
     */
    channelLimit: (quota: { maximo: number; contaNova: boolean }): string =>
      quota.contaNova
        ? "Your account is new. You can create 1 channel in the first 3 days. You can still join channels with a link."
        : `You created ${quota.maximo} channels. One account can create no more. You can still join channels with a link.`,
    /** Why "New room" is grey when the account cannot create more rooms (1.3.26). Same tooltip. */
    roomLimit: (quota: { max: number; newAccount?: boolean | undefined }): string =>
      quota.newAccount
        ? `Your account is new. You can create ${quota.max} rooms in the first 3 days.`
        : `You created ${quota.max} rooms. One account can create no more.`,
    addFriend: "Add friend",
    callPeople: (n: number): string => (n === 1 ? "1 person in a call, waiting for company" : `${n} people in a call`),
    /** The count and who they are. The whole reason is in the Portuguese sheet. */
    callWho: (frase: string, quem: string): string => `${frase}: ${quem}`,
    callingYou: (name: string): string => `${name} is calling you`,
    inCallWith: (outros: number): string =>
      outros === 0
        ? "In a call: only you"
        : outros === 1
          ? "In a call: you and 1 other"
          : `In a call: you and ${outros} others`,
    myProfile: "Your profile",
    pickName: "Pick a name",
    audioGroup: "Sound and microphone",
    accountGroup: "Notifications and settings",
    painelDeControlo: "Control panel",
    abrirDefinicoes: "Open the settings",
    statusPrompt: "What are you up to?",
    unreadCount: (n: number): string => (n === 1 ? "1 unread message" : `${n} unread messages`),
    drawerLabel: "Channels",
    collapse: (nome: string): string => `Collapse ${nome}`,
    expand: (nome: string): string => `Show ${nome}`,
    hiddenRooms: (n: number): string => (n === 1 ? "1 hidden room" : `${n} hidden rooms`),
    voiceCount: (n: number): string => (n === 1 ? "1 person in this room" : `${n} people in this room`),
    /** A voice room's state, in the row's accessible name (1.4.14): the dot's colour, in words. */
    vozLivre: "free",
    vozEmUso: (n: number): string => (n === 1 ? "in use, 1 person" : `in use, ${n} people`),
    categoryRestricted:
      "Shows only to people with the chosen roles. Other members can still read it.",
  },

  chat: {
    call: "Call",
    video: "Video",
    membersToggle: "Members",
    noRoom: "No channel open",
    inCallOne: " is in a call",
    inCallMany: " are in a call",
    joinCall: "Join",
    /** An open voice room with no call in it (26/11/2026): voice rooms have no text. */
    voiceRoomNoText: "This is a voice room. It has no text.",
    voiceRoomJoin: "Join the call",
    emptyTitle: "Start by creating a channel",
    emptyBody:
      "Only the members of a channel can read it. The server cannot read it.",
    emptyAction: "Create channel",
    /* With Explore on the server (1.4.13): a newcomer with no community has two ways in. */
    emptyTitleExplore: "Find or create a community",
    emptyBodyExplore: "Communities are private. Founders can list theirs in Explore from Properties.",
    emptyExplore: "Explore communities",
    /** Only when the official community really is listed in Explore: nothing lists it automatically. */
    emptyOficialNoExplorar: "The official Orwell community is in Explore.",
    copyText: "Copy text",
    textCopied: "text copied",
    /* Three states, three sentences. See the Portuguese note and
       `vazioDaConversa`: the middle one is the one that could not stay unsaid. */
    timelineEmpty: "Nobody has written here yet.",
    timelineEmptyBody: "Write the first message.",
    timelineEmptyLocked: "The conversation starts once the request is accepted.",
    timelineKeptTitle: "Nothing from this room is kept here.",
    timelineKeptBody:
      "This device keeps only the most recent messages of each channel. Old messages drop off over time. You did not delete anything.",
    timelineOlderTitle: "There are older messages still closed.",
    timelineOlderBody: "This device still holds history from this channel that is not on screen.",
    composerPlaceholder: "Write a message",
    send: "Send",
    sending: "sending",
    sendFailed: "not sent",
    aEsperaDeLigacao: "waiting for a connection",
    aEsperaDeLigacaoNota: "waiting for a connection. It shows the time it is sent.",
    /** A message written in a deaf room (1.3.25): it goes out when the room is received again. */
    aEsperaDaSala: "waiting for this room",
    aEsperaDaSalaNota: "waiting until you receive this room again. It shows the time it is sent.",
    discard: "Discard",
    newMessages: "↓ New messages",
    loadOlder: "Load older",
    loadingOlder: "Loading older messages…",
    inicioDoAparelho: "No older messages on this device. Messages from before it joined cannot be read here.",
    joinPending: "Request sent. You get in when the person who made the link is online.",
    joined: (name: string): string => `You joined ${name}`,
    joinedOpaco: "You joined the channel.",
    leaveTitle: "Leave this channel?",
    leaveBody: "You can no longer see the messages in this channel. You leave the member list.",
    leaveOfflineTitle: "Could not leave the channel.",
    leaveOffline: "You can leave on this device only. The other members keep seeing you in the list until someone removes you.",
    leaveOnlyHereAction: "Leave this device only",
    left: "You left the channel. It is no longer on this device.",
    forgottenHere: "Forgotten on this device. The other members keep seeing you in the list.",
    leaveOnlyHereTitle: "Leave on this device only?",
    leaveOnlyHere:
      "The channel goes out of this device only. The other members still see you in the list until someone removes you.",
    removeChannelTitle: (nome: string): string => `Delete "${nome}"?`,
    removeChannelConfirm:
      "The channel disappears for all members. You cannot undo this. The app of each member deletes the messages of the channel, but a changed app can keep them.",
    removedChannel: (nome: string): string => `"${nome}" deleted.`,
    /** The channel is catching up; a message waits for it (12/11/2026). */
    aPorEmDia: "Catching up on this conversation…",
    typing: (nomes: string[]): string => {
      if (nomes.length === 1) return `${nomes[0] ?? ""} is typing…`
      if (nomes.length === 2) return `${nomes[0] ?? ""} and ${nomes[1] ?? ""} are typing…`
      if (nomes.length === 3) return `${nomes[0] ?? ""}, ${nomes[1] ?? ""} and ${nomes[2] ?? ""} are typing…`
      // More than three: no names and no count.
      return "Several people are typing…"
    },
    unreadMark: "unread",
    unreadJump: (n: number): string => (n === 1 ? "1 unread message: go there" : `${n} unread messages: go there`),
    /** The folded line in a room for messages from someone you blocked (20/11/2026). */
    bloqueadas: (n: number): string => (n === 1 ? "Message from a blocked person" : `${n} messages from a blocked person`),
    /** Opens only the messages of that line, for this visit. */
    mostrarBloqueadas: "Show",
    imageAdd: "Attach image",
    imageDrop: (nome: string): string => `Remove ${nome}`,
    imageCompressing: "compressing…",
    imagesFull: (n: number): string => `Only ${n} images fit in one message.`,
    messageTooLong: (n: number): string => `The message is longer than ${n} characters. Shorten it, or split it in two.`,
    /** The `@all` line in the mention list. */
    mencionarTodos: "Everyone in the channel",
    fileAdd: "Attach file",
    fileDrop: (nome: string): string => `Remove ${nome}`,
    filesFull: (n: number): string => `Only ${n} files fit in one message.`,
    fileTooBig: (nome: string, limite: string): string =>
      `${nome} does not fit in this message. The maximum is ${limite}. With images or text already attached, the maximum is smaller.`,
    fileNoRoom: "This message will not take anything else. Send what you have and attach the file to the next one.",
    fileUnreadable: "Could not read that file on this device.",
    fileReading: "reading…",
    fileDownload: "Save",
    fileDownloadOf: (nome: string): string => `Save ${nome}`,
    fileBroken: "this attachment arrived damaged and cannot be saved",
    linkPreviewAsk: "Preview",
    linkPreviewDrop: "Do not preview this link",
    buzz: "Nudge",
    moreActions: "Attach or nudge",
    editedMark: "(edited)",
    editada: "edited",
    editadaAs: (hora: string): string => `edited at ${hora}`,
    messageEdit: "Edit",
    messageEditLabel: "What you meant to say",
    /* The line under the edit box, like Discord: "Esc to cancel · Enter to save". The two verbs are buttons. */
    messageEditHintEsc: "Esc to",
    messageEditCancel: "cancel",
    messageEditHintEnter: "Enter to",
    messageEditSaveVerb: "save",
    messageDelete: "Delete",
    messageMore: "More actions on this message",
    messageDeleteTitle: "Delete this message?",
    messageDeleteConfirm: "The message goes out of the conversation. Deleting does not undo what people already read.",
    messageModerate: "Delete",
    messageModerateTitle: (nome: string): string => `Delete the message of ${nome}?`,
    messageModerateConfirm: "The apps of the members hide the message. People who already read it, read it.",
    messageModerated: "Message deleted by moderation",
    /** A message of a type this version does not know (1.4.17). It stays true after an update: this device cannot read it again. */
    porActualizar: "A newer version of Orwell sent this message. This version cannot show it. Update Orwell to see the next ones.",
    messagePin: "Pin to the room",
    messageUnpin: "Unpin",
    pinnedTitle: "Pinned in this room",
    pinnedToggle: "See what is pinned in this room",
    pinnedNote:
      "A pinned message stays visible until someone unpins it or deletes it.",
    /* Two sentences for one emptiness: see the Portuguese note. Whoever cannot
       pin is not told about a door that is not there for them. */
    pinnedEmpty: "Nothing pinned in this room.",
    pinnedEmptyCanPin: "Nothing pinned in this room. Open a message's menu and choose \"Pin to the room\".",
    pinnedBy: (nome: string): string => `pinned by ${nome}`,
    pinnedNoText: "(no text)",
    pinnedDone: "Message pinned in this room.",
    pinnedUndone: "Message unpinned.",
    pinnedMark: "Pinned in this room",
    /* The bar at the top of the room (fixadas-topo): the newest pin, and the way to the others. */
    pinnedBarRegion: "Pinned messages at the top of the room",
    pinnedBarLabel: "Pinned message",
    pinnedBarCount: (posicao: number, total: number): string => `${posicao} of ${total}`,
    pinnedBarOpen: "Go to the pinned message",
    pinnedBarPrevious: "Previous pinned message",
    pinnedBarNext: "Next pinned message",
    pinnedBarHide: "Hide this bar in this room",
    pinnedBarShow: "Show at the top of the room",
    pinnedBarNotHere: "This message is not on this device. Read the pinned copy in the list.",
    buzzTitle: "Shakes the screen of the other person, with sound.",
    buzzCounting: (segundos: number): string => `${segundos}s`,
    buzzWait: (segundos: number): string =>
      segundos === 1 ? "You can send another in 1 second" : `You can send another in ${segundos} seconds`,
    searchToggle: "Search this conversation",
    searchPlaceholder: "Search",
    searchClear: "Clear",
    searchHint: "Type to search the messages in this channel.",
    searchEmpty: (termo: string): string => `Nothing found for "${termo}".`,
    searchCount: (n: number): string => (n === 1 ? "1 message found" : `${n} messages found`),
    searchMore: (mostradas: number, total: number): string =>
      `Showing the ${mostradas} most recent of ${total}. Type more to narrow it down.`,
    searchScanned: (n: number): string =>
      n === 1
        ? "Searched 1 message kept on this device."
        : `Searched ${n} messages kept on this device.`,
    searchCeiling:
      "The search finds only the messages kept on this device.",
    searchInRoom: (sala: string): string => `in ${sala}`,
    searchJump: "Go to the message",
    searchReading: "reading…",
  },

  oficial: {
    selo: "official",
    seloTitle:
      "Common channel of this server. Any account can join without an invitation. Only the server can give this seal.",
    apresentacaoTitle: "Welcome to Orwell.",
    apresentacaoBody: "This is the common channel of the server. All accounts can read it.",
    apresentacaoFechar: "Close",
  },

  novidades: {
    titulo: "Release notes",
    soLeitura: "This room is read-only. It shows the release notes of each version.",
  },

  /* The "Join us" room of the official community (1.4.13). The page itself is in English only, as approved. */
  vagas: {
    titulo: "Join us",
    soLeitura: "This room is read-only. It shows the volunteer roles. To apply, write to us by email.",
  },

  embaixador: {
    selo: "Orwell ambassador",
  },

  nomeCurto: {
    contador: (n: number, max: number): string => `${n}/${max}`,
    contadorRotulo: (n: number, max: number): string => `${n} of ${max} characters`,
    maximo: (max: number): string => `${max} characters at most.`,
  },

  members: {
    count: (n: number): string => (n === 1 ? "1 person" : `${n} people`),
    drawerLabel: "People",
    groupOnline: "Online",
    groupOffline: "Offline",
    groupHeading: (titulo: string, n: number): string => `${titulo} · ${n}`,
    // A big channel shows only who is online (12/11/2026). This line opens the rest.
    maisPessoas: (n: number): string => (n === 1 ? "+1 person on this server" : `+${n} people on this server`),
    esconderMaisPessoas: "Hide people who are offline",
    loading: "Loading…",
    empty: "Nobody here yet.",
    inviteSomeone: "Invite…",
    openChannel: "Common channel. Any account on this server can join without an invitation and read.",
    /** The quiet note in the header of the Orwell common room (1.4.1): its text rooms are not end-to-end encrypted. */
    publicCommunity: "This community is public.",
    verifyHint: (name: string): string => `Verify security with ${name}`,
    /* The column while a channel's history syncs (21/11/2026). Approved text. */
    syncingTitle: "Now syncing",
    /** Calendar days since this device was last online with this account. Never said for 0. */
    syncingAway: (days: number): string =>
      days === 1 ? "You have not signed in for 1 day" : `You have not signed in for ${days} days`,
  },

  roles: {
    title: "Roles",
    accessOnly: "Access to the channel only.",
    cryptographic: (list: string): string => `Always applies: ${list}.`,
    irreversible: (list: string): string => `Permanent: ${list}.`,
    convention: (list: string): string => `App rule: ${list}.`,
    note: "A person who is expelled can no longer read the channel. The other rules depend on the app of each person.",
    noteFinal:
      "Ending the channel is permanent. The app of each member deletes the messages of the channel, but a changed app can keep them.",
    assignElsewhere: "Giving somebody a role is done on that person's profile.",
    add: "New role",
    nameLabel: "Role name",
    namePlaceholder: "Moderator",
    sealedGroup: "Always applies",
    irreversibleGroup: "Permanent",
    conventionGroup: "App rules",
    sealedNote: "The expelled person can no longer read the channel.",
    irreversibleNote: "You cannot undo it.",
    conventionNote: "The Orwell app obeys these rules. A changed app can ignore them.",
    create: "Create role",
    edit: "Edit",
    editTitle: (role: string): string => `Edit the ${role} role`,
    rename: "Rename",
    renameTitle: (role: string): string => `Rename the ${role} role`,
    renameLabel: (role: string): string => `New name of the ${role} role`,
    save: "Save",
    deleteLabel: "Delete",
    deleteTitle: (role: string): string => `Delete the ${role} role`,
    /** The question before a role goes (L-8, 1.4.20). `n` is undefined when the member list is not here. */
    deleteQuestion: (role: string): string => `Delete the ${role} role?`,
    deleteBody: (n?: number): string =>
      n === undefined
        ? "The people who have it lose what it allows. You cannot undo this."
        : n === 0
          ? "No one has this role. You cannot undo this."
          : n === 1
            ? "1 person has this role and loses what it allows. You cannot undo this."
            : `${n} people have this role and lose what it allows. You cannot undo this.`,
    deleteNote: "People with this role lose its powers. Nobody is expelled.",
    founderRow: "Founder",
    founderNameLabel: "Name of the Founder role",
    founderNote: 'Only you can change this. The role keeps all its powers and stays first. With no name, it is "Founder".',
    alwaysFirst: "Always first",
    alwaysLast: "Always last",
    lockedTitle: "This place does not change.",
    keyboardHint: "On a keyboard, press Alt+Up or Alt+Down on a role.",
    manageBelow: "A role can manage only the roles below it.",
    reorder: "Reorder",
    reorderDone: "Done",
    reorderHint: "Move a role up or down. A role can manage only the roles below it.",
    autoSave: "Changes save on their own. Members see them right away.",
    closeRole: "Back to the roles",
    positionOf: (lugar: number, total: number): string => `Place ${lugar} of ${total}`,
    positionLabel: "Place of the role",
    moveUp: "Move up",
    moveDown: "Move down",
    founderPositionFixed: "The Founder role is always first. Its place does not change.",
    adminPositionFixed: "The admin role always comes after the Founder role. Its place does not change.",
    founderPowersFixed: "The Founder role always has every permission. Its permissions do not change.",
    founderMembers: "Only the founder of the channel has this role. You cannot give it to a different person.",
    hexLabel: "Custom colour (hex code)",
    hexUse: "Use this colour",
    hexInvalid: "Write a hex code with six digits, like #3366cc.",
    contrastRatios: (escuro: number, claro: number): string =>
      `Contrast: ${Number(escuro).toFixed(1)}:1 on the dark theme, ${Number(claro).toFixed(1)}:1 on the light theme.`,
    contrastBoth: "It passes AA (4.5:1) on the two themes.",
    contrastDarkOnly: "It passes AA (4.5:1) on the dark theme only. On the light theme, some people cannot read it.",
    contrastLightOnly: "It passes AA (4.5:1) on the light theme only. On the dark theme, some people cannot read it.",
    contrastNone: "It does not pass AA (4.5:1) on the two themes. Choose a different colour.",
    iconLabel: "Role icon",
    iconNone: "No icon",
    iconEmoji: "Choose an emoji",
    iconImage: "Upload an image",
    iconRemove: "Remove the icon",
    iconImageNote: "This device makes the image 64 by 64 pixels and removes its metadata before it sends it.",
    iconError: "This image cannot be an icon. Choose a different image.",
    hoistLabel: "Show members of this role apart from online members",
    hoistNote: "When this is off, the members of this role show under Online.",
    mentionableLabel: "Allow anyone to @mention this role",
    mentionableNote: "People who can mention everyone can always mention this role.",
    powers: {
      expulsar: "expel",
      convidar: "invite",
      renomear: "rename",
      mover: "move",
      eliminar: "end the channel",
      fixar: "pin messages",
      atender: "handle tickets",
      moderar: "moderate",
      gerircargos: "manage roles",
      gerirsalas: "manage rooms",
      escrever: "write",
      anexar: "attach files",
      reagir: "react",
      mencionartodos: "mention everyone and roles",
      mencionavel: "anyone can mention this role",
      ligar: "join voice",
      falar: "speak",
      video: "turn on video",
      ecra: "share the screen",
      transmitir: "share the screen",
      votacoes: "create polls",
      musica: "play music",
      silenciarvoz: "mute in voice",
      ensurdecer: "deafen",
      desligar: "disconnect from the call",
      prioridade: "priority in voice",
      banir: "ban",
      silenciar: "time out",
      gerireventos: "manage events",
      gerirregras: "manage rules",
      gerirconvites: "manage invites",
      verregisto: "see the log",
      apelidos: "change nicknames",
    },
    colourLabel: "Colour",
    colourNone: "No colour",
    colourNoneTitle: "No colour. The role uses the colour of the app.",
    colourTitle: (cor: string): string => `${cor} colour`,
    colourNames: {
      rosa: "Pink",
      coral: "Coral",
      ambar: "Amber",
      lima: "Lime",
      menta: "Mint",
      turquesa: "Turquoise",
      ceu: "Sky",
      lilas: "Lilac",
      vermelho: "Red",
      laranja: "Orange",
      amarelo: "Yellow",
      verde: "Green",
      esmeralda: "Emerald",
      azul: "Blue",
      violeta: "Violet",
      fucsia: "Fuchsia",
    },
  },

  memberRoles: {
    title: (channel: string): string => `Roles in ${channel}`,
    has: (n: number): string => (n === 1 ? "Has 1 role" : `Has ${n} roles`),
    available: "Can receive",
    none: "No roles in this channel.",
    founder: "Founded this channel.",
    founderNamed: (role: string): string => `${role}. Founded this channel.`,
    admin: "Channel administrator.",
    noneDeclared: "This channel has no roles yet. Create them in the channel properties.",
    founderLocked:
      "You cannot change the roles of the channel founder.",
  },

  cargosEPermissoes: {
    titulo: "Roles and permissions",
    ordemTitulo: "Order of the roles",
    ordemNota: "The role at the top manages the roles below it.",
    ordemComoMudar: "Drag a role, or use the arrows, to change the order.",
    posicaoNova: (cargo: string, lugar: number, total: number): string => `"${cargo}" is now in place ${lugar} of ${total}.`,
    ordemFixa: "Administration always stays at the top. Everyone in the channel sees this order.",
    fundador: "The person who founded the channel is above all roles.",
    subir: (cargo: string): string => `Move the ${cargo} role up`,
    descer: (cargo: string): string => `Move the ${cargo} role down`,
    arrastar: (cargo: string): string => `Drag the ${cargo} role`,
    abrir: (cargo: string): string => `Open the ${cargo} role`,
    novo: "New role",
    novoNome: "Name of the new role",
    criar: "Create",
    nome: (cargo: string): string => `Name of the ${cargo} role`,
    cor: (cargo: string): string => `Colour of the ${cargo} role`,
    semCor: "No colour",
    apagar: (cargo: string): string => `Delete the ${cargo} role`,
    permissoesDe: (cargo: string): string => `Permissions of the ${cargo} role`,
    bloqueado: "You cannot change this role. It is at your level or above.",
    semPoder: "You do not have this permission, so you cannot give it.",
    implicada: (de: string): string => `Comes with "${de}".`,
    todosTitulo: "Everyone",
    todosNota: "What all the people in the channel can do, with or without a role.",
    natureza: {
      cifra: "The encryption makes sure of this.",
      semVolta: "App rule. You cannot undo it.",
      combinado: "App rule. A changed app can ignore it.",
    },
    sobreposicoesTitulo: "Permissions per room",
    sobreposicoesNota:
      "A room or a category can give or remove a permission for a role. This is an app rule: the room has no key of its own, and the people in the channel can read all rooms.",
    lugar: "Room or category",
    categoria: (nome: string): string => `Category ${nome}`,
    sala: (nome: string): string => `Room ${nome}`,
    todos: "Everyone",
    estado: { herda: "Inherit", da: "Give", tira: "Remove" },
    estadoDe: (poder: string, cargo: string, lugar: string): string => `${poder} for ${cargo} in ${lugar}`,
    semLugares: "This channel has no rooms yet.",
    semPermissaoNoLugar: "You cannot change the permissions of this place.",
    delegacaoDesligada: "Only the founder and the administration change roles now. Somebody in the channel has an old version of the app.",
  },

  cargos: {
    listLabel: "Roles of the channel",
    tabsLabel: "Parts of the role",
    tabAppearance: "Appearance",
    tabPermissions: "Permissions",
    tabMembers: "Members",
    back: "All roles",
    open: "View",
    openTitle: (role: string): string => `View the ${role} role`,
    adminName: "Administrator",
    adminReadOnly: "This role comes with the channel. It always has all the permissions, and you cannot delete it.",
    adminAppearance: "You can change the name and the colour of this role. The permissions do not change.",
    adminWarning: "This role has everything. To give only a part, create a new role and select the permissions.",
    previewLabel: "Preview",
    previewNote: "This is how the role shows in the list of members.",
    previewPerson: "Ana",
    groups: {
      gerir: "Manage channel",
      membros: "Members",
      mensagens: "Messages",
      voz: "Voice",
      outras: "Other",
    },
    powerHelp: {
      expulsar: "Remove a person from the channel. The person cannot read the new messages.",
      convidar: "Bring new people into the channel.",
      renomear: "Change the name of the channel and arrange the rooms and the categories.",
      mover: "Move a person from one voice room to a different one.",
      eliminar: "End the channel for all members. You cannot undo it.",
      fixar: "Pin and unpin messages at the top of a room.",
      atender: "Take tickets, change their status and close them.",
      moderar: "Delete messages of other people, delete closed tickets and change nicknames.",
      gerircargos: "Create, change and give the roles below its own. It never gives more than it has.",
      gerirsalas: "Create and arrange rooms and categories, and their permissions.",
      escrever: "Write messages in the rooms.",
      anexar: "Attach files to messages.",
      reagir: "React to messages.",
      mencionartodos: "Write @all to mention everyone in the channel, and mention any role. In a muted room, @all does not notify.",
      mencionavel: "Anyone can write @ and the name of this role to notify the people who have it.",
      ligar: "Join the voice rooms.",
      falar: "Speak in a voice room.",
      video: "Turn on the camera in a voice room.",
      ecra: "Share the screen in a voice room.",
      transmitir: "Share the screen in a voice room. Administrators always have it. The everyone role does not have it by default.",
      votacoes: "Create polls in the rooms of the channel. Administrators always have it. No other role has it by default.",
      musica: "Play music in a voice room.",
      silenciarvoz: "Mute the microphone of a different person in voice.",
      ensurdecer: "Remove the sound for a different person in voice.",
      desligar: "Remove a person from the voice call.",
      prioridade: "Speak over the other people in voice.",
      banir: "Remove a person from the channel and stop the person from coming back.",
      silenciar: "Stop a person from writing in the channel for some time.",
      gerireventos: "Create and change the events of the channel.",
      gerirregras: "Create and change the automatic rules of the channel.",
      gerirconvites: "See, pause and delete the invites of the channel.",
      verregisto: "Read the log of what the roles did.",
      apelidos: "Change the nickname of other people in this channel.",
    },
    membersCount: (n: number): string => (n === 1 ? "1 member" : `${n} members`),
    membersNone: "Nobody has this role.",
    addMembers: "Add members",
    addMember: "Add",
    addMemberTitle: (name: string): string => `Give this role to ${name}`,
    removeMember: "Remove",
    removeMemberTitle: (name: string): string => `Remove this role from ${name}`,
    candidatesNone: "All members already have this role.",
    doneAdding: "Done",
    membersElsewhere: "To give or remove this role, open the profile of the person in the list of members.",
    membersNew: "Create the role first. Then you can give it to members.",
    membersAdmin: "You name and remove an administrator in the menu of the person.",
  },

  verify: {
    title: "Verify security",
    note: "Compare this number with the other person by voice or in person. If it matches, the connection is secure.",
    unavailable: "Could not verify this person now.",
  },

  call: {
    noutroAparelhoTitulo: "Join the call here?",
    noutroAparelhoPergunta: (aparelho: string | null): string =>
      aparelho ? `You are in a call on ${aparelho}. Join here and leave there?` : "You are in a call on another device. Join here and leave there?",
    noutroAparelhoEntrar: "Join here",
    semTransmitir: "Screen sharing is limited to some roles here. Ask a channel admin to give you this permission.",
    /** A timed-out member in voice (1.4.11): the microphone, camera and screen stay off. */
    silenciadoAte: (hora: string): string => `You are in a timeout until ${hora}. Your microphone, camera and screen stay off.`,
    waiting: "waiting for somebody to join",
    people: (n: number): string => `${n} ${n === 1 ? "person" : "people"}`,
    micOn: "Turn microphone on",
    micOff: "Turn microphone off",
    cameraOn: "Turn camera on",
    cameraOff: "Turn camera off",
    soundOn: "Turn sound on",
    soundOff: "Turn sound off",
    shareScreen: "Share screen",
    stopScreen: "Stop sharing",
    screenAria: (sharing: boolean): string => (sharing ? "Sharing screen. Stop sharing." : "Share screen."),
    shareScreenBySfu: "This call carries voice only.",
    shareScreenByPeople: (limite: number, _porServidor = false): string =>
      `With more than ${limite} people in the call, you cannot share your screen.`,
    sharingOf: (name: string): string => `${name} is sharing their screen`,
    screenOf: (name: string): string => `${name}'s screen`,
    screenSelf: "Your screen",
    aPartilhar: "You are sharing your screen",
    presentesNoPalco: "Who is in the call",
    presenteCalado: "Microphone off",
    presenteSemSom: "Sound off",
    pararPartilha: "Stop",
    screenSoundVolume: "Screen sound volume",
    ecraInteiro: "View full screen",
    sairDoEcraInteiro: "Exit full screen",
    screenSoundSharing: "Sharing the system sound",
    screenSoundMutedSelf: "The system sound is muted",
    screenSoundMute: "Mute the screen sound",
    screenSoundUnmute: "Turn on the screen sound",
    /* The invite being viewed, and who is viewing. The whole reason is in the
       Portuguese sheet: someone's screen is now seen by choice. */
    screenWatch: "Watch",
    screenStopWatching: "Stop watching",
    screenWatchAria: (name: string): string => `Watch ${name}'s screen`,
    screenStopWatchingAria: (name: string): string => `Stop watching ${name}'s screen`,
    screenViewers: (n: number): string =>
      n === 0 ? "Nobody watching" : n === 1 ? "1 watching" : `${n} watching`,
    aoVivo: "LIVE",
    verATransmissao: "Watch the stream",
    verATransmissaoDe: (name: string): string => `Watch the stream from ${name}`,
    micAria: (muted: boolean): string =>
      muted ? "Muted. Turn microphone on." : "Microphone on. Turn microphone off.",
    soundAria: (off: boolean): string => (off ? "No sound. Turn sound on." : "Sound on. Turn sound off."),
    micBySound: "Muted because the sound is off",
    videoLimitado: (razao: "bandwidth" | "cpu", _altura: number): string =>
      razao === "bandwidth" ? "picture reduced: slow network" : "picture reduced: slow device",
    micOptions: "Microphone options",
    soundOptions: "Sound options",
    inputDeviceDefault: "Whatever the system picks",
    inputDevicesLocked:
      "Microphones only appear by name after you have given microphone access once.",
    inputDevicesNone: "No microphone found.",
    inputDevicePick: "Choose microphone…",
    inputVolume: "Input volume…",
    notificationVolume: "Notification volume…",
    audioSettings: "Audio settings…",
    leave: "Leave the call",
    self: "you",
    selfFallback: "You",
    connected: "connected",
    connecting: "connecting…",
    naChamadaSemSom: "in the call, no sound yet",
    semSomHaMuito: "in the call, but no sound reaches here",
    semAnuncio: "listening, not announced",
    semLigacao: "could not connect to this person",
    silenced: "muted by you",
    micOffOf: (name: string): string => `${name} muted their own microphone`,
    silencedByYouOf: (name: string): string => `You muted ${name}: their volume is at zero on your side`,
    soundOffOf: (name: string): string => `${name} has the sound off`,
    volumeOf: (label: string): string => `${label}'s volume`,
    menuSection: "In this call",
    menuSilence: "Silence for me",
    menuUnsilence: "Hear again",
    menuVolume: "Volume",
    menuVolumeValor: (pct: number): string => `${pct} %`,
    menuVolumeRepor: "Reset to normal volume, 100 %",
    personMenu: (label: string): string => `More actions for ${label}`,
    avisoCaminhosDiferentesDe: (nome: string): string => `You and ${nome} cannot hear each other. Both of you, leave the call and join again.`,
    avisoCaminhosDiferentes:
      "One person in this call cannot hear you. Both of you, leave the call and join again.",
    avisoEntradaFalhou:
      "The call did not start. Try again. If it fails again, copy the log in Settings, Diagnostics.",
    avisoARelegar: "The connection dropped. The call is connecting again.",
    avisoPresencaCaducouDe: (nome: string): string => `${nome} lost the connection and left the call.`,
    avisoPresencaCaducou: "One person lost the connection and left the call.",
    avisoFechar: "Dismiss the warning",
    vistaAria: (sala: string): string => `Call in ${sala}`,
    pessoasNaChamada: "People in the call",
    controlos: "Call controls",
    soPalco: "Show only the stage",
    focoAria: (nome: string): string => `${nome}, in focus`,
    /** The action on the notice of an incoming call in a direct conversation (21/11/2026): stops the ring on this device. */
    declineRing: "Decline",
  },

  ecra: {
    escolherTitulo: "Choose what to share",
    escolherLead: "The people in the call see this until you stop sharing.",
    ecras: "Screens",
    janelas: "Windows",
    ecraInteiroNota: "A whole screen shows everything that appears on it, system notifications included.",
    semNome: "Window with no name",
    aCarregar: "Looking for what there is to share…",
    vazio: "There is nothing to share right now.",
    escolherAria: (nome: string): string => `Share ${nome}`,
    escolherSomTitulo: "Where the sound comes from",
    escolherSomLead: "The others hear the sound. They do not see the window.",
    escolherSomAria: (nome: string): string => `Share the sound of ${nome}`,
    somDoSistemaNota:
      "The system sound goes with the screen. This sound includes the voice of the call, and the others can hear themselves with a delay. To mute it, press 'Mute the screen sound' in the call.",
    permissaoTitulo: "macOS is not allowing screen recording",
    permissaoCorpo:
      "Open macOS Settings, Privacy and Security, Screen Recording, and turn on Orwell. Without this, you cannot share your screen.",
    permissaoReiniciar:
      "Then quit Orwell and open it again.",
    permissaoAbrir: "Open Settings",
  },

  social: {
    title: "Posts",
    placeholder: "Write a post. Only your friends can see it.",
    titlePlaceholder: "Title",
    imagesFull: (n: number): string => `Only ${n} images fit in one post.`,
    imagesNoRoom: "This post will not take more images. Publish what you have and put the image in another one.",
    fileAdd: "Attach file",
    fileDrop: (nome: string): string => `Remove ${nome}`,
    filesFull: (n: number): string => `Only ${n} files fit in one post.`,
    fileTooBig: (nome: string, limite: string): string =>
      `${nome} does not fit in this post. The maximum is ${limite}. With images or text already attached, the maximum is smaller.`,
    fileNoRoom: "This post will not take anything else. Publish what you have and put the file in another one.",
    fileUnreadable: "Could not read that file on this device.",
    attachVideo: "Attach video",
    recordVideo: "Record video",
    videoOnlyOne: "A post takes one video only. Remove the video from the draft to choose another.",
    videoReading: "Reading the video…",
    videoDrop: (nome: string): string => `Remove ${nome}`,
    videoSending: (feitas: number, de: number): string => `Sending the video: part ${feitas} of ${de}.`,
    videoSendCancel: "Cancel the upload",
    videoOnlyThisSession: "This video is too large for the vault on this device. It stays only in this session until someone asks for it.",
    videoPlay: (nome: string, duracao: string): string => `Watch the video ${nome} (${duracao})`,
    videoReceiving: (feitas: number, de: number): string => `The video is arriving: part ${feitas} of ${de}.`,
    videoNotHere: "The video is not on this device.",
    videoAsking: "Asking for the video…",
    videoNobody: "No member with this video is online now. Try again later.",
    videoFailed: "The video arrived with errors. Ask for it again.",
    videoCannotPlay: "This device cannot show this video.",
    /** The video player's controls, in the feed and in chat. Short labels: they sit on buttons. */
    playerPlay: "Play",
    playerPause: "Pause",
    playerMute: "Mute",
    playerUnmute: "Unmute",
    playerCaptions: "Captions",
    playerFullScreen: "Full screen",
    playerExitFullScreen: "Exit full screen",
    playerPosition: "Position in the video",
    playerVolume: "Volume",
    playerVolumeValue: (percentagem: number): string => `${percentagem} %`,
    /** For screen readers, on the position slider: "1 minute 12 seconds of 4 minutes 3 seconds". */
    playerTime: (atual: number, total: number): string => {
      const falar = (segundos: number): string => {
        const t = Math.max(0, Math.round(segundos))
        const m = Math.floor(t / 60)
        const s = t % 60
        const sg = `${s} ${s === 1 ? "second" : "seconds"}`
        if (m === 0) return sg
        const mn = `${m} ${m === 1 ? "minute" : "minutes"}`
        return s === 0 ? mn : `${mn} ${sg}`
      }
      return `${falar(atual)} of ${falar(total)}`
    },
    attachImage: "Attach image",
    addLink: "Add link",
    image: "Image",
    link: "Link",
    ctrlEnter: "Ctrl+Enter publishes",
    publishing: "publishing…",
    publish: "Publish",
    emptyTitle: "No posts yet.",
    emptyBody: "Post something or add a friend. Posts from your friends appear here.",
    emptyCircleTitle: "There is nothing to read yet.",
    olderPosts: "Show older posts",
    emptyCircleBody: (people: number): string =>
      `${people === 1 ? "You have 1 friend" : `You have ${people} friends`}. No post has arrived yet. New posts appear here.`,
    emptyTagTitle: (tag: string): string => `Nothing with #${tag}.`,
    emptyTagBody: "No post has this tag.",
    support: "Support",
    filterByTag: (tag: string): string => `Show only #${tag}`,
    filterChip: (tag: string): string => `Showing only #${tag}: click to see everything`,
    filterClear: "Show everything",
    tagPreview: "goes with",
    viewImage: "See bigger",
    imageFallbackName: "Image",
    imagePrev: "Previous photograph",
    imageNext: "Next photograph",
    imageAt: (n: number, total: number): string => `Photograph ${n} of ${total}`,
    imageGo: (n: number): string => `See photograph ${n}`,
    copyAuthor: "Copy address",
    authorCopied: "address copied",
    /* The "…" of a post (1.4.16, F16): a menu with Copy link, Copy text, Edit and Delete post. */
    postMenu: "More actions",
    copyLink: "Copy link",
    edit: "Edit",
    editingChip: "Editing the post: only the caption changes.",
    editCancel: "Cancel",
    save: "Save",
    deleteAction: "Delete",
    /** The post menu item (1.4.14): the friends feed, the profile and feed rooms. */
    deletePost: "Delete post",
    deleteTitle: "Delete this post?",
    deleteConfirm: "It is removed for everyone. This cannot be undone.",
    deleted: "post deleted",
    edited: (when: string): string => `edited on ${when}`,
    like: "Like",
    likeUndo: "Take back the like",
    dislike: "Dislike",
    dislikeUndo: "Take back the dislike",
    commentsToggle: (n: number): string => (n === 0 ? "Comments" : n === 1 ? "1 comment" : `${n} comments`),
    commentsEmpty: "Nobody has commented yet. Write the first one below.",
    commentPlaceholder: "Write a comment…",
    commentSend: "Comment",
    voteFailed: "could not record the vote",
    commentFailed: "could not comment",
    commentDelete: "Delete the comment",
    commentDeleteTitle: "Delete the comment?",
    commentDeleteConfirm: "The comment goes out of the post. Deleting does not undo what people already read.",
    commentDeleted: "comment deleted",
    commentDeleteFailed: "could not delete the comment",
    untitled: "Post",
    untitledPhoto: "Photograph",
    untitledLink: "Link",
  },

  /** The feed views (Focus, Grid, List, phone), for any source: friends or a community room. */
  feed: {
    publicRoomNotice: "Posts in this community are public.",
    novaPublicacao: "New post",
    vistas: "Feed view",
    foco: "Focus",
    grelha: "Grid",
    lista: "List",
    proximasDosAmigos: "Next from friends",
    proximasDaSala: "Next in this room",
    abrir: (nome: string, inicio: string): string => `Post from ${nome}: ${inicio}`,
    semTexto: "Post without text",
    /** The label on a text tile with a heading (profile mockup, 12/2026). */
    notaRotulo: "Note",
    /** The foot of a long text tile: the whole text opens in Focus. */
    lerMais: (minutos: number): string => `Read more · ${minutos} min`,
    conversaSobre: (nome: string): string => `Conversation about ${nome}'s post`,
    quemVeAmigos: (nome: string): string => `Only the people in ${nome}'s feed see this conversation.`,
    quemVeSala: "Only the people who can see this room see this conversation.",
    responderA: (nome: string): string => `Reply to ${nome}…`,
    enviarComentario: "Send comment",
    comentarios: (n: number): string => (n === 1 ? "1 comment" : `${n} comments`),
    aTuaPublicacao: "Your post",
    amigosRecentes: "Friends who posted recently",
    amigos: "Friends",
    publicaramRecentemente: "Recently posted",
    reaccoesTotal: (n: number): string => (n === 1 ? "1 reaction" : `${n} reactions`),
    maisMidia: (n: number): string => `${n} more`,
    soAmigosVeem: "Only your friends see this.",
    reaccoes: { like: "Like", love: "Love", care: "Care", haha: "Haha", wow: "Wow", sad: "Sad", angry: "Angry" },
    retirarReaccao: (nome: string): string => `Take back ${nome}`,
    maisReaccoes: "More reactions",
    respostas: "Replies",
    emRespostaA: (nome: string): string => `In reply to ${nome}`,
    responder: "Reply",
    aResponderA: (nome: string): string => `Replying to ${nome}`,
    cancelarResposta: "Cancel reply",
    previsaoSemSom: "Muted preview",
    pararPrevisao: "Stop the preview",
    salaDeFeed: "Feed room",
    salaQuemVe: "Only the people who can see this room see its posts.",
    escreverNaSala: (nome: string): string => `Write a post in ${nome}`,
    salaVaziaTitulo: "No posts yet",
    salaVaziaCorpo: "Posts in this room show here.",
    fixar: "Pin",
    desafixar: "Unpin",
    esconder: "Hide",
    mostrar: "Show again",
    fecharComentarios: "Lock comments",
    abrirComentarios: "Unlock comments",
    editor: {
      barra: "Formatting",
      negrito: "Bold",
      italico: "Italic",
      sublinhado: "Underline",
      rasurado: "Strikethrough",
      tamanho: "Text size",
      normal: "Normal",
      grande: "Large",
      titulo: "Title",
      listaComMarcas: "Bulleted list",
      listaNumerada: "Numbered list",
      citacao: "Quote",
      ligacao: "Link",
      enderecoDaLigacao: "Link address",
      aplicarLigacao: "Apply",
      removerLigacao: "Remove link",
      cor: "Text colour",
      corPorOmissao: "Default",
      cores: {
        red: "Red",
        orange: "Orange",
        amber: "Amber",
        green: "Green",
        teal: "Teal",
        cyan: "Cyan",
        blue: "Blue",
        indigo: "Indigo",
        violet: "Violet",
        pink: "Pink",
        brown: "Brown",
        grey: "Grey",
      },
      contador: (n: number, max: number): string => `${n} of ${max}`,
      demasiadoLongo: (max: number): string => `This post is too long. The maximum is ${max} characters.`,
    },
  },
  people: {
    title: "Friends",
    sealed: "on this device only",
    sealedTitle:
      "This list stays on your devices only. The server does not know who your friends are.",
    searchPlaceholder: "Search by name, status or address…",
    noMatch: (query: string): string => `Nothing for "${query}".`,
    /* An answer to a search, which is not the same thing as an invitation.
       See the Portuguese note: this used to carry the "you know nobody yet"
       lecture underneath it. */
    noMatchBody: (n: number): string =>
      n === 1
        ? "Searched the one friend on this list, by name, status and address."
        : `Searched all ${n} friends on this list, by name, status and address.`,
    noMatchAction: "Show all",
    emptyTitle: "Nobody is here yet.",
    emptyBody:
      "Profiles appear when you join channels or add friends.",
    noFriendsTitle: "You have no friends here yet.",
    noFriendsBody: (n: number): string =>
      `You know ${n === 1 ? "one person" : `${n} people`} from your channels. To be friends, send a friend request. The other person must accept it.`,
    copyAddress: "Copy address",
    addressCopied: "address copied",
    requestsTitle: "Requests",
    accept: "Accept",
    accepted: "accepted. That person now sees what you publish",
    presence: "online",
    presenceIdle: "offline",
    presenceBusy: "busy",
    presenceTitle:
      "Green: this person was active in the last 10 minutes.",
    presenceTitleLive:
      "Green: online now. Your channels also see when you are online.",
    friendsTitle: "Contacts",
    wantsToBeFriends: (name: string): string => `${name} wants to be your friend`,
    requestWaits: "Waiting for your answer.",
    requestSent: (name: string): string => `You asked ${name} to be friends`,
    requestSentWait: "Waiting for that person's answer.",
    escritaEspera: "You can only exchange messages once the request is accepted.",
    escritaAceitaPrimeiro: "Accept the friend request so you can exchange messages.",
    escritaSemAmizade: "Private messages are between friends. Send a friend request to talk.",
    decline: "Decline",
    declined: "request declined",
    accepting: "accepting…",
    acceptedMutual: (name: string): string => `${name} is your friend`,
    acceptedPending: (name: string): string =>
      `${name} can now see your posts. You will see the posts of ${name} when they are online.`,
    asideLabel: "Friends and conversations",
    tabsLabel: "Friends tabs",
    titleCount: (n: number): string => `Friends (${n})`,
    tab: {
      amigos: "All",
      recebidos: "Received",
      enviados: "Sent",
      encontrar: "Find",
    },
    pendingCount: (n: number): string =>
      n === 1 ? "1 request waiting for an answer" : `${n} requests waiting for an answer`,
    directsTitle: "Private messages",
    directsEmpty: "None open. Pick somebody from the list to start talking.",
    directMine: "You: ",
    directFriendRequest: "Friend request",
    directClose: "Close conversation",
    directUnread: (n: number): string => `${n} unread`,
    backToList: "Back to the conversations",
    noPendingTitle: "Nothing waiting.",
    noPendingBody: "Friend requests made to you appear here, and in the bell.",
    unfriend: "Undo friendship",
    unfriendTitle: (name: string): string => `Undo the friendship with ${name}?`,
    unfriendConfirm: "You stop seeing the posts of each other.",
    directClosed: "Conversation closed. Nothing was erased. It comes back when a message arrives.",
    directReopen: "Reopen",
    unfriendDone: (name: string): string => `the friendship with ${name} is undone`,
    rowMore: (name: string): string => `More actions for ${name}`,

    sentTitle: "Sent requests",
    sentEmptyTitle: "No request is waiting.",
    sentEmptyBody: "The requests you make stay here until the person answers.",
    sentAt: (quando: string): string => `Sent ${quando}`,
    cancelRequest: "Cancel request",
    cancelled: "request cancelled",

    findTitle: "Find friends",
    findBody:
      "Show your QR code or send your link. To add someone, paste the link of that person.",
    myQrAlt: "The QR of your friend link",
    myLink: "Your friend link",
    copyLink: "Copy link",
    linkCopied: "friend link copied",
    pasteLabel: "Paste a link or an address",
    pastePlaceholder: "https://… or @name:server",
    pasteOpen: "Open profile",
    pasteInvalid: "This is not a friend link or an account address.",
    scanQr: "Scan QR",
    friendLinkInvalid: "This friend link cannot be read. Ask that person for a new link.",
    friendLinkOtherServer: "This account is on a different server. You can add friends only from your server.",
    scanning: "Point the camera at the QR of the friend link.",

    block: "Block",
    blockTitle: (name: string): string => `Block ${name}?`,
    blockBody:
      "This person can no longer write to you, send you a friend request or see your posts.",
    blockDone: (name: string): string => `${name} is blocked`,
    unblock: "Unblock",
    blockedState: "Blocked on this device",
    unblockDone: (name: string): string => `${name} is unblocked. To be friends again, a new request is necessary.`,
    escritaBloqueado: "You blocked this person. Unblock them in Settings to talk again.",
  },

  /** See the Portuguese note. */
  compressao: {
    aComprimir: "Compressing…",
    progresso: "Compression progress",
    cancelar: "Cancel",
    enviarOriginal: "Send original",
    reduzido: (de: string, para: string): string => `Reduced from ${de} to ${para}.`,
    vaiOOriginal: "The original goes, without the location and the camera data.",
    semTranscodificacao: (maximo: string): string => `This device cannot shrink videos. The original goes, up to ${maximo}.`,
    naoReduziu: (maximo: string): string => `This video could not be shrunk. The original goes, up to ${maximo}.`,
  },

  activity: {
    title: "How you appear",
    online: "Online",
    busy: "Busy",
    away: "Away",
    invisible: "Invisible",
    custom: "Custom…",
    busyNote: "While you are busy, system notifications stay quiet.",
    current: (activity: "online" | "ocupado" | "ausente" | "invisivel"): string =>
      activity === "invisivel"
        ? "Invisible: you appear offline to the others"
        : activity === "ocupado"
          ? "Busy: other people see you like this"
          : activity === "ausente"
            ? "Away: other people see you like this"
            : "Online: other people see you like this",
    invisibleNote:
      "Other people see you as offline. The server knows that you are connected, so it can deliver your messages.",
    latencyServer: (ms: number): string => `${ms} ms to the server`,
    latencyPeer: (ms: number): string => `${ms} ms to the people in the call`,
    latencyTail: (ms: number): string => ` · ${ms} ms`,
    stateLine: (estado: string, aSeguir: string | null): string => (aSeguir ? `${estado} · ${aSeguir}` : estado),
  },

  arquivados: {
    titulo: "Archived",
    nota: "Channels that you were removed from. You can read what stays on this device, but you cannot write.",
    vazio: "No archived channels.",
    desde: (quando: string): string => `archived on ${quando}`,
    ver: "View history",
    esconder: "Hide history",
    historicoDe: (canal: string): string => `History of ${canal}`,
    semMensagens: "No message with text was kept.",
    apagar: "Delete",
    apagarTitulo: (canal: string): string => `Delete the history of ${canal}?`,
    apagarCorpo: "The history goes out of this device permanently. There is no other copy.",
    apagado: "History deleted.",
  },

  sincronia: {
    lugar: "Chat history is syncing.",
    lugarData: (data: string): string => `You joined on ${data}.`,
    /** P-06: the marker where events this device could not read were. */
    lacuna: "Some messages here did not arrive on this device. No member can send them now.",
    aReceber: "Receiving the channel…",
    historico: (feitas: number, total: number): string => `Getting the history: ${feitas} of ${total} messages.`,
    historicoMedia: (feitas: number, total: number): string => `Getting the files: ${feitas} of ${total}.`,
    historicoSemIrmao: "The main device does not answer. The older messages come when it is on.",
    /* A stopped transfer that will resume (20/11/2026). Approved text. */
    historicoEmFalta: (faltam: number): string =>
      faltam === 1
        ? "1 message is missing on this device. Sync will resume in a moment."
        : `${faltam} messages are missing on this device. Sync will resume in a moment.`,
    /* The same, when the exact number is not known (a sibling before 1.3.26). Approved text. */
    historicoEmFaltaSemNumero: "Some messages are missing on this device. Sync will resume in a moment.",
    historicoPerdidas: (perdidas: number): string =>
      perdidas === 1
        ? "1 older message did not come: the main device could not send it."
        : `${perdidas} older messages did not come: the main device could not send them.`,
    /* Files that failed three times and were skipped (1.3.27): during the transfer and at its end. */
    historicoFicheirosPerdidos: (n: number): string =>
      n === 1 ? "1 file did not come: the main device could not send it." : `${n} files did not come: the main device could not send them.`,
    /* A page of history that failed three times (22/11/2026): its channel's rest is skipped, and the sync continues. */
    /* The other device is before 1.4.20: it cannot say, nor send, what is past the newest 400 of a room. */
    historyOlderUnknown: "Your other device may still have older messages. Update Orwell on it to bring them here.",
    historyNotReceived: (n: number): string =>
      n === 1 ? "1 message did not come. The sync continued without it." : `${n} messages did not come. The sync continued without them.`,
    /* A plan stopped because no other device of the account answered (23/11/2026). It resumes when one is online. */
    historyWaitingForDevice: (n: number): string =>
      n === 1
        ? "1 message is missing on this device. It comes when your other device is online."
        : `${n} messages are missing on this device. They come when your other device is online.`,
    historyWaitingForDeviceNoNumber: "Some messages are missing on this device. They come when your other device is online.",
    /* This device has no connection while the history comes (23/11/2026). The bar stops and says so. */
    historyOffline: "No connection. The history continues when this device is online.",
    historicoFechar: "Close the history notice",
    /* On the gate, when the vault locked during a history sync (1.3.27). */
    historyLockedMidSync: "Locked. The history continues after you unlock.",
    /* On the device that sends the history to a freshly paired one. Approved text. */
    envioTitulo: "Keep this device on",
    envioCorpo: "Your phone is getting your message history from this device. Do not close Orwell here until it is done.",
    envioProgresso: (m: number, mTotal: number, f: number, fTotal: number | null): string =>
      fTotal === null
        ? `Sent: ${m} of ${mTotal} messages`
        : `Sent: ${m} of ${mTotal} messages · ${f} of ${fTotal} photos`,
    parte: (nome: string, recebidos: number, esperados: number): string => `${nome}: ${recebidos} of ${esperados}`,
    tipos: {
      fundador: "Founding",
      cargo: "Roles",
      atribuicao: "Who has roles",
      categoria: "Categories",
      sala: "Rooms",
      apagamento: "Deleted items",
      publicacao: "Posts",
      comentario: "Comments",
      gosto: "Likes",
      voto: "Votes",
      ticket: "Tickets",
    },
    titulo: "Same as the other members",
    nota: "Compares each channel with what the other members have. When something is missing, this device asks for it.",
    vazio: "You are not in a channel yet.",
    estados: {
      igual: "Same",
      "a-reparar": "Receiving what is missing",
      "sem-resposta": "No answer from the other members",
      "por-comparar": "Not compared yet",
    },
    ultima: (hora: string): string => `Last comparison: ${hora}`,
    feedDe: (nome: string): string => `${nome}'s feed`,
    anexoPedir: "Ask the other members",
    anexoAPedir: "Asking…",
    anexoNinguem: "No one connected has this image. It appears when someone who has it connects.",
    anexoFicheiroNinguem: "No one connected has this file. Try again when someone who has it connects.",
    anexoAutorDesligado: "The sender of this image is not connected. It appears when someone who has it connects.",
    anexoFicheiroAutorDesligado: "The sender of this file is not connected. Try again when someone who has it connects.",
    anexoRecusado: "What came is not the original. It is not shown.",
    anexoSemLigacao: "No connection to the server. Try again.",
    anexoTentarOutraVez: "Try again",
    anexoCancelar: "Cancel",
  },

  avisosDoNucleo: {
    channelRemoved: (canal: string): string => `You are not in ${canal} now. You do not get its messages.`,
    seatFromUnknown: (canal: string): string =>
      `Someone this device does not know let it back into ${canal}. Check the members. If you do not know them, leave.`,
    welcomeDead: "This invitation does not work now. We asked for a new one.",
    channelDeleted: (canal: string): string =>
      `An administrator deleted ${canal}. The app of each member deletes the messages of the channel.`,
    /** The server started the rooms and feeds again (`channels-reset`, `server-restarted`). */
    channelsReset: "Rooms and feeds started again. Your account and your profile stay. Ask to be invited again.",
    serverRestarted:
      "The server restarted, and the old rooms and feeds do not exist now. Your account and your profile stay. Ask to be invited again.",
  },

  /** A new account in its first days (1.3.26). See `anti-abuso.ts` in the protocol. */
  contaNova: {
    aviso: "Your account is new. Some features are limited for a few days.",
    ritmo: (segundos: number) =>
      `Your account is new. In the common room, you can send 3 messages, and then 1 message every ${segundos} seconds. The app sends your message soon.`,
    naFila: "Joining the common room… Many people joined in the last hour. The app joins when there is space.",
    anexosEscondidos: "Images, files and link cards are hidden. The account of the author is new.",
    /* Each limit of a new account, named, with when it ends (1.4.13). See `lib/limitesDaContaNova.ts`. */
    verLimites: "See the limits",
    limitesTitulo: "Limits of a new account",
    limitesLead: "To protect the community against spam, abuse and automated accounts, some features open step by step in the first days. These limits are temporary and end on their own.",
    limites: {
      horas: (n: number): string => (n === 1 ? "1 hour" : `${n} hours`),
      dias: (n: number): string => (n === 1 ? "1 day" : `${n} days`),
      anexos: (quando: string): string => `Images, files and GIFs in the official community: you can send them in ${quando}.`,
      ligacoes: (quando: string): string => `Links in the official community show as plain text for ${quando}.`,
      ritmoDoPrimeiroDia: (s24: number, ate24: string, s72: number, depois: string): string =>
        `Messages in the official community: 1 every ${s24} seconds for ${ate24}, then 1 every ${s72} seconds for another ${depois}.`,
      ritmo: (s72: number, quando: string): string => `Messages in the official community: 1 every ${s72} seconds for ${quando}.`,
      directas: (quando: string): string =>
        `Messages to a person who is not your friend: send a friend request first. This ends in ${quando}.`,
      pessoas: (quando: string): string => `Friend requests, invites and new conversations: a few each day. This ends in ${quando}.`,
      comunidades: (quando: string): string => `New communities and rooms: fewer than usual. This ends in ${quando}.`,
      votos: (quando: string): string => `Votes in polls of the official community: you can vote in ${quando}.`,
    },
  },

  notifCenter: {
    sucessao: (de: string, para: string): string => `${de} is now ${para}. The account ${de} says so.`,
    sucessaoAdicionar: (para: string): string => `Add ${para}?`,
    sucessaoConvidar: (para: string, canal: string): string => `Invite ${para} to ${canal}?`,
    adicionar: "Add",
    convidar: "Invite",
    agoraNao: "Not now",
    title: "Notifications",
    bell: "Notifications",
    bellWithCount: (n: number): string =>
      n === 0 ? "Notifications" : n === 1 ? "Notifications, 1 unread" : `Notifications, ${n} unread`,
    empty: "You are up to date.",
    filtros: "Filter the notifications",
    filtroTudo: "All",
    filtroMencoes: "Mentions",
    filtroChamadas: "Calls",
    filtroConvites: "Invitations",
    filtroAmigos: "Friends",
    filtroVazio: "Nothing here.",
    hoje: "Today",
    ontem: "Yesterday",
    porLer: "unread",
    chamadaPerdida: (nome: string): string => `Missed call from ${nome}`,
    falhou: "Could not read the notifications stored on this device.",
    falhouNota: "Nothing was lost. What is stored is still there, unread.",
    markAllRead: "Mark everything as read",
    roomAdded: (room: string): string => `You were added to #${room}`,
    dmNew: (name: string): string => `${name} opened a conversation with you`,
    friendRequest: (name: string): string => `${name} wants to be your friend`,
    friendAccept: (name: string): string => `${name} accepted your request`,
    dmMessage: (name: string): string => `New message from ${name}`,
    joinedByInvite: (name: string, room: string): string => `${name} joined #${room} through your link`,
    cargoAtribuido: {
      um: "You now have the role ",
      varios: "You now have the roles ",
      e: " and ",
      em: (comunidade: string): string => ` in ${comunidade}.`,
    },
    mention: (name: string, room: string): string => `${name} mentioned you in #${room}`,
    /** The same, when the room name is not known yet: never the identifier in its place. */
    mentionSemSala: (name: string): string => `${name} mentioned you`,
    roomAddedSemNome: "You were added to a channel",
    friendRequestClosed: (name: string): string => `Request from ${name}: answered`,
    aparelhoNovo: "A new device joined the account.",
    removerAparelho: "Remove",
    aparelhoRemovido: "The device left the account.",
  },

  userMenu: {
    profile: "View profile",
    dm: "Message",
    call: "Call",
    inviteToRoom: "Invite to a channel…",
    makeAdmin: "Make administrator",
    dropAdmin: "Remove as administrator",
    nickname: "Change nickname…",
    nicknameRemove: "Remove nickname",
    nicknameTitle: (nome: string): string => `Nickname of ${nome} in this channel`,
    nicknameTitleSelf: "Your nickname in this channel",
    nicknameLabel: "Nickname",
    nicknameHint: "It shows in front of the name, only in this channel. Maximum 32 characters.",
    nicknameSaved: "Nickname changed.",
    nicknameRemoved: "Nickname removed.",
    expel: "Expel from the channel",
    expelTitle: (name: string): string => `Expel ${name} from the channel`,
    expelBody:
      "The person can no longer read the channel. To come back, they need a new invitation.",
    expelConfirmLabel: (name: string): string => `Type "${name}" to confirm`,
    expelConfirm: "Expel",
    expelDone: (name: string): string => `${name} was expelled from the channel`,
    ban: "Ban from the channel",
    banTitle: (name: string): string => `Ban ${name} from the channel`,
    banBody:
      "This person leaves this channel on all devices and cannot join it again. Other channels do not change. A moderator can lift the ban.",
    banConfirmLabel: (name: string): string => `Type "${name}" to confirm`,
    banConfirm: "Ban",
    banDone: (name: string): string => `${name} was banned from the channel`,
    adminChanged: "Roles updated.",
    invited: (room: string): string => `invitation sent for #${room}`,
    noRooms: "You have no channels. Create one first.",
    friend: "Ask to be friends",
    friendSent: "request sent",
    acceptFriend: "Accept the request",
    friendPending: "Request sent",
    friendsNow: "Friends",
    friendsMenu: (name: string): string => `Friends: friendship menu with ${name}`,
    noteLabel: "Note for the request",
    notePlaceholder: "Optional. Say who you are, for example.",
    more: (name: string): string => `More actions for ${name}`,
  },

  convite: {
    /** The answer to a channel invite, said in the language of who reads (20/11/2026). */
    respostaAceite: (onde: string): string => `I accepted the invitation to ${onde}.`,
    respostaRecusada: (onde: string): string => `I will not join ${onde} for now.`,
    titulo: (sala: string): string => `Invitation to ${sala}`,
    porResponder: "You will see messages from now on. You will not see earlier messages.",
    aceitar: "Join",
    recusar: "Not now",
    aResponder: "one moment…",
    /** Our invite (12/2026): the person is seated at once, so nothing waits for an answer. */
    aguarda: (nome: string): string => `Invitation sent to ${nome}.`,
    /** The invitee, already seated by the invite: no buttons, nothing to answer. */
    jaDentro: "You are in this community now.",
    aceiteFalta: (nome: string): string => `You accepted. You are in as soon as ${nome} connects.`,
    aceiteDado: "You accepted. You are already inside.",
    aceiteDeles: (nome: string): string => `${nome} accepted.`,
    recusado: "Invitation declined.",
    recusadoDeles: (nome: string): string => `${nome} is not joining.`,
    caducado: "This invitation has expired. Ask the person who invited you for a new one.",
    caducadoMeu: (nome: string): string => `The invitation to ${nome} expired. You can invite again.`,
  },

  callDock: {
    ongoing: "Call in progress",
    back: "Back to the channel",
    emChamada: "In a call",
    aPartilharEcra: "Sharing screen",
    /**
     * «Canal · Sala», in the order of whoever is looking: first where, then the
     * room. It was «canal / sala»; now it is the dot, and the same line serves the side card, which scrolls it when it
     * does not fit (see `Andante`).
     */
    ondeComSala: (canal: string, sala: string): string => `${canal} · ${sala}`,
    /** The ping, in place of «Ligado» on the side card: says it is connected and how well. */
    ping: (ms: number): string => `${ms} ms`,
    ligado: "Connected",
  },

  musicaNaChamada: {
    volumeDaEmissao: "Broadcast volume",
    volumeDaEmissaoNota: "Changes the sound that goes to the call. It does not change what you hear.",
    emissaoA: (percentagem: number): string => `Broadcast at ${percentagem}%`,
    silenciar: "Mute the music",
    ouvir: "Unmute the music",
    silenciarDe: (nome: string): string => `Mute the music of ${nome}`,
    ouvirDe: (nome: string): string => `Unmute the music of ${nome}`,
    silenciada: "Music muted",
  },

  leitorDeMusica: {
    visor: "Player display",
    tempo: (decorrido: string, total: string | null): string =>
      total === null ? `${decorrido} elapsed` : `${decorrido} of ${total}`,
    semFaixa: "Nothing is playing",
    espectro: "Sound spectrum",
    posicao: "Position in the track",
    anterior: "Previous track",
    seguinte: "Next track",
    abrir: "Open files",
    repetir: "Repeat the list",
    baralhar: "Shuffle the list",
    adicionarFicheiros: "Add files",
    adicionarPasta: "Add a folder",
    largarAqui: "Drop the audio files here.",
    arrastar: "Drag to change the order.",
    outrasFontes: "Other sources",
    volumes: "Volumes",
  },

  linkCard: {
    kindLink: "Link",
    kindVideo: "Video",
    kindImage: "Image",
    kindPost: "Post",
    urlPlaceholder: "https://…",
    titlePlaceholder: "Title (optional)",
    videoPrefix: "Video · ",
    fetchPreview: "Fetch title and thumbnail",
    fetching: "fetching…",
    fetchFailed: "This site did not let your device read the page. Write the title and choose the thumbnail.",
    fetchEmpty: "The page states no title and no image. Write them yourself.",
    pickThumb: "Choose thumbnail",
    dropThumb: "Remove the thumbnail",
    thumbTooBig: "That image cannot be a thumbnail. Choose a smaller one.",
    openVideo: "Open the video on YouTube, in a new window",
  },

  profile: {
    semSobre: "Nothing written about this person yet.",
    sobre: "About",
    /** The two tabs of a profile (mockup, 12/2026): Posts and About. */
    postsTab: "Posts",
    tabsLabel: "Profile",
    friendSingular: "friend",
    friendPlural: "friends",
    editAbout: "Edit About",
    aboutEditorLabel: "Your About page",
    aboutEmptyOwn: "Write here who you are, what you post and how people can find you. Only people in your channels see it.",
    aboutNote: "Formatting and the 12 colours work here, as in a post. It is encrypted like the rest of your profile.",
    aboutSaving: "Saving…",
    aboutContact: "Contact and support",
    noName: "No name",
    nomeDoEndereco: "From the address",
    editProfile: "Edit profile",
    postSingular: "post",
    postPlural: "posts",
    emptyTitle: "You have not posted anything yet.",
    emptyBody:
      "Only your friends can see your posts.",
    newPost: "New post",
    postsListLabel: "Your posts",
    openPost: "Open the post",
  },

  enquadrar: {
    titulo: {
      circulo: "Frame the photo",
      quadrado: "Frame the icon",
      capa: "Frame the cover",
    },
    instrucoes: "Drag the image to move it. Use the mouse wheel, two fingers or the bar to zoom.",
    teclado: "Use the arrow keys to move the image. Use plus and minus to zoom.",
    moldura: "Image to frame",
    ampliar: "Zoom",
    gifFixo: "An animated GIF cannot move or zoom. It stays in the centre, so that it stays animated.",
    guardar: "Save",
    aGuardar: "Saving…",
    enquadrarCapa: "Frame the cover",
  },

  profileEditor: {
    title: "Your profile",
    lead: "Only people in your channels can see your profile. The server does not keep it.",
    nameRequired: "A name first.",
    chooseImage: "Choose image",
    remove: "Remove",
    name: "Name",
    namePlaceholder: "How you want to appear",
    bio: "Bio",
    bioNote: "Who you are, in a few lines. The status is what you do now.",
    // The bio stops at 300 characters (1.3.26). An older bio can be longer.
    bioMaximo: (max: number): string => `${max} characters at most.`,
    bioAntigaCortada: (max: number): string =>
      `Your bio has more than ${max} characters. Only the first ${max} show. Save to keep this text.`,
    place: "Place",
    placePlaceholder: "Lisbon",
    placeNote: "Where you are, in your words. It shows after your name.",
    email: "Email",
    optional: "optional",
    emailPlaceholder: "For contact outside Orwell",
    emailNote:
      "It is not for sign-in or account recovery. Only people who already talk to you can see it.",
    donations: "Support",
    donationLabelPlaceholder: "Label",
    donationValuePlaceholder: "Link, IBAN or address",
    add: "Add",
    donationsNote:
      "They show as text to copy. The app does not contact payment services.",
    saving: "saving…",
    save: "Save",
    discard: "Discard the changes?",
    showFriends: "Show my friend list to my friends",
    showFriendsNote: "Only your friends see the list. Choose who appears in it. Nobody sees which friends they share.",
    showFriendsEmpty: "You have no friends to show yet.",
    showFriendsWho: "Who appears in the list",
  },

  settings: {
    fotosEVideos: "Photos and videos",
    enviarOriginais: "Send originals",
    enviarOriginaisNota: "Off: photos and videos get smaller on this device before they are encrypted. On: they go as you chose them, up to the size limit. The location and the camera data never go.",
    previsaoDeVideo: "Muted video preview in the feed",
    previsaoDeVideoNota: "A video plays without sound while you look at it, only if it is already on this device. With reduced motion on, it waits for a tap.",
    media: "Microphone and camera",
    armazem: {
      titulo: "Space for images and files on this device",
      emUso: (usados: string, minis: string): string => `In use: ${usados}, plus ${minis} of thumbnails that always stay.`,
      libertar: "Free up space",
      semTecto: "No limit",
      nota: "This choice is for this device only. The thumbnails do not count for the limit.",
      quota: (efectivo: string): string => `This browser limits what this app can keep. On this device, the limit is ${efectivo}.`,
      libertarTitulo: "Free up space?",
      libertarCorpo:
        "The app deletes from this device the originals of the images and files that are not on the screen. The thumbnails stay. An original that no device of the account and no member has does not come back.",
      libertado: "The originals left this device. The thumbnails stayed.",
    },
    voz: {
      lead: "The app processes your voice on this device, before it encrypts it. Your voice does not leave the device for processing.",
      perfil: "Noise reduction",
      perfis: {
        desligado: { nome: "Off", frase: "No processing. Your voice goes out as the microphone captures it." },
        leve: { nome: "Light", frase: "Removes constant noise. The voice stays almost the same." },
        normal: { nome: "Normal", frase: "Removes noise and keyboard sounds. Makes the voice volume even. Recommended." },
        maximo: { nome: "Maximum", frase: "Removes the most noise in the pauses. For places with much noise." },
      },
      teste: "Microphone test",
      entrada: "Input",
      saida: "Output",
      ruido: "Estimated noise",
      dbfs: (db: number): string => `${db} dB`,
      ouvirMe: "Hear me",
      ouvirMeNota: "Use headphones. With speakers you get echo.",
      indisponivel: "This version of the app does not process the voice.",
    },
    sensibilidade: {
      titulo: "Microphone sensitivity",
      automatica: "Automatic",
      automaticaNota: "The app decides when the microphone transmits. It follows the noise in the room.",
      nota: "The microphone transmits only above this line. Speak normally and put the line below the green.",
      linha: "Microphone line",
      nivel: "Microphone level",
      db: (db: number): string => `${db} dB`,
      aAbrir: "Opening the microphone.",
      carregarParaFalar: 'With the "Talk while held" shortcut, the line also applies while you hold the key.',
    },
    atalhos: "Keyboard shortcuts",
    atalhosNota: "They work only when the page is in front. Any key works, or mouse buttons 4 and 5.",
    atalhosNotaSecretaria:
      "During a call, the microphone and sound shortcuts also work when the app is minimised or behind another app. The other shortcuts and the mouse buttons work only when the app is in front.",
    /** After `atalhosNotaSecretaria`, on Linux only. */
    atalhosNotaLinux: "On Linux, the desktop can ask you to allow these shortcuts. If it does not allow them, they work only when the app is in front.",
    atalhoAccao: {
      microfone: "Mute or unmute the microphone",
      som: "Turn the sound off or on",
      camara: "Turn the camera on or off",
      ecra: "Share or stop sharing the screen",
      sair: "Leave the call",
      falar: "Talk while held, with the microphone muted",
      overlay: "Show or hide the game overlay",
    },
    atalhoMudar: "Change",
    atalhoLimpar: "Clear",
    atalhoNenhum: "No shortcut",
    atalhoAGravar: "Press a key or a side mouse button. Esc cancels.",
    atalhoInvalido: "That key cannot be a shortcut.",
    /** A combination Orwell keeps for itself (Mod+K, Mod+/, Esc, Shift+Esc, 1.4.16). */
    atalhoReservado: "Orwell uses this key combination. Choose another one.",
    /** Settings, Help: the button that opens the keyboard shortcuts list (1.4.16). */
    atalhosDeTeclado: "Keyboard shortcuts",
    atalhoRato: (botao: number): string => `Mouse ${botao}`,
    atalhoAvisoComum: "This key types text. The shortcut works only when the app is in front and outside text boxes.",
    atalhoAvisoEscreve: "This key types a symbol. During a call, it stops typing in other apps.",
    atalhoOcupado: "Another app already uses the key of a shortcut. When the app is hidden, that shortcut does not work. Choose another key.",
    atalhoSemAcessibilidade:
      "To use a media key when the app is hidden, macOS asks for the Accessibility permission. Turn on Orwell in Privacy and Security, Accessibility.",
    atalhoAbrirAcessibilidade: "Open the Settings",
    atalhosRepor: "Restore the defaults",
    micMuted: "Mute the microphone",
    soundOff: "Turn the sound off",
    echoCancellation: "Cancel echo",
    echoCancellationNota: "For people who use speakers.",
    inputDevice: "Microphone",
    inputGain: "Input volume",
    outputVolume: "Output volume",
    /** The microphone test, in words. See the notes in the Portuguese, which is the base catalogue. */
    testeNaChamada: "You are in a call. The test uses the same microphone.",
    entradaParada: 'Turn on "Hear me" and speak. The bars show the sound after noise reduction.',
    entradaAEscutar: "Listening. Say something.",
    entradaApanha: "Picking you up. This is the microphone the call will use.",
    entradaSemSinal: "Nothing picked up. If you are speaking, the microphone you chose is not the one hearing you.",
    entradaEsgotado: "Stopped after a minute and closed the microphone. Start it again if you need it.",

    camara: "Camera",
    videoQuality: "Video quality",
    videoAuto: "Automatic",

    title: "Settings",
    seccoesDoEcra: "Settings sections",
    voltarAsSeccoes: "Back to sections",
    language: "Language",
    languageNote:
      "Changes the language of the app. Messages are not translated.",
    tema: "Theme",
    temas: { escuro: "Dark", claro: "Light", sistema: "System", aurora: "Aurora" },
    temaNota: "System follows your device's theme. Only changes this device.",
    maisTemas: "More themes in the Marketplace",
    textSize: "Text size",
    textSizes: ["Small", "Normal", "Large", "Very large"],
    textSizeHint: "This changes the text on this device only.",
    textSizeSample: "This is how a message looks.",
    zoomHint: (mod: string) => "In the desktop app, " + mod + " and + or - change the zoom. " + mod + " and 0 puts it back.",
    seasonalTouches: "Seasonal touches",
    seasonalTouchesNote: "Fireworks when someone wishes a happy new year. Until 6 January.",
    instalarActualizacoes: "Install updates",
    modosDeActualizacao: { perguntar: "Ask first", automaticamente: "Automatically" },
    actualizacoesNota:
      "With \"Automatically\" (the default), a new version installs when the app opens, and the app then says which version it has. With \"Ask first\", the app asks first. A new version installs at least 24 hours after this device sees it public on GitHub, usually 72 hours. For this, the app contacts GitHub when there is a new version. Only changes this device.",
    account: "Account",
    editProfile: "Edit profile",
    notifications: "Notifications",
    notifSystem: "System notifications",
    notifBlocked: "Blocked by the browser. To use them, allow notifications in the site settings.",
    notifUnsupported: "Notifications do not work here.",
    notifPreview: "Show names and text in notifications",
    pushFechada: "Notifications when the app is closed: private messages and calls",
    pushFechadaNota: "The notice has no name and no text. Open the app to read it.",
    pushIosNota:
      "To get notifications when the app is closed, put Orwell on the Home Screen. In Safari, tap Share, then Add to Home Screen. Then open Orwell from the Home Screen.",
    pushBloqueadoIos: "Off in the iPhone settings. To turn on, open Settings › Notifications › Orwell, then turn on Allow Notifications.",
    pushSemServidor: "This server does not send notifications when the app is closed.",
    pushCorpo: "New private message or call",
    pushPrivadasNota: "Only private conversations send this notice. Channels do not.",
    avisarAmigosOnline: "When a friend comes online",
    avisarAmigosOnlineNota: "A notice and a sound, at most once every 30 minutes per friend and per type.",
    avisosDeAmigos: "Friend notices",
    avisarAmigosNaVoz: "When a friend joins a voice room",
    avisarAmigosNoEcra: "When a friend shares the screen",
    avisarAmigosNaComunidade: "When a friend joins one of your channels",
    sounds: "Sounds",
    soundVolume: "Sound volume",
    soundSample: "Listen",
    zonaDePerigo: "Danger zone",
    exportImagens: "Include the images",
    exportImagensNota: (tamanho: string): string => `The file grows by ${tamanho}.`,
    exportNeedsAccountKey: "Save the account file on another device of the account.",
    devicesLead: "The devices with this account. Each device has only the messages it got after it joined.",
    deviceAddedAt: (data: string): string => `device added on ${data}`,
    thisDevice: "this device",
    devicesUnknown: "Could not get the list of devices.",
    revoke: "Revoke",
    revokeTitle: "Revoke this device?",
    revokeBody:
      "The device leaves the account and every channel. Revoking stops reading from the next epoch. The device keeps what it already had until it connects again. Then it signs out and deletes its data.",
    revokeHonest: "Revoking stops reading from the next epoch. The device keeps what it already had until it connects again. Then it signs out and deletes its data.",
    revoking: "Revoking the device…",
    revoked: "The device was revoked.",
    revokePending: "being revoked",
    revokeServerUnsupported: "This server cannot revoke devices.",
    revokeSelf: "This device does not revoke itself. Revoke it from another device.",
    ajuda: "Help and diagnostics",
    diagnostics: "Diagnostics log",
    diagnosticsNote:
      "Keeps the last 200 events of this session, without messages or text from you. It is deleted when you close the app. Copy it to report a problem.",
    diagnosticsCopy: "Copy the log",
    blocked: "Blocked",
    blockedNote: "The list goes to your other devices. A device with an old version does not know it.",
    blockedEmpty: "You did not block anyone.",
    blockedSince: (data: string): string => `since ${data}`,
    privacidade: "Privacy",
    oQueGuarda: "What the app keeps",
    oQueGuardaTexto:
      "The messages stay encrypted in the vault of this device. The server never has them in clear. The diagnostics log keeps 200 events without text from you, and it is deleted when you close the app.",
    sincronizar: "Sync the account",
    sincronizarNota: "Asks again for the channels that do not open, and checks the friendships and the conversations. Deletes nothing.",
    aSincronizar: "Syncing…",
    repararSemLigacao: "Needs a connection to the server.",
    repararNada: "Every channel opens.",
    repararAmizadesFeito: "The friendships were checked.",
    repararFeito: (antes: number, depois: number): string =>
      depois === 0
        ? antes === 1
          ? "Before, 1 channel did not open. Now it opens."
          : `Before, ${antes} channels did not open. Now they all open.`
        : depois === 1
          ? "1 channel is still closed. It opens when someone in that channel is online."
          : `${depois} channels are still closed. They open when someone in those channels is online.`,
    diagnosticsCopied: "log copied. Paste it into the report",
    diagnosticsEmpty: "No events recorded in this session yet.",
    diagnosticsCount: (n: number): string => (n === 1 ? "1 event" : `${n} events`),
    sobreVersao: (versao: string): string => `Orwell ${versao}`,
    codigoAberto: "Orwell is open source, under the AGPL-3.0.",
    codigoFonte: "Source code",
    lockNow: "Sign out",
    lockNote: "Closes the vault and forgets the session on this device. The account stays, and comes back with the password.",
    memorizarSessao: "Keep me signed in on this device",
    memorizarSessaoNota: "With this on, Orwell opens without asking for the password. To be asked again, turn it off or sign out.",
    /** The desktop app on Linux, with no keyring. See `safeStorageProtege` in the main process. */
    memorizarSessaoSemPortaChaves:
      "This device has no open keyring, so Orwell does not keep the session. You can still sign in with your password. To stay signed in, install or unlock GNOME Keyring or KWallet and open the app again.",
    memorizarSessaoIndisponivel: "This device has nowhere safe to keep the session.",
    sessaoNaoExpira: "While you are kept signed in, the session does not expire. To expire it, turn off \"Keep me signed in\".",
    semPalavraPasse: "This account has no password on this device. To be able to sign out, set one.",
    definirPalavraPasse: "Set a password",
    definirPalavraPasseNota: "From now on, the account opens with this password on this device. With it, you can sign out. The account stays, and comes back with the password.",
    palavraPasseDefinida: "The account now has a password on this device.",
    palavraPasseMudouNoutro:
      "The account password changed on another device. Next time, open the account with the new password. Files saved before still open with the old one.",
    destroyAction: "Erase the account from this device",
    destroyTitle: "Erase the account?",
    destroyBody: "There is no copy on the server. The account is gone permanently.",
    destroyDetail:
      "Deletes the account, the channels, the history and the invitations from this device. Nobody can recover them.",
    destroyConfirmLabel: 'Type "erase" to confirm',
    destroyConfirmWord: "erase",
    destroyConfirm: "Erase for ever",
    destroySteps:
      "Before it is deleted, the account leaves all channels.",
    // Erasing one of several devices (M-3): the account goes on in the others.
    destroyOneTitle: "Erase the account from this device?",
    destroyOneBody: "The account stays on your other devices, with its communities and friends.",
    destroyOneDetail: "This device loses the account, the messages and the files. What only this device has is lost.",
    destroyOneListed: "This device stays on the list of devices until you remove it on another device.",
    destroyBots: "The bots installed on this device leave their communities.",
    destroyOneConfirm: "Erase from this device",
    // The list of devices did not come: only what is true in both cases.
    destroyUnknownBody: "This erases the account from this device only.",
    destroyUnknownDetail:
      "If this is the last device of the account, the account leaves all communities and is gone permanently.",
    destroyEverywhereAction: "Erase the account from all devices",
    destroyEverywhereTitle: "Erase the account from all devices?",
    destroyEverywhereDetail:
      "The account leaves all communities. Your other devices erase their copy when they next connect.",
    destroyEverywhereConfirm: "Erase from all devices",
    destroyStepsJoin:
      "Joining erases this account from this device. First, the account tells its contacts and channels, ends its friendships and leaves every channel. If pairing fails, nothing is erased.",
    destroyRetry: "Try again",
    somPorTipo: "One sound for each event",
    somTipos: {
      directa: "Private message",
      mencao: "When someone mentions you",
      canal: "Sound for messages in channels",
      pedido: "Friend request",
      aceite: "Friend request accepted",
      chamada: "Incoming call",
      entrou: "Someone joins the voice room",
      saiu: "Someone leaves the voice room",
      ligado: "The call connects",
      cotovelada: "Nudge",
      ticket: "New ticket or reply",
      publicacao: "Post from a friend",
      actualizacao: "Update available",
      "mic-silenciado": "Mute the microphone",
      "mic-ligado": "Unmute the microphone",
      "tudo-silenciado": "Mute all (microphone and sound)",
      "tudo-ligado": "Unmute all (microphone and sound)",
      "amigo-online": "A friend comes online",
      "sala-afk": "Moving to the AFK room",
      "a-chamar": "Outgoing call, waiting for an answer",
      "voz-perdida": "The connection to the call drops",
      movido: "A moderator moves you to another room",
      "transmissao-iniciada": "A stream starts",
      "transmissao-terminada": "A stream ends",
      "espectador-entrou": "Someone starts to watch your stream",
      "espectador-saiu": "Someone stops watching your stream",
    },
    somOuvirTipo: (nome: string): string => `Listen: ${nome}`,
    somVibrar: "Vibrate on the phone",
    somChamadaComOcupado: "The call rings when you are \"Busy\" or \"Invisible\"",
    somNota: "These sounds stay on this device. \"Busy\" and \"Invisible\" silence all of them, except the call.",
  },

  /** The card after sign-in that offers notifications (iOS push, 1.4.10). See `pt.ts`. */
  propostaDeAvisos: {
    titulo: "Turn on notifications",
    texto: "Get a notice for private messages and calls, also when the app is closed. The notice has no name and no text.",
    ligar: "Turn on",
    agoraNao: "Not now",
    iosTitulo: "Put Orwell on the Home Screen",
    iosTexto: "On an iPhone, notifications come only to the app on the Home Screen. In Safari, tap Share, then Add to Home Screen.",
    iosConta: "The app on the Home Screen keeps its own data. Open it, choose Sign in with another device, and add it from this one.",
    entendido: "OK",
  },
  notifications: {
    title: "Orwell",
    reportCopy: "New report in the channel",
    reportDecision: (decisao: "suspensa" | "sem-accao" | "escondida"): string =>
      decisao === "suspensa"
        ? "We reviewed your report: account suspended."
        : decisao === "escondida"
          ? "We reviewed your report: the listing is hidden in Explore."
          : "We reviewed your report: no action.",
    reportDecisionVias: "If you disagree, write to orwell.eu@proton.me, go to the courts, or complain to ANACOM.",
    newMessage: (room: string): string => `New message in ${room}`,
    // With "Show names and text" off, or a room whose name is not known yet: no identifier, ever (12/11/2026).
    novaMensagem: "You have a new message",
    newNotice: "You have a new notification",
    amigoOnline: (nome: string): string => `${nome} is online`,
    amigoOnlineDiscreto: "A friend is online",
    abrirConversa: "Open conversation",
    amigoNaVoz: (nome: string, sala: string): string => `${nome} joined the voice room ${sala}`,
    amigoNaVozDiscreto: "A friend joined a voice room",
    amigoNoEcra: (nome: string, sala: string): string => `${nome} started to share the screen in ${sala}`,
    amigoNoEcraDiscreto: "A friend started to share the screen",
    amigoNaComunidade: (nome: string, canal: string): string => `${nome} joined the channel ${canal}`,
    amigoNaComunidadeDiscreto: "A friend joined a channel",
    // The room or channel name is not decrypted yet: the person, never the identifier (16/11/2026).
    amigoNaVozSemSala: (nome: string): string => `${nome} joined a voice room`,
    amigoNoEcraSemSala: (nome: string): string => `${nome} started to share the screen`,
    amigoNaComunidadeSemNome: (nome: string): string => `${nome} joined one of your channels`,
    juntarMe: "Join",
    ver: "Watch",
    abrir: "Open",
    agoraMesmo: "just now",
    maisAmigosOnline: (n: number): string => (n === 1 ? "+1 friend online" : `+${n} friends online`),
    maisAvisos: (n: number): string => (n === 1 ? "+1 friend notice" : `+${n} friend notices`),
  },

  invite: {
    title: "Invite link",
    expiresIn: "Expires in",
    usesFor: "Good for",
    expiry1h: "1 hour",
    expiry1d: "1 day",
    expiry7d: "7 days",
    expiryNever: "Never",
    uses1: "1 person",
    uses5: "5 people",
    uses25: "25 people",
    usesUnlimited: "No limit",
    yourLink: "Your link",
    qrAlt: "The QR of the invite",
    linkCare:
      "Use a short deadline and few uses.",
    /** Desktop build only: an https link opens the browser, not this window. */
    desktopNote:
      "On a computer, this link opens in the browser. In the Orwell app, open it from a conversation.",
    waitingNote: "A person can join with this link only while this device is online.",
    copyLink: "Copy link",
    creating: "creating…",
    createLink: "Create link",
    linkCopied: "link copied",
    activeTitle: "Active invitations",
    /* An invitation that ran out of time is not an invitation never made.
       See the Portuguese note: only expiry removes one from this list. */
    activeEmpty: "No active invitations.",
    revoke: "Revoke",
    revoked: "Invitation revoked.",
    neverExpires: "never expires",
    expiresAt: (when: string): string => `expires on ${when}`,
    /* How many times an invite was used, as the server counts it (1.4.5). */
    usesOf: (uses: number, maxUses: number | null): string =>
      uses === 0
        ? maxUses === null
          ? "Not used yet · no limit"
          : `Not used yet · 0 of ${maxUses} uses`
        : maxUses === null
          ? `Used ${uses} ${uses === 1 ? "time" : "times"} · no limit`
          : `${uses} of ${maxUses} uses`,

    /* The invitation the page was opened with. It never joins by itself. */
    gateWaiting: "You have an invitation waiting. Sign in or create an account to open it.",
    gateInvalid: "The invitation link you opened is not valid. Ask the sender for a new one.",
    arrivedTitle: "Invitation to a channel",
    /* "The link says": the channel name is written into the link by its sender
       and is not verified. See the Portuguese note. */
    arrivedBody: (channel: string, server: string, quem?: string): string =>
      quem
        ? `Invitation from ${quem} to "${channel}", on ${server}. The names can be false. You can confirm them only after you join. Do you want to ask to join?`
        : `Invitation to "${channel}", on ${server}. The name can be false. You can confirm it only after you join. Do you want to ask to join?`,
    arrivedBodyUnnamed: (server: string): string =>
      `Invitation to a channel, on ${server}. You see the name of the channel only after you join. Do you want to ask to join?`,
    arrivedMismatch: (appeared: string, named: string): string =>
      `The channel ${appeared} appeared while you were waiting for ${named}. If you joined through the link, the name it gave was not the real one.`,
    arrivedNote: "People in the channel will see your address. The person who made the link must be online to let you in.",
    arrivedAccept: "Join",
    arrivedDecline: "Not now",
    otherServer: (theirs: string, mine: string): string =>
      `This invitation is from the server ${theirs}. Your account is on ${mine}. You can use only invitations from your server.`,
    alreadyIn: (name: string): string => `You are already in ${name}.`,
    alreadyInOpaco: "You are already in this channel.",
    arrivedMismatchOpaco: "Another channel appeared while you waited for the one in the invite. Check where you joined.",
  },

  menu: {
    open: "Open",
    joinCall: "Join the call",
    joinVideo: "Join with video",
    invite: "Invite…",
    leaveCall: "Leave the call",
    properties: "Properties",
    renameRoom: "Rename",
    /* "Mover" on the phone (option B): the cascade that replaces dragging. */
    mover: "Move",
    moverParaCima: "Move up",
    moverParaBaixo: "Move down",
    moverParaCategoria: "To a category",
    renameRoomTitle: "Rename the room",
    closeRoom: "Close room",
    leave: "Leave the channel",
    remove: "Delete channel",
    joinRoom: "Join",
    newRoom: "New room",
    newCategory: "New category",
    markRead: "Mark as read",
    markReadDirect: "Mark as read",
    renameCategory: "Rename the category",
    criarSalaNaCategoria: "Create room",
    categoryVisibility: "Who sees this category",
    deleteCategory: "Delete category",
  },

  roomSheet: {
    title: "Room properties",
    lead: "The name and the category change for every member.",
    save: "Save",
    saving: "Saving…",
    saved: "Saved the room properties.",
  },

  newRoom: {
    title: "New room",
    lead: "A room inside this channel. All members of the channel see all rooms.",
    nameLabel: "Name",
    namePlaceholder: "Announcements",
    categoryLabel: "Category",
    categoryPlaceholder: "Leave empty not to group it",
    kindLabel: "Kind",
    kindText: "Text",
    kindVoice: "Voice",
    kindTickets: "Tickets",
    kindFeed: "Feed",
    feedNote: "This room has posts only, with no chat. People who can write in the room post; moderators pin, hide and lock comments.",
    kindPolls: "Polls",
    pollsNote: "This room has polls only, with no chat. Each poll has its own comments. People who can write in the room create polls.",
    kindVagas: "Join us",
    vagasNote: "This room shows the volunteer roles page, with no chat. It is read-only for everyone.",
    ticketsNote:
      "Each request for help is a ticket, with its own status.",
    note: "Hiding a room only tidies the list. All members of the channel can read it.",
    nameRequired: "The room needs a name.",
    create: "Create",
    creating: "Creating…",
    created: "Room created.",
    afkLabel: "AFK room",
    afkNote: "People who stay muted in a voice room come here by themselves. A channel has one AFK room only.",
    privateLabel: "Private room",
    privateOn: "Only the founder, the admins and the people you give access see this room. You choose who in Access.",
    privateOff: "All members of the channel see this room.",
  },

  salaPrivada: {
    copiadaPor: (nome: string): string => `Copied by ${nome}. The author did not sign it.`,
    cadeado: "Private room",
    acesso: "Access",
    acessoTitulo: (sala: string): string => `Who sees ${sala}`,
    acessoLead: "The founder and the admins always see this room. Give access to roles or to people.",
    sempre: "Always has access",
    fundador: "Founder",
    admins: "Admins",
    cargos: "Roles",
    pessoas: "People",
    semCargos: "This channel has no roles yet.",
    guardar: "Save",
    aGuardar: "Saving…",
    guardado: "Access saved.",
    porActualizar: (n: number): string =>
      n === 1 ? "1 person must update Orwell to see this room." : `${n} people must update Orwell to see this room.`,
    tornarPrivada: "Make private",
    abrirATodos: "Open to everyone",
    eliminarTexto: "The room and its messages disappear for everybody. You cannot undo this.",
    eliminada: (sala: string): string => `"${sala}" deleted, with its messages.`,
    confirmarPrivadaTitulo: (categoria: string): string => `Make ${categoria} private`,
    confirmarPrivadaTexto:
      "Only the founder, the admins and the roles of this category will see its rooms. The old messages move with the rooms. Members who could read them before keep the copies on their devices.",
    confirmarAbrirTitulo: (sala: string): string => `Open ${sala} to everyone`,
    confirmarAbrirTexto:
      "All members of the channel will see this room. All its old messages become visible to all members. You cannot make them private again.",
    confirmar: "Confirm",
    cancelar: "Cancel",
  },

  soLeitura: {
    menu: "Who writes",
    title: "Who writes in this room",
    lead: "Every member of the channel reads this room. Choose who writes.",
    note: "This rule belongs to the apps, not to the encryption. An altered app can still send messages. The apps of the other members do not show them.",
    label: "Read-only",
    rolesLabel: "Roles that write",
    adminNote: "Channel administrators always write.",
    noRoles: "This channel has no roles yet. Only administrators write.",
    open: "Every member writes in this room.",
    closed: "Only administrators and the chosen roles write. The other members read and react.",
    semEscrita: "Only some roles can write in this room.",
    save: "Save",
    saving: "Saving…",
    saved: (sala: string): string => `Saved who writes in ${sala}.`,
  },

  tickets: {
    /** The act a message carries, said in the language of who reads (20/11/2026). */
    actoAbriu: (assunto: string): string => `Opened a ticket: ${assunto}`,
    actoFechou: (assunto: string): string => (assunto ? `Closed the ticket "${assunto}".` : "Closed this ticket."),
    actoEmCurso: (assunto: string): string =>
      assunto ? `Moved the ticket "${assunto}" to in progress.` : "Moved this ticket to in progress.",
    actoReabriu: (assunto: string): string => (assunto ? `Reopened the ticket "${assunto}".` : "Reopened this ticket."),
    title: "Tickets",
    empty: "There are no tickets in this room yet.",
    emptyHint: "Open one to ask for help. All members of this channel see it.",
    open: "Open ticket",
    subjectLabel: "Subject",
    subjectPlaceholder: "Broken printer",
    subjectRequired: "The ticket needs a subject.",
    create: "Open",
    creating: "Opening…",
    stateOpen: "Open",
    stateWorking: "In progress",
    stateClosed: "Closed",
    filterAll: "All",
    openedBy: (quem: string): string => `Opened by ${quem}`,
    attendedBy: (quem: string): string => `${quem} is handling it`,
    unattended: "Unattended",
    take: "Handle it",
    release: "Drop it",
    close: "Close ticket",
    reopen: "Reopen",
    delete: "Delete ticket",
    deleteTitle: (assunto: string): string => `Delete the ticket "${assunto}"?`,
    deleteConfirm: "The ticket goes out of the board of all members. You cannot reopen it. People who already read it, read it.",
    replyPlaceholder: "Reply in this ticket",
    send: "Reply",
    back: "Back to the board",
    count: (n: number): string => (n === 1 ? "1 message" : `${n} messages`),
    noSubject: "Ticket with no subject",
    noSubjectHint:
      "The first message of this ticket is from before you joined the channel. You cannot see it.",
    partial:
      "Tickets opened before you joined the channel can be missing here.",
    note: "All members of the channel can read tickets.",
  },

  newCategory: {
    title: "New category",
    lead: "It groups rooms in the list. After you create it, drag rooms into it.",
    nameLabel: "Name",
    namePlaceholder: "Management",
    nameRequired: "The category needs a name.",
    note: "Deleting a category does not delete its rooms.",
    create: "Create",
    creating: "Creating…",
    created: "Category created. Drag rooms into it.",
  },

  categoryProperties: {
    title: "Who sees this category",
    lead: "Choose who sees the rooms in this category.",
    note: "Hiding only tidies the list. All members of the channel can read these rooms. To keep conversations apart, create a different channel.",
    audienceLabel: "Who sees it",
    everyoneOption: "Everybody",
    adminsOption: "Administrators only",
    rolesOption: "Specific roles",
    rolesLabel: "Roles",
    everyone: "Every member of the channel",
    adminNote:
      "Administrators always see all categories.",
    defaultRoomNote: "The default room is always visible.",
    noRoles:
      "This channel has no roles yet. Create one in the channel properties.",
    noRolesYet: "This channel has no roles yet.",
    creating: "Creating…",
    save: "Save",
    saving: "Saving…",
    saved: (categoria: string): string => `Saved who sees ${categoria}.`,
    hides: (salas: number): string =>
      salas === 0
        ? "No room leaves the list yet: the restriction will apply to the rooms you put in this category."
        : salas === 1
          ? "1 room leaves the list of the people without these roles."
          : `${salas} rooms leave the list of the people without these roles.`,
    hidesFromNonAdmins: (salas: number): string =>
      salas === 0
        ? "No room leaves the list yet: the restriction will apply to the rooms you put in this category."
        : salas === 1
          ? "1 room leaves the list of the people who do not administer the channel."
          : `${salas} rooms leave the list of the people who do not administer the channel.`,
  },

  /** The Members tab of channel properties (1.4.11). */
  membrosDaComunidade: {
    titulo: "Members",
    procurar: "Search members",
    procurarRotulo: "Search by name or address",
    ordenar: "Sort by",
    porCargo: "Role",
    porNome: "Name",
    porEntrada: "Joined",
    contagem: (n: number): string => (n === 1 ? "1 member" : `${n} members`),
    nenhum: "No member has this name.",
    online: "Online",
    offline: "Offline",
    fundador: "Founder",
    entrou: (data: string): string => `Joined ${data}`,
    antesDe: (data: string): string => `Here before ${data}`,
    entradaDesconhecida: "Join date not known",
    tu: "You",
    silenciadoAte: (hora: string): string => `Timed out until ${hora}`,
    cargos: "Roles",
    semCargos: "No roles",
    darCargo: "Add a role",
    darCargoRotulo: (nome: string): string => `Add a role to ${nome}`,
    tirarCargo: (cargo: string, nome: string): string => `Remove the role ${cargo} from ${nome}`,
    accoes: (nome: string): string => `Actions for ${nome}`,
    verPerfil: "Open profile",
    mensagem: "Send a message",
    silenciar: "Time out",
    levantarSilencio: "Lift the timeout",
    expulsar: "Kick",
    banir: "Ban",
    fechar: "Close",
    cargoDado: "Role added.",
    cargoTirado: "Role removed.",
    soCargosAbaixo: "You can only give and remove roles that are below your highest role.",
  },
  /** The Moderation tab of channel properties (1.4.11): timeouts and slow mode. */
  moderacaoDaComunidade: {
    silenciadosTitulo: "Timeouts",
    silenciadosNota:
      "A person in a timeout cannot write, edit or react in this channel. Each device of the other members hides what they write.",
    versoesAntigas: "People on older versions of the app may not follow this until they update.",
    nenhumSilenciado: "Nobody is in a timeout.",
    silenciarAlguem: "Time out a member",
    escolherPessoa: "Member",
    escolherPessoaRotulo: "Search for the member to time out",
    restante: (tempo: string): string => `${tempo} left`,
    ate: (hora: string): string => `until ${hora}`,
    por: (nome: string): string => `by ${nome}`,
    levantar: "Lift",
    aLevantar: "Lifting…",
    levantado: "Timeout lifted.",
    dialogoTitulo: (nome: string): string => `Time out ${nome}`,
    dialogoCorpo: "For how long? They can read, but they cannot write, edit or react here until the time ends.",
    duracoes: ["10 minutes", "1 hour", "1 day", "1 week"],
    outra: "Other",
    outraRotulo: "Length",
    unidadeMinutos: "minutes",
    unidadeHoras: "hours",
    unidadeDias: "days",
    maximo: "The longest timeout is 28 days.",
    confirmar: "Time out",
    aSilenciar: "Saving…",
    silenciado: (nome: string, hora: string): string => `${nome} is in a timeout until ${hora}.`,
    lentoTitulo: "Slow mode",
    lentoNota: "Each member waits this long between two messages in the room. Moderators and people who manage the room do not wait.",
    sala: "Room",
    salaRotulo: (sala: string): string => `Slow mode in #${sala}`,
    desligado: "Off",
    segundos: (n: number): string => (n === 1 ? "1 second" : `${n} seconds`),
    minutos: (n: number): string => (n === 1 ? "1 minute" : `${n} minutes`),
    horas: (n: number): string => (n === 1 ? "1 hour" : `${n} hours`),
    dias: (n: number): string => (n === 1 ? "1 day" : `${n} days`),
    lentoGuardado: "Slow mode saved.",
    semSalas: "This channel has no text rooms where you can change slow mode.",
    banimentosLink: "Banned people are in Bans.",
    abrirBanimentos: "Open Bans",
  },
  /** What the writing bar says about timeouts and slow mode (1.4.11). */
  escritaModerada: {
    silenciado: (hora: string): string => `You are in a timeout in this channel until ${hora}. You can read, but you cannot write.`,
    lento: (tempo: string): string => `Slow mode is on: one message every ${tempo}.`,
    espera: (segundos: number): string => (segundos === 1 ? "You can write again in 1 second." : `You can write again in ${segundos} seconds.`),
  },
  roomProperties: {
    title: "Channel properties",
    lead: "The name and the icon everybody sees. They change for every member.",
    nameLabel: "Name",
    topicLabel: "Description",
    topicPlaceholder: "What this channel is for",
    pickIcon: "Choose icon",
    clearIcon: "Remove",
    iconTooBig: "That image could not be used. Choose another one.",
    nameRequired: "The channel needs a name.",
    discard: "Discard the changes?",
    save: "Save",
    saving: "Saving…",
    saved: "Properties saved.",
    readOnly: "Only the channel administrators can change this.",
    noOwner:
      "This channel has no administrator. While that is the case, any member can change these properties.",
    claim: "Take over the administration",
    claimed: "You now administer this channel.",
    roleFounder: "Founder",
    roleAdmin: "Administrator",
    seccoesLabel: "Property sections",
    seccoes: {
      geral: "General",
      salas: "Rooms",
      cargos: "Roles",
      membros: "Members",
      convites: "Invites",
      moderacao: "Moderation",
      banimentos: "Bans",
    },
    salasNota: "To create a room, use \"New room\" in the channel menu. To rename a room or to close it, open the menu of that room.",
    convitesBreve: "The list of the channel invites, with the time limit and the uses of each one, will be here. To invite now, use \"Invite\" in the channel menu.",
    banimentos: {
      titulo: "Bans",
      vazia: "Nobody is banned from this channel.",
      desde: (data: string, por: string): string => `Banned on ${data} by ${por}`,
      levantar: "Lift the ban",
      aLevantar: "Lifting…",
    },
    denuncias: {
      titulo: "Reports",
      vazio: "Nobody reported anything in this channel.",
      nota: "Each report comes without the name of the person who made it. The server also received it.",
      aLer: "Reading the reports…",
      motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Other" },
      pessoaRotulo: "Reported person",
      canalRotulo: "Channel",
      salaRotulo: "Room",
      provaRotulo: "Proof",
      notaRotulo: "Note",
      mensagensRotulo: "Messages",
      porAbrir: (n: number): string =>
        n === 1
          ? "1 report is waiting. It arrives when the device with the account key is online."
          : `${n} reports are waiting. They arrive when the device with the account key is online.`,
      nova: "New",
      verificada: "Verified",
      naoVerificada: "Not verified",
      denunciada: "Reported message",
      semTexto: "No text.",
      anexo: (nome: string, tipo: string): string => `Attachment: ${nome} (${tipo})`,
    },
  },

  /**
   * An invite link opened in the browser before there is an open account (1.4.11).
   * People join a community only by opening its link: this is what the gate says.
   */
  ligacaoDeConvite: {
    gateWaiting: "You opened an invite link to a community. Sign in or create an account, and you join it.",
    abrirNaApp: "Open in the Orwell app",
    continuarNoBrowser: "Continue in the browser",
    abrirSempreNaApp: "Always open invite links in the app",
    aAbrirApp: "Opening the Orwell app...",
    obterApp: "Get the Orwell app",
    /** The download page, on the same server as this web app. */
    caminhoDasTransferencias: "/transferencias/",
    /*
      The question before a link from outside the app joins (1.4.17). The name
      comes from Explore on this server, when the community is listed there. A
      link carries no name.
    */
    entrarTitulo: (nome: string): string => `Join ${nome}?`,
    entrarTituloSemNome: "Join this community?",
    entrarCorpo: (servidor: string): string =>
      `You opened an invite link to a community on ${servidor}. If you join, the people in the community can see your address and your profile.`,
    entrarCorpoSemNome: (servidor: string): string =>
      `You opened an invite link to a community on ${servidor}. You see the name of the community only after you join. If you join, the people in the community can see your address and your profile.`,
  },

  prompts: {
    createRoomTitle: "Create channel",
    nameLabel: "Name",
    namePlaceholder: "general",
    /** A friend link (an invite to Orwell) opened by somebody who is not in the Orwell community (1.4.5). */
    amigoEntrarTitulo: "Join the Orwell community?",
    amigoEntrarCorpo:
      "This link is an invite to Orwell. You are not in the Orwell community. Join it now? Then the profile of the person who sent the link opens.",
    amigoEntrarSim: "Join",
    friendTitle: "Add friend",
    personLabel: "The person's address",
    personPlaceholder: "@abc…:server",
    friendHint: "It opens the profile of that person. There you ask to be friends, with a note if you like.",
    friendConfirm: "View profile",
    seatDone: "The person is in the channel now.",
    seatAlready: "This person was already in the channel.",
    cancel: "Cancel",
    confirm: "Confirm",
  },

  confirmar: {
    cancelar: "Cancel",
    descartarCorpo: "Your changes will be lost.",
    /** Leaving something written and not sent (L-7, L-11, 1.4.20). */
    discardWritten: "Discard what you wrote?",
    discardWrittenBody: "What you wrote here will be lost.",
    descartar: "Discard",
  },

  convidar: {
    title: (canal: string): string => `Invite to ${canal}`,
    modosLabel: "How to invite",
    modoEndereco: "By address",
    modoLink: "By link",
    modoMeter: "Add now",
    enderecoAccao: "Send invitation",
    /** By address (12/2026): the person is seated at once, and the message says who invited them. */
    enderecoHint: "The person joins now and does not have to accept. They get a message that says who invited them.",
    meterHint:
      "The person joins now and does not have to accept. They see messages from now on, not earlier ones.",
    meterAccao: "Add now",
    meterPorProvar: "The entry is not confirmed yet. Nothing changed. Try again soon.",
    meterEspera: "This person was added a short time ago. Wait a little and try again.",
    meterSemAparelho:
      "The person is in the channel. One of their devices joins when it connects.",
    escolherCanal: "Invite to which channel?",
    /** The Orwell community (1.4.4): the invite is a link to Orwell, to the community and to your profile (1.4.5). */
    orwellTitulo: "Invite to Orwell",
    orwellCorpo:
      "Send this link to a friend. The link opens Orwell. Your friend creates an account and joins the Orwell community. Then your friend sees your profile.",
    orwellLigacao: "Your invite link",
  },

  rooms: {
    /** The names rooms are born with, in the language of who reads (20/11/2026). */
    nomesDeOrigem: {
      geral: "general",
      anuncios: "announcements",
      conversa: "chat",
      voz: "voice",
      apresentacoes: "introductions",
      avarias: "bugs",
    },
    dropBefore: (nome: string): string => `Drop here to put it before ${nome}`,
    dropInCategory: (nome: string): string => `Drop here to put it at the end of ${nome}`,
    dragCategory: (nome: string): string => `Drag ${nome}, with its rooms`,
    dropCategoryBefore: (nome: string): string => `Drop here to put it before ${nome}`,
    dropCategoryAfter: (nome: string): string => `Drop here to put it after ${nome}`,
    categoryOrderPartial: (nomes: string): string => `The order did not change in ${nomes}. Drag again.`,
    closedTitle: "Closed",
    reopen: "reopen",
    reopenTitle: (nome: string): string => `Show ${nome} again`,
    reopened: (nome: string): string => `${nome} is back in the list.`,
    remove: "delete",
    removeTitle: (nome: string): string => `Delete ${nome}`,
    removeRoomTitle: (nome: string): string => `Delete "${nome}"?`,
    removeConfirm:
      "The room disappears for everybody. You cannot undo this. Its messages move to the default room.",
    removeAction: "Delete room",
    removeVoiceNote: "The people in the call of that room leave the call.",
    removePollsNote: "Its polls are deleted for everybody.",
    removed: (nome: string): string => `"${nome}" deleted. What was said there is read in the default room.`,
    closed: (nome: string): string => `You closed "${nome}". Nothing was deleted.`,
    closedDefault:
      "You closed the default room. Messages with no room still go there. Nothing was deleted.",
    showAgain: "Show again",
    mergeCategoryTitle: "Join the two categories?",
    mergeCategoryConfirm: (nome: string, quantos: number): string =>
      `There is already a category called "${nome}". ${quantos === 1 ? "The room moves" : `The ${quantos} rooms move`} there, and the two become one.`,
    mergeCategoryAction: "Join",
    categoryRenamed: (de: string, para: string): string => `"${de}" is now called "${para}".`,
    categoryDeleted: (nome: string, quantos: number): string =>
      quantos === 0
        ? `Category "${nome}" deleted.`
        : `Category "${nome}" deleted. ${quantos === 1 ? "The room stays in the list." : `The ${quantos} rooms stay in the list.`}`,
    categoryUndo: "Undo",
    categoryRestored: (nome: string): string => `The category "${nome}" is back, with its rooms.`,
    categoryRestoredEmpty: (nome: string): string => `The category "${nome}" is back.`,
    // English does not agree the verb with the number; the parameter stays for the signature.
    categoryPartial: (nomes: string, _quantos: number): string =>
      `${nomes} did not change category. Check the connection and try again.`,
  },

  voiceMove: {
    group: "Move to another room",
    menu: "Move to",
    noCategory: "No category",
    back: "Back",
    disconnect: "Disconnect from the call",
    disconnected: (nome: string): string => `You disconnected ${nome} from the call.`,
    disconnectedYou: (quem: string): string => `${quem} disconnected you from the call.`,
    personTitle: (nome: string): string => `Drag ${nome} to another voice room, or click to choose`,
    personMenuTitle: (nome: string): string => `${nome}'s options`,
    dropTitle: (sala: string): string => `Drop here to move them to ${sala}`,
    to: (sala: string): string => `Move to ${sala}`,
    sent: (nome: string, sala: string): string => `You moved ${nome} to ${sala}.`,
    notMoved: (nome: string): string => `${nome} did not move. Their app can be busy catching up.`,
    notDisconnected: (nome: string): string => `${nome} did not leave the call. Their app can be busy catching up.`,
    moved: (quem: string, sala: string): string => `${quem} moved you to ${sala}.`,
    outraSala: "another voice room",
  },

  formatacao: {
    barra: "Text format",
    negrito: "Bold",
    italico: "Italic",
    rasurado: "Strikethrough",
    codigo: "Code",
    coberto: "Hidden text",
    dica: (nome: string, tecla: string): string => `${nome} (${tecla})`,
  },

  largar: {
    zona: "Drop the files here to attach them to the message.",
  },

  /*
    The limits of a new account, said only when an action is refused (1.4.16, F21).
    The time left is short and always rounded up, never zero.
  */
  limitesDaConta: {
    minutos: (n: number): string => `${n} min`,
    horas: (n: number): string => `${n} h`,
    dias: (n: number): string => (n === 1 ? "1 day" : `${n} days`),
    porque: "Why this limit?",
    consultar: "See the limits",
    pedirAmizade: "Send friend request",
  },

  emoji: {
    open: "Emoji",
    title: "Emoji",
    searchLabel: "Search emoji by name",
    searchPlaceholder: "Search…",
    recents: "Frequently used",
    results: "Results",
    noResults: "No emoji with that name.",
    close: "Close",
    tom: (nome: string) => `Skin tone: ${nome}`,
    tomTitulo: "Skin tone",
    tons: ["No tone", "Light", "Medium-light", "Medium", "Medium-dark", "Dark"] as readonly string[],
    categorias: {
      rostos: "Faces",
      gestos: "Gestures and people",
      natureza: "Nature",
      comida: "Food and drink",
      actividades: "Activities",
      viagens: "Travel and places",
      objectos: "Objects",
      simbolos: "Symbols",
      bandeiras: "Flags",
    },
  },

  /** Mod+K, "Go to" (1.4.16). Everything it searches is on this device. */
  saltar: {
    titulo: "Go to",
    campo: "Go to a room, a community or a person",
    vazio: "Nothing matches.",
    recentes: "Recent",
    tipos: { sala: "Room", comunidade: "Community", pessoa: "Person" },
    salaEm: (sala: string, comunidade: string): string => sala + " in " + comunidade,
    ajuda: "Enter opens. Esc closes.",
  },

  personProfile: {
    openHint: (name: string): string => `See ${name}'s profile`,
    title: (name: string): string => `${name}'s profile`,
    postsListLabel: (name: string): string => `${name}'s posts`,
    back: "Back to the profile",
    message: "Message",
    unknown:
      "We do not have the name or picture of this person yet. They appear when this person shares them in a channel you are both in.",
    emptyTitle: "Nothing to read from this person.",
    emptyBody:
      "No post from this person has arrived yet. Select \"Ask for the posts\" to request them.",
    askPosts: "Ask for the posts",
    askPostsHint: (name: string): string =>
      `Asks ${name} for their last 30 posts. It works only if ${name} is online. It can take a minute. Older posts do not come back.`,
    askPostsSent: (name: string): string => `Request sent to ${name}. The posts appear when they arrive.`,
    friendsTab: "Friends",
    friendsListLabel: (name: string): string => `Friends of ${name}`,
    backFromPage: "Back",
    tabsLabel: (name: string): string => `Sections of ${name}'s profile`,
    postsTab: "Posts",
    sharedTab: "In common",
    friendsHidden: (name: string): string => `${name} does not show the friends list.`,
    friendsOnlyFriends: (name: string): string => `The friends list of ${name} appears only to the friends of ${name}.`,
    friendsEmpty: (name: string): string => `The friends list of ${name} is empty.`,
    sharedListLabel: (name: string): string => `Channels in common with ${name}`,
    sharedLoading: "Looking for the channels in common.",
    sharedEmpty: "There are no channels in common.",
    deafNote: (name: string): string => `This device cannot read the posts of ${name}.`,
  },


  salaDeVotacoes: {
    nova: "New poll",
    semAbertas: "There are no open polls.",
    semFechadas: "There are no closed polls.",
    separadores: "State of the polls",
    abertas: "Open",
    fechadas: "Closed",
    deQuem: (nome: string, quando: string): string => `${nome}, ${quando}`,
    soLeitura: "You can only vote in this room. People with the right role create polls.",
    eliminadaPeloAutor: "Poll deleted by its author.",
    eliminadaPorModeracao: "Poll deleted by moderation.",
    semPoder: "Poll by someone without permission to create polls.",
  },
  /*
    The comment thread under each poll (12/2026). A comment is a message of the polls
    room that answers the poll. STE100: short sentences, one word for one thing.
  */
  comentariosDaVotacao: {
    botao: (total: number): string => (total === 0 ? "Comment" : total === 1 ? "1 comment" : `${total} comments`),
    titulo: (pergunta: string): string => `Comments: ${pergunta}`,
    vazio: "There are no comments. Write the first comment.",
    campo: "Write a comment",
    enviar: "Send",
    responder: "Reply",
    responderA: (nome: string): string => `Reply to ${nome}`,
    aResponderA: (nome: string): string => `You reply to ${nome}.`,
    cancelarResposta: "Cancel the reply",
    apagar: "Delete",
    apagarDe: (nome: string): string => `Delete the comment of ${nome}`,
    apagarTitulo: "Delete this comment?",
    apagarDeQuem: (nome: string): string => `Delete the comment of ${nome}?`,
    apagarConfirmar: "The comment goes away for all members. People who read it before can still remember it.",
    apagadoPeloAutor: "Comment deleted by its author.",
    apagadoPorModeracao: "Comment deleted by moderation.",
    aEnviar: "Sending.",
    falhou: "The comment was not sent.",
    tentarDeNovo: "Try again",
    descartar: "Discard",
    fechar: "Close",
    soLeitura: "You cannot write in this room. You can read the comments.",
  },

  votacao: {
    /* The New poll sheet, in the official community only (1.4.13). */
    avisoContasNovas: "In the official community, accounts younger than 5 days cannot vote.",
    criar: "Create poll",
    titulo: "New poll",
    perguntaLabel: "Question",
    perguntaPlaceholder: "What do you want to ask?",
    opcaoLabel: (numero: number): string => `Option ${numero}`,
    opcaoPlaceholder: "Answer",
    acrescentar: "Add option",
    retirarOpcao: (numero: number): string => `Remove option ${numero}`,
    opcoesCheias: (maximo: number): string => `No more than ${maximo} options fit.`,
    confirmar: "Create",
    nota: "All people here can see the votes. You set the deadline, and the poll closes by itself when it ends.",
    votosVisiveis: "the votes are visible",
    votosVisiveisAjuda:
      "All members of the channel can see the vote of each person.",
    total: (quantos: number): string => (quantos === 1 ? "1 vote" : `${quantos} votes`),
    semVotos: "Nobody has voted yet.",
    votarEm: (opcao: string): string => `Vote for ${opcao}`,
    retirarVoto: (opcao: string): string => `Take back the vote for ${opcao}`,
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
        else if (indice === nomes.length - 1 && restantes === 0) lista = `${lista} and ${nome}`
        else lista = `${lista}, ${nome}`
      }
      return restantes > 0 ? `${lista} and ${restantes} more` : lista
    },
    votoFalhou: "could not record the vote",
    linhaDeOpcao: (numero: number, texto: string): string => `${numero}. ${texto}`,
    linhaDoPrazo: (quando: string): string => `The poll closes on ${quando}.`,
    prazoLabel: "Deadline",
    prazoSem: "No deadline",
    prazoDuracao: "Duration",
    prazoData: "Date and time",
    duracaoLabel: "How long it stays open",
    unidadeHoras: "hours",
    unidadeDias: "days",
    dataLabel: "Closes on",
    prazoPassado: "Choose a time that has not passed yet.",
    prazoLongo: (dias: number): string => `The deadline cannot be more than ${dias} days away.`,
    fechaEm: (quando: string): string => `Closes on ${quando}`,
    fechouEm: (quando: string): string => `Closed on ${quando}`,
    fechada: "Poll closed",
    fechar: "Close poll",
    fecharFeito: "The poll is closed.",
    eliminar: "Delete poll",
    eliminarTitulo: "Delete this poll?",
    eliminarConfirmar: "The poll goes out of the channel and the polls page, and the votes stop counting. People who already saw it, saw it.",
    eliminarDeQuem: (nome: string): string => `Delete the poll of ${nome}?`,
  },

  comunicarErro: {
    botao: "Report a bug",
    titulo: "Report a bug",
    descricao: "What happened?",
    descricaoAjuda: "Say what you did and what you saw. Do not write passwords.",
    detalhes: "Include technical details",
    oQueVai: "This goes, and only this:",
    versao: (v: string): string => `App version: ${v}`,
    plataforma: (p: string): string => `Type: ${p === "electron" ? "desktop app" : p === "pwa" ? "installed app (PWA)" : "web"}`,
    sistema: (s: string, b: string): string => `System and browser: ${s}, ${b}`,
    lingua: (l: string): string => `Language: ${l}`,
    erros: (n: number): string => (n === 0 ? "Error codes: none" : `Error codes (last ${n}):`),
    ligacao: (l: string): string => `Connection: ${l}`,
    sincronia: (s: string): string => `Sync: ${s}`,
    registo: "The log goes too: times, event codes and error locations.",
    nuncaVai: "Never sent: message text, channel names, other people's addresses, keys, vault content.",
    contacto: "Let us contact you",
    contactoAjuda: "With this checked, your address goes too, so we can answer you.",
    enviar: "Send",
    aEnviar: "Sending…",
    enviado: "We received the report. Thank you. We read all reports.",
    fechar: "Close",
  },
  crashSignal: {
    titulo: "Automatic crash signal",
    interruptor: "Send a signal after the app stops because of an error",
    nota: "If the app stops because of an error, or closes while you use it, the next start sends one short signal. It contains the app version, the step where the app stopped, the kind of device (phone, computer or desktop app), and some counts. It contains no message text, no names and no addresses. This device sends three signals each day at most.",
    ultimo: (quando: string): string => `Last signal, sent ${quando}:`,
    nenhum: "This device did not send a signal.",
  },
  legal: {
    privacidade: "Privacy",
    termos: "Terms",
    privacidadeUrl: "https://orwell.pt/privacy.html",
    termosUrl: "https://orwell.pt/terms.html",
    idadeEAceitacao: "You must be 16 or older to use Orwell. When you create the account, you accept the Terms.",
  },
  comoFunciona: {
    titulo: "How Orwell works",
    lead: "Six ideas about what happens inside Orwell. Each one has a drawing.",
    cartaoLead: "Six short ideas, each with a drawing. They show what the server knows about you, what stays only on your device, and why Orwell works this way.",
    ver: "See how it works",
    lerMais: "Read more",
    lerMenos: "Read less",
    umaContaChega: "One account is enough for all your devices.",
    carteiro: {
      titulo: "The server is a postman who cannot read",
      resumo: "Your message leaves the device closed in an envelope. The server reads only the channel address and delivers the envelope.",
      mais: [
        "In other chat apps, the message reaches the server open. The company keeps the text, who wrote it, to whom and when.",
        "The Orwell server keeps a closed copy for people who were offline. The key that opens the envelope exists only on the devices of the people in the conversation.",
        "This is called end-to-end encryption. One end is your device. The other end is the device of the person who reads. Everything in the middle sees only envelopes.",
      ],
      desenho: "In another app, the server opens the message and keeps the text. In Orwell, the server sees only a closed envelope and the channel address.",
      outraApp: "Another app",
      orwell: "Orwell",
      ana: "Ana",
      rui: "Rui",
      ola: "\"hello\"",
      servidor: "server",
      leEGuarda: "reads and keeps \"hello\"",
      soAMorada: "sees only the channel address",
      nota: ["The key that opens the", "envelope exists only on", "the devices of Ana and Rui."],
    },
    chave: {
      titulo: "The account is a key, not an email with a password",
      resumo: "When you create the account, your device makes a key. Your address is a summary of that key, and the server knows only the summary.",
      mais: [
        "The key lives in the vault on the device. The password opens the vault and never leaves the device.",
        "Nobody has the password but you, not even the server. If you forget it, sign in again with another device of the account and choose a new one.",
        "The export file is the account. A person with the file and the password has the account. Keep it as you keep a passport.",
        "The server does not know you. It has no name, email, phone or photo. Your name and photo travel inside the envelopes, only to your friends.",
      ],
      desenho: "The key makes the address. The key and the messages stay in the vault on the device. The password opens the vault. The server knows only the address.",
      oTeuAparelho: "your device",
      cofre: "vault",
      chaveDaConta: "account key",
      chavesDosCanais: "channel keys",
      mensagensLidas: "messages you read",
      palavraPasse: "password",
      abre: "opens",
      resumoDaChave: "summary of the key",
      endereco: "@duarte:orwell.pt",
      soIsto: "server: only this",
      semVolta: ["you cannot", "go back"],
    },
    cofre: {
      titulo: "The vault is the only place where the history exists",
      resumo: "Your device opens each message and keeps it in the vault, which is encrypted. The server keeps the closed envelope for a few days, and then deletes it.",
      mais: [
        "The channel keys change with each message, like a ratchet that turns only forward. When the device opens a message, it uses up the key for that position.",
        "So you cannot ask the server again for a message that you already read. If the vault is lost, the messages are lost.",
        "This is called forward secrecy. If somebody steals today's keys, they cannot read what was said yesterday.",
        "Search runs on your device, inside the vault. \"Close conversation\" hides the conversation. It does not delete it.",
      ],
      desenho: "The vault on the device keeps the messages you read. The server keeps only closed envelopes, for a few days. The channel key changes with each message and does not go back.",
      oTeuAparelho: "your device",
      cofre: "vault",
      mensagensEmClaro: "messages you read",
      cifrado: "closed by the password",
      servidor: "server",
      envelopes: "closed envelopes",
      unsDias: "only a few days",
      catraca: "the key changes with each message and turns only forward",
    },
    canal: {
      titulo: "A channel is a group with a key that changes",
      resumo: "The members of a channel share a key. Each time somebody joins or leaves, the key changes, and each change is called an epoch.",
      mais: [
        "A person who joins a channel does not see the old conversation. The invite gives a place in an epoch, and there is no key for the earlier ones. The wall and the tickets arrive, because other members send them again.",
        "Removing a person is done by the encryption. The key changes, and the removed person no longer has it. Neither the server nor a changed app can go around this.",
        "Deleting the channel does not delete the messages. Each person has their own messages in their own vault.",
        "The group protocol is MLS (RFC 9420). The encryption is hybrid post-quantum: to break a message, you must break both halves.",
      ],
      desenho: "A line of epochs in a channel. Rui joins at epoch 3 and reads from there. He does not read epochs 1 and 2. When Ana leaves, the epoch changes to 5 and Ana stops reading.",
      tempo: "time",
      cadaCirculo: "each circle is an epoch: a new key for the group",
      ruiEntra: "Rui joins: this is his place",
      anaSai: "Ana leaves",
      ruiLe: "Rui reads from here on",
      ruiNaoLe: "Rui does not read this: it was before his place",
      anaLeu: "Ana read up to here, and she keeps what she had",
      anaNaoLe: "Ana does not read this",
    },
    aparelhos: {
      titulo: "One account, many devices",
      resumo: "Each device has its own key, and the account key signs it.",
      mais: [
        "All active devices of the account have the account key. Any of them adds and revokes devices. A removed device cannot do this.",
        "To add a device, pair it. The secret goes from a screen to a camera, by QR or link, and never through the server. The two screens show three words. If they are the same, nobody got in the middle.",
        "Importing the account file on another machine adds a device with its own key. The other devices keep working, and they show the new device. Pairing also adds a device. Do not create another account.",
        "Revoking a device stops it from reading from the next epoch. The device keeps what it already had until it connects again. Then it signs out and deletes its data.",
      ],
      desenho: "The account key signs the keys of the other devices. Pairing goes through the server in a temporary vault that the server does not open. The two devices compare three words.",
      principal: "device with the account",
      chaveDaConta: "account key",
      chaveDoAparelho1: "key of device 1",
      soEste: "only this one exports, adds and revokes",
      novo: "new device",
      chaveDoAparelho2: "key of device 2",
      assinada: "signed by the account",
      semChaveDaConta: "without the account key",
      servidor: "server",
      cofreTemporario: "temporary vault, closed",
      segredo: "the secret goes by QR or link, from screen to camera, never through the server",
      seisPalavras: "the two screens show three words: if they are the same, nobody got in the middle",
    },
    servidor: {
      titulo: "What the server sees",
      resumo: "The server sees closed envelopes, channel addresses and addresses without names. It does not see the text, who wrote it, or the voice.",
      mais: [
        "It knows: one address for each account, which channels each account is in, and how many devices each account has. It sees envelopes with the size rounded to blocks of 512 bytes, and it knows that somebody wrote in a channel, to the minute.",
        "It does not know: the text of the messages, who wrote each message, names, photos, reactions, mentions, attachments, voice and video. It has no password, and no summary of a password.",
        "The known weakness: in a private conversation, the two addresses are part of the channel address. A person with the server database sees who talks to whom, by addresses without names. They do not see what they say. This is the next thing to fix in the protocol.",
      ],
      desenho: "Two columns. What the server knows: addresses, channels, envelopes of the same size, the time. What it does not know: the text, who wrote it, names, voice and video, the password.",
      sabe: "Knows",
      naoSabe: "Does not know",
      listaSabe: ["one address for each account", "the channels of each account", "envelopes of the same size", "the time, to the minute"],
      listaNaoSabe: ["the text", "who wrote it", "names and photos", "voice and video", "the password"],
    },
  },


  musica: {
    partilharAudio: "Share audio",
    partilharAudioAria: (aPartilhar: boolean): string =>
      aPartilhar ? "Sharing audio. Open the list." : "Share audio.",
    fechar: "Close",
    fontes: "Where the sound comes from",
    fonte: (fonte: string): string => {
      switch (fonte) {
        case "separador":
          return "Browser tab"
        case "sistema":
          return "System sound"
        case "janela":
          return "One window or app"
        default:
          return "Files or a list"
      }
    },
    porqueNao: (codigo: string): string => {
      switch (codigo) {
        case "separador-sem-browser":
          return "This browser does not give the audio of a tab."
        case "sistema-so-na-app":
          return "Only in the desktop app, on Windows and macOS 14.2 or later."
        case "sistema-sem-browser":
          return "This browser does not give the system sound."
        case "separador-linux":
          return "On Linux, the app does not get the audio of a tab."
        case "sistema-linux":
          return "On Linux, the app does not get the system sound."
        case "janela-sem-browser":
          return "No browser gives the audio of one window. Only in the desktop app, on Windows and macOS."
        case "janela-linux":
          return "On Linux, the app does not get the audio of one window."
        default:
          return "Not in this version yet."
      }
    },
    escolherFicheiros: "Choose files",
    escolherPasta: "Choose a folder",
    formatos: ".mp3, .m4a, .ogg, .flac or .wav files.",
    nenhumAudio: "None of these files is audio. Choose .mp3, .m4a, .ogg, .flac or .wav files.",
    listaVazia: "The list is empty. Choose files to play.",
    lista: "List",
    tocar: "Play",
    pausar: "Pause",
    saltar: "Skip",
    baralhar: "Shuffle",
    parar: "Stop",
    pararAria: "Stop sharing audio",
    tocarEsta: (nome: string): string => `Play ${nome}`,
    remover: (nome: string): string => `Remove ${nome} from the list`,
    /* The phone's way to reorder the list (option B): a finger cannot drag. */
    subir: (nome: string): string => `Move ${nome} up`,
    aTocar: (nome: string): string => `Playing: ${nome}`,
    emPausa: "Music paused",
    volumeLocal: "Volume for you",
    volumeDaMusica: (nome: string): string => `Volume of ${nome}'s music`,
    origem: (fonte: string): string => {
      switch (fonte) {
        case "separador":
          return "A browser tab"
        case "janela":
          return "A window"
        default:
          return "System sound"
      }
    },
    escolherFonte: "Choose and share",
    aPartilharFonte: (origem: string): string => `Sharing: ${origem}`,
    pararFonte: "Stop this sound",
    notaDaFonte: (fonte: string, secretaria: boolean): string => {
      if (fonte === "separador") {
        return secretaria
          ? "The app has no tabs. Choose the browser window. The sound of the whole system goes."
          : "Choose the tab in the browser picker. The audio box comes ticked. The others do not see the tab."
      }
      if (fonte === "janela") {
        return "Choose the window. The system does not split the sound of one window: the sound of the whole system goes. The others do not see the window."
      }
      return secretaria
        ? "All that the computer plays goes. The others do not see the screen."
        : 'Choose the entire screen and tick the box "Also share system audio". The others do not see the screen.'
    },
    ecoNaApp: "In the app, this sound can carry the voice of the call. The others can hear themselves late. To stop this, turn off the call sound.",
  },
  definicoesNovas: {
    sessao: "Session",
    bloquearSozinho: "Session expiry",
    bloquearSozinhoNota: "If you do not use Orwell for this time, the session ends on this device. To come back, sign in with your password. During a call, the session does not end.",
    tempoDeBloqueio: (minutos: number): string => (minutos === 0 ? "Never" : minutos < 60 ? `${minutos} min` : `${minutos / 60} h`),
    pausar: "Pause",
    pausarNota: "Silences everything except calls, for a time.",
    duracaoDaPausa: (duracao: "1h" | "8h" | "amanha"): string =>
      duracao === "1h" ? "1 h" : duracao === "8h" ? "8 h" : "Until tomorrow",
    emPausaAte: (hora: string, amanha: boolean): string =>
      amanha ? `Paused until tomorrow at ${hora}. Only calls ring.` : `Paused until ${hora}. Only calls ring.`,
    retomar: "Resume",
    entrarSilenciado: "Join calls with the microphone muted",
    ecraLigadoNaChamada: "Keep the screen on during calls",
    ecraLigadoNaChamadaNota: "Only with Orwell in front. It uses more battery.",
    camaraAparelho: "Device",
    camaraDoSistema: "System default",
    camarasNenhuma: "This device has no camera connected.",
    camarasSemNome: "The camera names show after you open the camera once. Use \"Preview the camera\".",
    espelhar: "Mirror my image",
    espelharNota: "Only for you. The others see you normally.",
    previa: "Preview the camera",
    previaFechar: "Close the preview",
    previaFalhou: "The camera did not open. Check the system permissions.",
    previaEmChamada: "You are in a call. The preview opens when the call ends.",
    quemMeEncontra: "Who can find me",
    pedidosDeAmizade: "Who can send me friend requests",
    regraDosPedidos: (regra: "todos" | "amigos-de-amigos" | "ninguem"): string =>
      regra === "todos" ? "Everyone" : regra === "amigos-de-amigos" ? "Friends of friends" : "Nobody",
    pedidosNota:
      "A request from somebody outside the rule does not show and does not ring. Friends of friends are people who share a channel or a friend with you.",
    mostrarOnline: "Show when I am online",
    mostrarOnlineNota: "Off, you always show as \"Invisible\" to the others.",
    enviarRegisto: "Send log",
    aEnviarRegisto: "Sending…",
    registoEnviado: "log sent, thank you",
    enviarRegistoNota: "\"Send\" sends the log to the server, with your address and the version. No messages. The server keeps it 30 days.",
  },
  aneis: {
    away: "away",
  },
  overlayDeJogo: {
    titulo: "Game overlay",
    ligar: "Show the game overlay",
    nota: "During a call, the overlay shows the voice room and who talks, on top of the game. It shows only when the Orwell window is not in front. Drag it to another place. Double-click it to put it back in the centre.",
    /** On Linux the pill takes no mouse (Electron does not forward it): no drag. */
    notaLinux: "During a call, the overlay shows the voice room and who talks, on top of the game. It shows only when the Orwell window is not in front. On Linux it stays at the top centre.",
    /** Linux on Wayland: a window cannot be placed or kept on top there. */
    semWayland: "In this Wayland session, Orwell cannot show the game overlay. It works in an X11 session.",
    ecraInteiro:
      "It shows on top of games in a window and in full screen. Some old games in exclusive full screen do not show it: for those, choose \"borderless window\".",
    opacidade: "Background opacity",
    repor: "Put it back at the top centre",
    atalhoNota: "To show or hide the overlay during a call, use the shortcut in \"Keyboard shortcuts\".",
    entrou: "joined the room",
    saiu: "left the room",
  },
  copiarId: {
    de: (nome: string): string => `Copy the id of ${nome}`,
    proprio: "Copy your id",
    copiado: "id copied",
  },
  silencio: {
    silenciar: "Mute notifications",
    ativar: "Unmute notifications",
    marca: "Notifications muted",
  },
  /** The keyboard shortcuts list (Mod+/) and what Esc and Shift+Esc say (1.4.16). */
  atalhos: {
    titulo: "Keyboard shortcuts",
    grupos: { navegacao: "Navigation", mensagens: "Messages", formatacao: "Formatting", voz: "Voice" },
    salaAcima: "Go to the room above",
    salaAbaixo: "Go to the room below",
    saltar: "Go to a room, a community or a person",
    marcarSala: "Mark the room as read",
    marcarComunidade: "Mark the community as read",
    estaLista: "Show this list",
    editarUltima: "Edit your last message (with the text box empty)",
    responder: "Reply to the message that has the focus",
    enviar: "Send the message",
    novaLinha: "Start a new line",
    lida: "Room marked as read.",
    comunidadeLida: "Community marked as read.",
  },
  respostas: {
    responder: "Reply",
    aResponderA: "Replying to",
    mencionar: "@ Mention",
    mencionarLigado: "The author gets a mention. Tap to turn off.",
    mencionarDesligado: "The author does not get a mention. Tap to turn on.",
    cancelar: "Cancel the reply",
    anuncio: (nome: string) => `Replying to ${nome}. Esc cancels.`,
    irPara: (nome: string) => `Go to the message from ${nome}`,
    imagem: "Image",
    vazia: "Message without text",
    apagada: "The original message was deleted.",
    ausente: "The original message is not on this device.",
    porCarregar: "Load the original message",
  },
  /** What the screen reader says about new messages (1.4.16). See `lib/anunciosDoLeitor.ts`. */
  leitorDeEcra: {
    lista: (sala: string) => "Messages in " + sala,
    linha: (quem: string, texto: string) => quem + ": " + texto,
    imagem: "image",
    ficheiro: "file",
    votacao: "poll",
    spoiler: "hidden text",
    muitas: (n: number) => n + " new messages",
  },
  etiquetas: {
    cargo: "role",
    semAcesso: "no-access",
    seccaoCanais: "Channels",
    irParaSala: (nome: string) => `Open the room ${nome}`,
  },
  reaccoes: {
    reagir: "React",
    outra: "Add another reaction",
    quem: (nomes: readonly string[], emoji: string) =>
      nomes.length === 1
        ? `${nomes[0]} reacted with ${emoji}`
        : nomes.length <= 3
          ? `${Array.from(nomes).slice(0, -1).join(", ")} and ${nomes[nomes.length - 1]} reacted with ${emoji}`
        : `${Array.from(nomes).slice(0, 3).join(", ")} and ${nomes.length - 3} more reacted with ${emoji}`,
    rotulo: (emoji: string, n: number, minha: boolean) =>
      `${emoji}: ${n} ${n === 1 ? "reaction" : "reactions"}${minha ? ", including yours. Tap to remove." : ". Tap to add yours."}`,
    falhou: "The reaction did not go out. Try again.",
    rapida: (emoji: string, minha: boolean) => (minha ? `Remove ${emoji}` : `Add ${emoji}`),
    verReaccoes: "See reactions",
    titulo: "Reactions",
    separador: (emoji: string, n: number) => `${emoji}: ${n} ${n === 1 ? "person" : "people"}`,
    lista: (emoji: string) => `Who reacted with ${emoji}`,
    fechar: "Close",
    rapidasTitulo: "Quick reactions",
    rapidasNota:
      "These three show when you hover a message and on a long press. An empty slot shows the emoji you use most.",
    casa: (n: number, emoji: string | null) => (emoji ? `Slot ${n}: ${emoji}. Tap to change.` : `Slot ${n}: empty. Tap to choose.`),
    escolherCasa: (n: number) => `Quick reaction for slot ${n}`,
    limparCasa: (n: number) => `Empty slot ${n}`,
    repor: "Use my most used",
  },
  transmissao: {
    ecra: "Sharing the screen",
    musica: "Playing music",
    ambos: "Sharing screen and music",
    musicaDe: (nome: string): string => `${nome} is playing music`,
  },
  contas: {
    mudar: "Switch account",
    titulo: "Switch account",
    lead: "The account you leave stays on this device, closed.",
    semNome: "Account with no name",
    abreSozinha: "Opens without asking for the password.",
    pedeFrase: "Asks for the password.",
    acrescentar: "Add another account",
    acrescentarNota: "You create, import or pair another account. This account stays on this device.",
    nenhumaOutra: "There is no other account on this device yet.",
  },
  juntar: {
    entrada: "Join another account",
    entradaNota: "Do you have two accounts? Join this one to your main account. This account leaves this device.",
    titulo: "Join another account",
    lead: "This device becomes a device of your main account. This account is erased.",
    passa: "What moves: your friends and your channels get a notice. With one tap, they add or invite the main account.",
    naoPassa: "What does not move: no history, no profile, no preferences.",
    assinado: "This account signs the notice. The people who get it decide.",
    passos: "Three steps: pair with the main account, tell the contacts and channels, erase this account.",
    comecar: "Start",
    avisando: "The app tells your contacts and your channels.",
    apagando: "The app erases this account from this device.",
    feitoTitulo: "Accounts joined",
    feito: (principal: string): string => `This device now belongs to ${principal}. This account was erased.`,
    feitoNota: "Your contacts see the notice when they open the app.",
    continuar: "Continue",
    voltarAoInicio: "Back to the start",
  },
  barra: {
    lista: "Commands",
    descricao: {
      me: "Write an action in the third person. It shows in italics.",
      away: "Set your personal message. With no text, it clears it.",
      estado: "Set your personal message. With no text, it clears it.",
      nick: "Change your nickname in this community. With no text, it removes it.",
      topic: "Change the topic of this community.",
      kick: "Remove a person from this community.",
    },
    meVazio: "Write what you do after /me.",
    estadoPosto: "Your personal message changed.",
    estadoApagado: "Your personal message was cleared.",
    estadoLongo: (max: number): string => `The personal message has a maximum of ${max} characters.`,
    estadoIndisponivel: "You cannot change the personal message here. Change it on the account card.",
    topicVazio: "Write the topic after /topic.",
    topicPosto: "The topic changed.",
    kickVazio: "Write the name of the person after /kick.",
  },
  saiuDeBeta: {
    titulo: "Orwell is out of beta.",
    texto:
      "Thank you for testing Orwell. We changed how conversations are stored, so the server knows even less. Beta accounts do not move to the new version. We are sorry: you must create a new account.",
    criarContaNova: "Create a new account",
  },

  salaAfk: {
    marca: "AFK",
    marcaTitulo: "AFK room: no voice and no text.",
    semVozNemTexto: "The AFK room has no voice and no text.",
    movido: (minutos: number): string => `You were muted for ${minutos} minutes. You moved to the AFK room.`,
    voltar: "Go back",
    voltarPara: (sala: string): string => `Go back to ${sala}`,
    fechar: "Close the notice",
    seccaoTitulo: "AFK room",
    seccaoLead:
      "People in a voice room with the microphone muted go to the AFK room by themselves. There is no voice and no text there.",
    salaLabel: "AFK room",
    nenhuma: "None",
    tempoLabel: "Time muted",
    minutos: (minutos: number): string => `${minutos} minutes`,
    guardar: "Save",
    guardado: "AFK room saved.",
    semSalasDeVoz: "This channel has no voice rooms. Make a voice room first.",
  },

  denunciar: {
    menu: "Report…",
    tituloPessoa: (nome: string): string => `Report ${nome}`,
    tituloMensagem: (nome: string): string => `Report the message from ${nome}`,
    motivoLegenda: "Why do you report?",
    motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Other (note required)" },
    nota: "Note",
    notaObrigatoria: "Note (required)",
    notaDica: "Say what happened, in a few words.",
    boaFe: "I confirm that I believe, in good faith, that this report is accurate and complete.",
    contactoLegenda: "Contact",
    nome: "Name",
    email: "Email",
    contactoNota: "Optional. Only we read the name and the email.",
    previsualizacaoTitulo: "What leaves the device",
    previsualizacaoNota: "Only this leaves the device. An edited message goes as the author first wrote it.",
    semMensagens: "No message goes. Only the address of the person goes.",
    resumoTitulo: "The report also carries",
    rotulos: {
      pessoa: "Reported person",
      canal: "Channel",
      sala: "Room",
      motivo: "Reason",
      nota: "Note",
      boaFe: "Good faith",
      contacto: "Contact",
      versao: "App version",
    },
    boaFeConfirmada: "confirmed.",
    mostrarEnderecos: "Show addresses",
    enderecosNota: "The addresses also go in the report.",
    passosRotulo: "Report steps",
    passos: { motivo: "Reason", rever: "Review", enviar: "Send" },
    passoFeito: "done",
    denunciadaPilula: "Reported",
    avisoTitulo: "Before you send",
    aPreparar: "Preparing the report…",
    aviso: "The founder of the channel gets a copy without your name. In a small conversation, they can guess who you are.",
    continuar: "Continue",
    voltar: "Back",
    enviar: "Send report",
    aEnviar: "Sending…",
    enviada: "Report sent.",
  },

  chamadaEcraBloqueado: {
    avisoPwaIphone:
      "On iPhone, the installed app turns off the microphone when you lock the screen. The others stop hearing you. When you unlock, the microphone comes back. To talk with the screen locked, open Orwell in Safari.",
  },

  appDesactualizada: {
    titulo: "Update Orwell",
    texto: "This version of Orwell is out of date. It cannot connect. Download the new version from the downloads page and install it.",
    textoWeb: "This version of Orwell is out of date. Reload the page to get the new version.",
    dadosFicam: "Your messages and your account stay on this device. The new version opens them.",
    descarregar: "Open the downloads page",
    recarregar: "Reload the page",
  },
  contaSuspensa: {
    titulo: "Account suspended",
    medida: "Measure: suspension of the account.",
    motivo: (motivo: string): string => `Reason: ${motivo}`,
    motivos: { ...MOTIVOS_DA_DENUNCIA, 8: "Other" },
    duracao: (desde: string, ate: string): string => `From ${desde} to ${ate}.`,
    ateARevisao: (desde: string): string => `From ${desde}, until the review.`,
    ambito: (texto: string): string => `Scope: ${texto}`,
    factos: (texto: string): string => `Facts: ${texto}`,
    origem: {
      denuncia: "It came from a report.",
      autoridade: "It came from an authority.",
      operador: "Decision of the operator.",
    },
    semMeiosAutomaticos: "No automated means were used: a person read and decided.",
    norma: (texto: string): string => `Rule or clause: ${texto}`,
    viasTitulo: "What you can do",
    notaRevisao: "Note for the review",
    notaDica: "Say why you think the decision is wrong.",
    pedirRevisao: "Ask for a review",
    aEnviar: "Sending…",
    revisaoEnviada: "Review request sent.",
    revisaoPedida: (quando: string): string => `You asked for a review on ${quando}.`,
    decisao: {
      mantida: "Review: the suspension was kept.",
      levantada: "Review: the suspension was lifted.",
    },
    notaDaDecisao: (nota: string): string => `Review note: ${nota}`,
    tribunais: "You can go to the courts.",
    anacom: "You can complain to ANACOM, the Digital Services Coordinator in Portugal.",
    semAviso: "We could not read the notice. Try again later.",
    tentarOutraVez: "Try again",
  },

  /* The Marketplace (official bots, 12/2026). See `screens/marketplace/`. */
  explore: {
    title: "Explore",
    lead: "Public communities on this server. Messages and rooms stay encrypted.",
    searchLabel: "Search communities",
    sortLabel: "Sort communities",
    sort: { tendencias: "Trending", novas: "New", membros: "Most members" },
    members: (n: number): string => (n === 1 ? "About 1 member" : `About ${n.toLocaleString("en-GB")} members`),
    emptyTitle: "No public communities yet",
    emptyBody: "Communities are private. Founders can list theirs in Explore from Properties.",
    noMatchTitle: "No community matches",
    noMatchBody: "Check the spelling or try another word.",
    errorTitle: "Explore did not open",
    tryAgain: "Try again",
    join: "Join",
    open: "Open",
    joining: "Joining",
    close: "Close",
    report: "Report",
    switchLabel: "Explore or Marketplace",
    /** The official community's card (1.4.13). It no longer says it is public to everyone on the server (1.4.14). */
    oficialDescricao: "The official Orwell community.",
    /* The community properties, Invites tab (1.4.9). The privacy wording lives only in `privacy`, so it can change in one place. */
    linksTitle: "Invite links",
    linksLead: "A link lets a person join at once, even when nobody from the community is online.",
    linkCreate: "Create invite link",
    membersVisible: "Anyone with the link can see who the members are.",
    linkCopy: "Copy",
    linkCopied: "Copied",
    linkRemove: "Remove",
    linkExpires: (data: string): string => `Works until ${data}`,
    linksNone: "No invite links yet.",
    /* The Invites tab, redesigned (1.4.15): how long a new link works, the new link, and the list. */
    linksNoneHint: "Create a link above. A link works for 30 days at most. You can remove it at any time.",
    expiryLabel: "Link works for",
    expiryDays: (dias: number): string => (dias === 1 ? "1 day" : `${dias} days`),
    linkNewTitle: "New link",
    linkNewHint: "Copy it and send it to the people you want to invite.",
    linksActive: "Active links",
    linkMadeBy: (quem: string, data: string): string => `Made by ${quem} on ${data}`,
    sectionTitle: "Explore",
    statePrivate: "Private. This community is not in Explore.",
    stateUnknown: "The community's status could not be read. It stays as it was.",
    statePublic: (data: string): string => `Public in Explore since ${data}.`,
    stateHidden: "Orwell hid this listing.",
    stateContested: "The person who published this lost the role or left the community. Publish it again to keep it in Explore.",
    toggle: "Show this community in Explore",
    /* The confirmation before a listing goes public (1.4.13): each point's first sentence in bold, and a box to tick. */
    confirmTitle: "Before you make this community public",
    confirmPoints: [
      ["Anyone can find it and join it.", "The name, description, icon and approximate member count become public in Explore."],
      ["Anyone with the invite link can see who the members are."],
      ["Messages, rooms and calls stay end-to-end encrypted.", "Only the listing is public."],
      ["No sexual content.", "Communities with sexual or sexually suggestive content cannot be listed in Explore. Listings that break this rule are removed, and repeated cases can lead to a ban."],
      ["You are responsible for what the listing shows.", "Keep the name, description and icon suitable for everyone."],
    ],
    confirmCheck: "I understand, and this community has no sexual content.",
    descriptionLabel: "Description for Explore",
    slots: (usadas: number): string => `You have ${usadas} of 4 public communities.`,
    makePublic: "Make public",
    cancel: "Cancel",
    removeConfirm: "Remove from Explore? The listing is deleted from the server. Members stay.",
    remove: "Remove from Explore",
    rejected: (n: number): string => (n === 1 ? "1 listing was changed after it was signed. It is not shown." : `${n} listings were changed after they were signed. They are not shown.`),
    /* The person who published the listing loses the role (1.4.11, T61). */
    signerDemoteTitle: (nome: string): string => `Remove ${nome} as administrator?`,
    signerDemoteResign: (nome: string): string => `${nome} published this community in Explore. If you remove the role, the community is published again under your account.`,
    signerDemoteLimit: (nome: string): string =>
      `${nome} published this community in Explore. You already have 4 public communities. If you remove the role, the community leaves Explore unless another administrator publishes it again.`,
    signerExpelResign: (nome: string): string => `${nome} published this community in Explore. If you expel ${nome}, the community is published again under your account.`,
    signerExpelLimit: (nome: string): string =>
      `${nome} published this community in Explore. You already have 4 public communities. If you expel ${nome}, the community leaves Explore unless another administrator publishes it again.`,
    signerBanResign: (nome: string): string => `${nome} published this community in Explore. If you ban ${nome}, the community is published again under your account.`,
    signerBanLimit: (nome: string): string =>
      `${nome} published this community in Explore. You already have 4 public communities. If you ban ${nome}, the community leaves Explore unless another administrator publishes it again.`,
    resigned: "The community stays in Explore under your account.",
    /* What a member who does not manage the community sees (1.4.11, T62). */
    publicNotice: "This community is public in Explore.",
    publicBell: (comunidade: string): string => `${comunidade} is now public in Explore. Anyone with the link can see who the members are.`,
    /* The left column (1.4.16, P20): the sort, and the public communities this account manages. "Yours" is the phone's chip. */
    columnLabel: "Explore sections",
    sortTitle: "Sort",
    yoursTitle: "Your public communities",
    yoursChip: "Yours",
    yoursEmptyTitle: "You have no public communities",
    yoursEmptyBody: "Open the Properties of a community and choose Show this community in Explore.",
    yoursManage: (nome: string): string => `Open the Properties of ${nome}`,
  },

  marketplace: {
    title: "Marketplace",
    lead: "Add tools to your communities. A bot is a member of the community, like a person. It reads only what a member reads. You can only set up a bot in the Orwell app.",
    sectionsLabel: "Marketplace sections",
    sections: { featured: "Featured", bots: "Bots", themes: "Themes", emojis: "Emojis", community: "Community" },
    comingSoon: "Coming soon",
    soon: {
      emojis: "Emoji and sticker packs for communities.",
      community: "Ready-made community templates.",
    },
    themes: {
      aurora: { name: "Aurora", what: "Northern lights, rain and tinted glass behind the app." },
      apply: "Apply",
      remove: "Remove",
      inUse: "In use",
    },
    official: "Official",
    bots: {
      rss: { name: "RSS feeds", what: "Posts new items from RSS and Atom feeds into a room." },
      github: { name: "GitHub", what: "Posts new releases, issues and pull requests from GitHub repositories." },
      uptime: { name: "Uptime", what: "Checks web addresses. Posts when a site goes down and when it is up again." },
      welcome: { name: "Welcome and rules", what: "Welcomes new members. Gives a role to members who accept the rules." },
    },
    manifest: {
      label: "Permissions",
      reads: "Reads",
      sends: "Sends",
      connects: "Connects to",
      needs: "Needs",
      read: {
        nothing: "Nothing in the community",
        "member-joins": "Who joins the community",
        "reactions-on-own-message": "Reactions to its rules message",
      },
      send: {
        messages: "Messages in the rooms you choose",
        mentions: "A mention of each new member",
        "role-assignments": "One role, to members who accept the rules",
      },
      network: {
        "feed-urls": "The feed addresses you give",
        "github-api": "The GitHub API",
        "github-webhooks": "GitHub webhooks, on a port of your computer",
        "checked-urls": "The web addresses you give",
      },
      networkNone: "Nothing outside Orwell",
      runs: "Runs",
      runsLocal: "On your device, while the app is open",
      runsHosted: "On Orwell's bot host, a paid service (coming soon). A hosted bot is a member whose keys are on that host.",
      write: "The right to write in its rooms",
      power: { gerircargos: "The right to manage roles" } as Record<string, string>,
      rate: (n: number): string => `At most ${n} messages per minute`,
    },
    add: "Add to community",
    readOnly: "Only a founder or an administrator who can invite people can add a bot.",
    /** A bot that cannot run in a browser (12/2026): its card opens this short sheet, never an error. */
    needsApp: {
      title: (bot: string): string => `${bot}: only in the Orwell app`,
      body: "You can only set up this bot in the Orwell app. Get the app for Windows or macOS, and add the bot there.",
      windows: "Get the app for Windows",
      macos: "Get the app for macOS",
      url: "https://orwell.pt/transferencias/",
      close: "Close",
    },
    /** The left column of the Marketplace (12/2026), and the Installed tab on a phone. */
    column: {
      title: "My bots",
      label: "My bots and their notices",
      empty: "No bots on this device yet. Choose a bot to add it.",
      notices: "Notices",
      /** On each bot in My bots (1.4.11): where it runs. */
      runsHere: "Runs on your device",
      noticeError: (bot: string): string => `${bot} stopped with an error.`,
      noticeWaiting: (bot: string): string => `${bot} is waiting to join its community.`,
      suggest: "Suggest a bot",
      suggestHint: "Tell the Orwell team in the official community.",
      openSettings: (bot: string): string => `Settings of ${bot}`,
      installedTab: "Installed",
    },
    /** The groups of the setup panel (12/2026). */
    grupos: {
      profile: "Profile",
      where: "Where it posts",
      settings: "Settings",
    },
    form: {
      runtime: "Where the bot runs",
      local: "Run on this device",
      localHint: "The bot works locally. When you close the app, the bot stops.",
      localUptime: "Uptime alerts stop while the app is closed.",
      hosted: "Host on our servers",
      hostedHint: "The bot stays online all the time.",
      hostedTip: "To learn more, write to the Orwell staff in the official community.",
      soon: "Coming soon",
      photo: "Profile photo",
      photoHint: "Members see this photo next to the bot's name.",
      choosePhoto: "Choose a photo",
      removePhoto: "Remove the photo",
      community: "Community",
      room: "Room",
      defaultRoom: "The default room",
      name: "Bot name",
      nameHint: "12 characters or fewer. Members see it next to the bot's messages.",
      defaultName: { rss: "News", github: "GitHub", uptime: "Uptime", welcome: "Welcome" },
      roomFor: { rss: "Room for the news", github: "Room for the updates", uptime: "Room for the alerts", welcome: "Room for the welcome message" },
      feeds: "Feeds",
      feedUrl: (n: number): string => `Address of feed ${n}`,
      feedInterval: (n: number): string => `How often to read feed ${n}`,
      addFeed: "Add a feed",
      removeFeed: (n: number): string => `Remove feed ${n}`,
      preview: "A new item looks like this",
      previewTitle: "The title of a new item",
      repos: "Repositories",
      repo: (n: number): string => `Repository ${n} (owner/name)`,
      addRepo: "Add a repository",
      removeRepo: (n: number): string => `Remove repository ${n}`,
      githubInterval: "How often to read GitHub",
      githubLocal: "On this device, the bot reads GitHub at intervals. GitHub cannot send webhooks to this device.",
      events: "Events",
      eventNames: { releases: "Releases", issues: "Issues", pulls: "Pull requests" },
      sites: "Web addresses to check",
      site: (n: number): string => `Address ${n}`,
      addSite: "Add an address",
      removeSite: (n: number): string => `Remove address ${n}`,
      checkInterval: "How often to check",
      failures: "Failed checks before the alert",
      failuresOption: (n: number): string => (n === 1 ? "1 failed check" : `${n} failed checks in a row`),
      everyMinutes: (n: number): string =>
        n === 1440 ? "Once a day" : n % 60 === 0 ? (n === 60 ? "Every hour" : `Every ${n / 60} hours`) : n === 1 ? "Every minute" : `Every ${n} minutes`,
      everySeconds: (n: number): string =>
        n % 3600 === 0 ? (n === 3600 ? "Every hour" : `Every ${n / 3600} hours`) : n % 60 === 0 ? (n === 60 ? "Every minute" : `Every ${n / 60} minutes`) : `Every ${n} seconds`,
      welcomeText: "Welcome message",
      welcomeTextHint: "Write {member} where the mention of the new member goes.",
      welcomeDefault: "Welcome, {member}!",
      rulesText: "Rules. Leave empty for no rules.",
      rulesRoom: "Room for the rules",
      sameRoomAsWelcome: "The same room as the welcome message",
      rulesRoomHint: "When someone joins, the bot posts the rules again and deletes the old copy. New members cannot read messages from before they joined.",
      emoji: "Emoji to accept the rules",
      role: "Role after the member accepts the rules",
      noRole: "No role",
      roleHint: "Give the bot's role the right to manage roles, above this role.",
      noRoles: "You may not give a role in this community. The bot gives no role.",
      welcomePreview: "Preview",
      sampleMember: "Ana",
      cancel: "Cancel",
      make: "Add the bot",
      making: "Adding the bot…",
      editTitle: (bot: string): string => `Edit ${bot}`,
      save: "Save",
      saving: "Saving…",
    },
    problems: {
      channel: "Choose a community.",
      rooms: "Choose a room.",
      name: "Write a name of 12 characters or fewer.",
      feeds: "Write a web address that starts with https:// or http://.",
      feedInterval: "Choose how often to read this feed.",
      repos: "Write the repository as owner/name, for example torvalds/linux.",
      sites: "Write a web address that starts with https:// or http://.",
      interval: "Choose how often.",
      failures: "Choose a number from 1 to 10.",
      role: "You may not give this role. Choose another role.",
      events: "Choose one event or more.",
      port: "Write a port from 1 to 65535.",
      welcomeText: "Write a welcome message.",
      rulesText: "Write the rules, or choose no role.",
      emoji: "Write one emoji.",
    } as Record<string, string>,
    installed: {
      title: "On this device",
      lead: "These bots run in this app while it is open. Their accounts and keys stay on this device.",
      status: { starting: "Starting", waiting: "Waiting to join the community. Keep this app open.", running: "Running", stopped: "Stopped", off: "Off", error: "Error" },
      switchLabel: "Bot on",
      edit: "Edit",
      remove: "Remove bot",
      removing: "Removing…",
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
export const errosEn: Record<string, FraseDeErro> = {
  "vault is locked": "The vault is locked.",
  "no vault to open": "There is no vault on this device.",
  "vault holds no identity": "The vault holds no identity.",
  "wrong passphrase, or the vault is damaged": "Wrong password.",
  "this vault was written by a newer version of the app":
    "This vault was written by a newer version of the app. Update the app before you open it. Opening the vault with this version would erase what it cannot read.",
  "this vault is from the beta": "This vault is from a beta version. It does not open in this version.",
  "this account file is from the beta": "This file is from a beta version. It cannot go into this version.",
  "clipboard unavailable": "Could not copy. Select the text and copy it with the keyboard.",
  "could not save the update choice": "Could not save the choice. Try again.",
  "clipboard text is invalid": "Could not copy this text.",
  "this device cannot remember the session": "This device has nowhere safe to keep the session.",
  "this vault has no passphrase to remember": "This account has no password on this device. There is no session to remember.",
  "this vault already has a passphrase": "This account already has a password on this device.",
  "the current passphrase is not right": "The current password is not correct.",
  "this vault has no passphrase to change": "This account has no password on this device. Set a password first.",
  "this is not the account password": "This is not the account password. Type the password that you use on the other devices.",
  "the account password is missing": "Type the account password to finish.",
  "sync this device before you change the password": "Sync this device before you change the password",
  "the system did not confirm that it is you": "The system did not confirm that it is you. Try again.",
  "could not load this screen": "This screen did not load. Reload Orwell.",
  "you cannot see this post": "You cannot see this post. Only the author's friends can see it.",
  "the app screen stopped working": "The app screen stopped. Your messages are safe. Reload to continue. If a sync was in progress, it continues after you reload.",
  "a folder cannot be attached": "You cannot attach a folder. Choose the files.",
  "no member has that name": "No person in this community has this name.",
  "more than one member has that name": "More than one person has this name. Type @ and choose the person.",
  "you cannot use this command": "You do not have permission to use this command.",
  "this command needs a community": "This command works only in a community.",
  // The new-account refusals (1.4.16, F21): the founder's approved texts. The detail carries `tempo` (and `segundos`).
  "a new account sends one message every few seconds here": (d) => {
    if (!(typeof d["tempo"] === "string" && typeof d["segundos"] === "number")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    const s = d["segundos"] as number
    return `New accounts can send one message every ${s} seconds. This limit ends in ${x}.`
  },
  "a new account shares images, files and gifs here later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    return `You can share images, files and GIFs in this community in ${x}.`
  },
  "a new account sends links as text here for now": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    return `Link previews will be available in ${x}. Until then, links show as text.`
  },
  "a new account creates communities later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    return `You can create new communities in ${x}.`
  },
  "a new account creates rooms later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    return `You can create new rooms in ${x}.`
  },
  "a new account votes in polls later": (d) => {
    if (!(typeof d["tempo"] === "string")) return "Your account is new. Some features are limited for a few days."
    const x = d["tempo"] as string
    return `You can take part in polls in ${x}.`
  },
  "a new account starts a private conversation with a friend request": "To start a private conversation, send a friend request first.",
  "there is no such account on this device": "This account is no longer on this device.",
  "could not reach the homeserver": "Could not reach the server.",
  "the server did not take the log": "The server did not take the log. Copy it and paste it in the report.",
  "too many logs sent": "You already sent 10 logs in this hour. Try again later, or copy the log.",
  "the server did not take the report": "The server did not take the report. Try again later.",
  "too many reports sent": "You sent too many reports. Try again later.",
  "the bug report is not valid": "The description is missing or too long. Correct it and send again.",
  "too many bug reports sent": "You already sent 5 bug reports today. Try again tomorrow.",
  "the server did not take the bug report": "The server did not take the bug report. Try again later.",
  "this server does not send notifications when the app is closed": "This server does not send notifications when the app is closed.",
  "the browser refused the notification subscription": "The browser refused notifications when the app is closed. Check the site permissions.",
  "the server refused the notification subscription": "The server refused notifications for this device. Try again later.",
  "the device clock is off": "The clock of this device is wrong. Set the time and try again.",
  "could not read the report inbox": "The server sent an answer we cannot read. Try again later.",
  "this server does not accept new accounts": "This server does not accept new accounts.",
  "the account check did not pass": "The app could not prepare the account. Try again.",
  "this network created many accounts today": "This network created many accounts today. Type an invite code, or paste an invite link.",
  "this new account opened all the new channels it can today":
    "Your account is new. You opened all the new channels you can today. Try again tomorrow.",
  "this account created all the channels it can": (detalhe) => {
    if (detalhe["convite"] === true) {
      return "You cannot make a link for this channel. The person who created it has the maximum number of channels."
    }
    if (detalhe["contaNova"] === true) return "Your account is new. You can create 1 channel in the first 3 days."
    const maximo = detalhe["maximo"]
    return typeof maximo === "number"
      ? `You created ${maximo} channels. One account can create no more.`
      : "You created the maximum number of channels for one account."
  },
  "this account created all the rooms it can": (detalhe) => {
    const max = detalhe["max"]
    if (detalhe["newAccount"] === true && typeof max === "number") {
      return `Your account is new. You can create ${max} rooms in the first 3 days.`
    }
    return typeof max === "number"
      ? `You created ${max} rooms. One account can create no more. Delete a room to create a new one.`
      : "You created the maximum number of rooms for one account. Delete a room to create a new one."
  },
  "the message could not be sent": "The message was not sent. Send it again.",
  /* Explore (1.4.9). */
  "explore is not available on this server": "This server has no Explore page.",
  "you may not change this community in explore": "Only the founder and administrators can change this.",
  "too many public communities": "You already have 4 public communities. Remove one from Explore first.",
  "the server refused the explore listing": "The server did not accept the listing. Try again.",
  "this community cannot be listed": "This community cannot be in Explore.",
  "the explore icon is too large": "The icon is too large for Explore.",
  "the explore listing did not verify": "This listing was changed after it was signed. It was not opened.",
  "too many explore requests": "Too many requests. Wait a moment and try again.",
  "explore is full": "Explore is full on this server.",
  "the explore description is not valid": "Write a description of 300 characters or fewer.",
  "orwell hid this listing": "Orwell hid this listing.",
  "the proof of the role is missing": "This device cannot prove your role yet. Ask the founder to give you the role again.",
  /* Invite links (1.4.9). */
  "the invite link card did not open": "This invite link did not open. Ask for a new link.",
  "the invite link is not valid": "This is not a valid invite link. Check that you copied all of it.",
  "this server does not open invite links": "This server cannot open invite links.",
  "an administrator's device cannot check invite links yet": "An administrator uses an older version of Orwell. Invite links start to work when all administrators update.",
  "a device of this account cannot check invite links yet": (detalhe) => {
    const nome = detalhe["device"]
    return typeof nome === "string" && nome !== ""
      ? `One of your devices (${nome}) uses an older version of Orwell. Open Orwell on that device to update it, or revoke the device.`
      : "One of your devices uses an older version of Orwell. Open Orwell on that device to update it, or revoke the device."
  },
  "the invite link is no longer valid": "This invite link does not work now. It was removed, it expired, or nobody with the community has opened Orwell since the last change. Ask for a new link.",
  "this community has too many invite links": "This community has too many invite links. Remove one first.",
  "the server refused the invite link": "The server did not accept the invite link. Try again.",
  "this new account cannot send images, files or gifs in the common room yet":
    "Your account is new. In the common room, you can send images, files and GIFs after 24 hours.",
  "this new account added all the people it can today":
    "Your account is new. You added all the people you can today. Try again tomorrow.",
  "this new account must send a friend request first":
    "Your account is new. Send a friend request first. When the person accepts, you can send messages.",
  "this server needs a registration invite":
    "This server only accepts new accounts with an invite code.",
  "the registration invite is not valid":
    "This invite code is not valid, or it was already used.",
  "account-suspended": "Your account is suspended on this server. Read the reason and ask for a review.",
  "the server did not take the review request": "The server did not take the review request. Try again later.",
  "the report needs a note": "Write a note. The reason \"Other\" needs one.",
  "the report needs the good-faith confirmation": "Confirm that the report is in good faith.",
  "the founder copy could not be sealed": "We could not encrypt the copy for the founder of the channel. The report went without it.",
  "vault storage is full":
    "The storage of this device is full. Delete old images or conversations. Until then, nothing new is stored here.",
  "this is not an enclave account file": "This file is not an Orwell account.",
  "an export passphrase is required": "Choose a password for the exported file.",
  "this platform cannot protect a vault without a passphrase":
    "This device needs a password to protect the vault.",
  "the caption does not match the formatted text": "This post could not be sent. Its plain text and its formatting do not match. Write it again.",
  "a poll cannot carry formatted text": "A poll cannot have formatting. Remove the formatting and try again.",
  "the formatted text is not valid": "This formatting cannot be sent. Remove it and try again.",
  "you cannot post in this room": "You cannot post in this room.",
  "you cannot do this in this room": "You cannot do this in this room. Ask someone who moderates it.",
  "you may not delete this post": "Only the author of this post, or someone who moderates the room, can delete it.",
  "this link is not valid": "This link is not valid. Use an address that starts with https:// or http://.",
  "this device cannot shrink images": "This device cannot shrink images. Choose a smaller one.",
  "this is not an image this device can read": "This is not an image this device can read.",
  "this image is too large even after compression": "That image is too large, even after compression. Choose another one.",
  "could not compress this image": "Could not compress that image.",

  /* Vault and account. */
  "this vault needs the system keychain": "This vault needs the system keychain. This device does not have it.",
  "the vault file is damaged": "The vault file is damaged. Import the account again.",
  "this account is no longer valid on this server": "This account is no longer valid on this server. Create a new account.",
  "this vault already holds an account": "This vault already has an account. Only a device without an account can join one.",
  "local storage failed": "Could not open the storage of this device. Reload the page.",
  "this browser blocks storage":
    "This browser blocks site storage. Allow storage for this site, or use another browser.",
  "the app reloaded too many times":
    "The app reloaded many times in a short time, so it stopped. Your messages are safe on this device. Tap Reload to open the app again.",
  "this tab no longer writes": "This tab no longer connects to the server. Use the other tab, or reload this one.",
  "this tab no longer writes to the vault": "This tab no longer saves anything. Another tab uses the account now. Reload this one.",
  "could not leave every channel, account kept": (detalhe) => {
    const canais = detalhe["canais"]
    const quantos =
      typeof canais !== "number" || canais < 1 ? "every channel" : canais === 1 ? "1 channel" : `${canais} channels`
    return `Could not leave ${quantos}. The account was not deleted. Check the connection and try again.`
  },

  /* Server and connection. */
  "no connection to the server": "No connection to the server. The app tries to connect again.",
  "the server refused the login": "The server did not accept the login. Try again.",
  "the server did not answer in time": "The server did not answer in time. Try again.",
  "the server did not confirm the send": "The server did not confirm the send. Check the connection and try again.",
  "the connection dropped": "The connection dropped.",
  "the session ended": "The session ended. Open the app again.",
  "unexpected answer from the server": "The server gave an unexpected answer. Try again.",

  /* Channels, invites and members. */
  "not a member of this channel": "You are not a member of this channel.",
  "you may not invite in this channel": "Your role does not let you invite people to this channel.",
  "that person is already in this channel": "That person is already in this channel.",
  "that person has no invite keys": "That person has no invite keys. Ask them to open the app, then try again.",
  "no invite key verifies": "Could not add that person. No invite key is valid.",
  "that person's invite key expired": "The invite of that person expired. Ask them to open the app, then try again.",
  "could not add that person to this channel": "Could not add that person to this channel.",
  "a direct conversation has no administration":
    "A conversation between two people has no administration. The two people are equal.",
  "only an administrator may manage roles": "Only an administrator of this channel can create, delete or give roles.",
  "the role needs an id and a name": "The role needs an identifier and a name.",
  "the admin role is built in": "The administrator role comes with the channel. You cannot delete it.",
  "the founder cannot lose the role": "The founder of the channel cannot lose the role.",
  "that role does not exist in this channel": (detalhe) => {
    const papel = detalhe["role"]
    return typeof papel === "string" && papel !== ""
      ? `The role "${papel}" does not exist in this channel.`
      : "That role does not exist in this channel."
  },
  "to leave, forget the channel": 'You cannot expel yourself. To leave, use "Leave the channel".',
  "you may not expel in this channel": "Your role does not let you expel people from this channel.",
  "this channel has no recorded founder":
    "This channel has no founder recorded here yet. You cannot undo an expulsion.",
  "the founder cannot be expelled": "You cannot expel the founder of the channel.",
  "that person is not in this channel": "That person is not in this channel.",
  "to change room, join it": "To change room, join it.",
  "to leave the call, leave it": 'To leave the call, use "Leave the call".',
  "the everyone role is built in": 'The "Everyone" role comes with the channel. You cannot delete it or give it to a person.',
  "only the founder may change the founder role": "Only the founder can change the name and the colour of the Founder role.",
  "the founder role is built in": "The Founder role comes with the channel. You cannot delete it or give it to a person.",
  "the role colour must be a hex code of six digits": "The colour must be a hex code with six digits, like #3366cc.",
  "the role icon must be a small png image": "The icon must be a picture. Choose another picture.",
  "the role icon must be one emoji": "The icon must be one emoji.",
  "you may not change the permissions of this room": "You cannot change the permissions of this place.",
  "you may not write in this room": "You cannot write in this room. Only some roles write here.",
  "text does not go in a voice room": "This is a voice room. You cannot write here. Write in a text room.",
  "a call does not go in a text room": "This is a text room. You cannot start a call here. Join a voice room.",
  "you may not share your screen in this room": "Screen sharing is limited to some roles here. Ask a channel admin to give you this permission.",
  "you may not move people in this channel": "Your role does not let you move people in this channel.",
  "the server was too busy to take the voice order": "The server is busy. The person did not move. Try again in a minute.",
  "you may not manage this private room": "Your role does not let you manage this private room.",
  "not a private room": "This room is not a private room.",
  "a private room cannot hold private rooms": "You cannot make a private room inside a private room.",
  "you already administer this channel": "You already administer this channel.",
  "this channel already has an administrator": "This channel already has an administrator.",
  "only an administrator may edit this channel":
    "Only an administrator of this channel can change its properties and rooms.",
  "the channel needs a name": "The channel needs a name.",
  "the category needs a name": "The category needs a name.",
  "the room needs a name": "The room needs a name.",
  "the default room cannot be deleted": "You cannot delete the default room. It gets the messages without a room.",
  "that room id is reserved": "That identifier is reserved. It cannot be a room.",
  "you may not pin in this channel": "Your role does not let you pin messages in this channel.",
  "the room has the maximum of pinned messages": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number"
      ? `This room already has ${maximo} pinned messages, the maximum. Unpin one first.`
      : "This room already has the maximum of pinned messages. Unpin one first."
  },
  "this room was never published": "Nobody has published this room yet. You cannot pin here.",
  "the ticket needs a subject": "The ticket needs a subject.",
  "only an attendant or the author may change the ticket":
    "Only the people who attend tickets in this channel, or the author of this ticket, can change its state.",
  "you may not attend tickets in this channel": "Your role does not let you attend tickets in this channel.",
  "the reply needs text": "The reply needs text.",
  "a feed channel cannot be deleted": "You cannot delete the channel of a feed. The posts live in it.",
  "a direct conversation cannot be deleted": "You cannot delete a conversation between two people. You leave it.",
  "the common room belongs to the server": "The common room belongs to this server. The server decides if it exists.",
  "you may not delete this channel": "Your role does not let you delete this channel.",
  "only the author or a moderator may delete this message":
    "Only the author of the message, or a moderator of the channel, can delete it.",
  "only the author or a moderator may close this poll":
    "Only the person who created the poll, or a moderator of the channel, can close it.",
  "you may not create polls in this channel":
    "You cannot create polls in this channel. Ask a channel admin to give you this permission.",
  "a poll goes only in a polls room": "A poll goes only in a polls room. Open the polls room and create it there.",
  "the reaction emoji is not valid": "This reaction is not valid. Choose another emoji.",
  "the app sent a request this version does not read": "The app sent a request this version does not read. Close the app and open it again.",
  "this device is not receiving this channel":
    "You are not receiving new messages in this room. The app is asking for your place again.",
  "no member online has the older messages":
    "No other member is online now. Older messages come from them. Try again when a member is online.",
  "only a closed ticket can be deleted": "You can delete only a closed ticket. Close it first.",
  "you may not moderate in this channel": "Your role does not let you moderate this channel.",
  "the nickname is too long": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number" ? `The nickname has more than ${maximo} characters.` : "The nickname is too long."
  },
  "a nickname belongs to a channel": "A nickname belongs to a channel. A conversation between two people and a feed have no nicknames.",
  "that is not a valid invite link": "That link is not valid.",
  "that invite is from another server": "That invite is from another server.",
  "could not prepare the entry": "Could not prepare the entry. Try again.",
  "that invite no longer exists": "That invite no longer exists.",
  "that invite expired": "That invite expired. Ask the other person to invite you again.",
  "this device has no seat in this channel": "The server refused. This device has no seat in this channel.",

  /* Calls and media. */
  "the call could not be set up on this server":
    "The call could not start on this server. Try again. If it happens again, copy the diagnostic in Settings.",
  "the call has no send path": "The call has no path to send. Join the call again.",
  "the call dropped and did not come back": "The call dropped and did not come back. Join again.",
  "you joined the call on another device": (detalhe) =>
    typeof detalhe["aparelho"] === "string" ? `You joined the call on ${detalhe["aparelho"]}.` : "You joined the call on another device.",

  /* Notices from the core that are not errors, told by the same table (I9). */
  "you are no longer a member of this channel": "You are not a member of this channel now.",
  "an invitation to this channel can no longer be opened, a new seat was requested":
    "This invitation does not open now. We asked for a new seat.",

  /* Files and images. */
  "too large to send": "This is too large to send. Use a smaller image.",
  "unreadable image": "Could not read that image. Choose another one.",

  /* Friends, feed and profile. */
  "a friend request is already pending": "You already sent a request to this person. Wait for the answer.",
  "that person is blocked": "You blocked this person. Unblock them first.",
  "this device cannot start a new conversation":
    "This device cannot start a new conversation. Start it on the device where you created the account. Then the conversation also shows here.",
  "the other account is not known to the server": "The server does not know this account. Check the address and try again.",
  "this device has not received this conversation yet":
    "This conversation has not reached this device yet. Connect the device where you created the account and try again.",
  "this conversation is waiting for the other person":
    "This conversation needs the other person. When they open the app, the conversation opens again.",
  "this device does not know the account feed yet":
    "This device does not know the account feed yet. Connect the device where you created the account and try again.",
  "the display name is too long": (detalhe) => {
    const maximo = detalhe["max"]
    return typeof maximo === "number" ? `The name has more than ${maximo} characters.` : "The name is too long."
  },
  "there is no friend request to cancel": "You have no request to cancel.",
  "you cannot block yourself": "You cannot block yourself.",
  "that is not an account address": "This is not an account address.",
  "too many friends to show": "The list has more than 500 people. Choose fewer.",
  "your feed has people who are not friends": "Your feed has people who are not friends. Try again with a connection.",

  /* Devices and pairing. */
  "this device has no account key": "This device is not the main device. Add devices on the main device.",
  "this server cannot pair devices": "This server cannot pair devices yet.",
  "this version of the app cannot do that": "This version of the app cannot do that yet. Update the app.",
  "not a pairing link": "This is not a pairing link.",
  "a pairing with this code already exists": "There is already a pairing with this code. Generate another one.",
  "this code is no longer open": "This code is no longer open. Ask for a new one on the main device.",
  "another device already joined this code": "Another device already joined this code. Generate a new one on the main device.",
  "too many pairing attempts": "Too many attempts. Wait a minute.",
  "the other device disconnected": "The other device disconnected before the end.",
  "the pairing code expired": "The code expired. Generate a new one.",
  "a third device tried to join": "A third device tried to join with this code. Nothing was added. Generate a new code.",
  "the words were not the same": "The words were not the same on the two devices. Nothing was added.",
  "pairing cancelled": "Cancelled.",
  "the other device did not answer in time": "The other device did not answer in time.",
  "the certificate is not from this account": "The certificate that arrived is not from this account. Nothing was saved.",
  "the server refused the device list": "The server did not accept the device list. Nothing was added.",
  /* The short pairing code (1.3.26). */
  "the pairing code is not right": "The code is not right. Nothing was added. Make a new code on the new device and type it again.",
  "this pairing code is wrong or expired": "This code is wrong, expired or used. Look at the code on the new device again.",
  "the short pairing code expired": "The code expired. Make a new code.",
  "that is not a pairing code": "Type the 6 characters of the code.",
  "this server cannot pair with a short code": "This server cannot use short codes yet. On the device that has the account, open Settings › Add device, and read its code here.",
  "this pairing code is for another server": "This code is for another server. Use a device with an account on that server.",
  "this account already has four devices": "This account already has four devices.",

  /* Phase 5 (20/10/2026): the end of «Error 900». */

  /* Vault and account. */
  "this vault needs a passphrase": "This vault needs the passphrase. Type it to open the vault.",
  "no identity loaded": "The account is not open yet. Wait a moment and try again.",
  /* Join accounts (phase 8.2). */
  "there is no account to join": "This device has not paired with the other account yet. Start again with the link.",
  "could not leave every channel, nothing was deleted": (detalhe) => {
    const canais = detalhe["canais"]
    const quantos =
      typeof canais !== "number" || canais < 1 ? "every channel" : canais === 1 ? "1 channel" : `${canais} channels`
    return `Could not leave ${quantos}. This account was not deleted. Check the connection and try again.`
  },
  "the account could not be switched":
    "This device did not move to the other account. This account stays on the device. Open it with its passphrase.",
  "this account did not become another": "This account did not become another account.",
  "an account cannot be joined to itself": "This link is from the same account. An account cannot join itself.",
  "the other device stopped waiting, nothing was deleted":
    "The device of the main account stopped waiting. This account was not erased. Start again with the link.",

  /* Server and connection. */
  "the connection was replaced": "A new connection replaced this one. Try again.",
  "this address belongs to another key":
    "This address belongs to another key on this server. This account cannot sign in here.",
  "the key does not match the address": "The key does not match the account address. The server does not let it sign in.",
  "the server closed the connection": (detalhe) => {
    const codigo = detalhe["codigo"]
    const base = "The server closed the connection. The app tries to connect again."
    return typeof codigo === "string" && codigo !== "" ? `${base} Server code: ${codigo}.` : base
  },
  "the server refused a message that was too large":
    "The server refused a message that was too large. Send a smaller one.",

  /* Channels. */
  "unknown ticket state": "That ticket state does not exist.",
  "this channel was recreated": (detalhe) => {
    const nome = detalhe["nome"]
    const canal = typeof nome === "string" && nome !== "" ? `The channel "${nome}"` : "This channel"
    return `${canal} lost its state and was created again. Invite the people in it again.`
  },
  "this channel no longer exists here":
    "This channel no longer exists on the server, or this device lost its seat in it. What you write here reaches nobody. Leave the channel and ask for a new invite.",
  "some channels could not be read": (detalhe) => {
    const quantos = detalhe["quantos"]
    if (typeof quantos !== "number" || quantos < 1) {
      return "Could not read some channels on this device. These channels are not shown."
    }
    return quantos === 1
      ? "Could not read 1 channel on this device. That channel is not shown."
      : `Could not read ${quantos} channels on this device. These channels are not shown.`
  },
  "that invite reached its limit": "That invite reached its maximum number of uses. Ask for a new invite.",
  "this invite link is wrong": "This link is wrong. Ask the person who invited you for a new one.",
  "too many invite lookups": "Wait one minute and try again.",
  "too many invite requests": "Too many invite requests. Wait one minute and try again.",
  "the server does not open this channel address":
    "The server does not open a channel with this address. Use \"Create channel\".",
  "this server does not open short invite links":
    "This server does not open short links. Ask the person who invited you for the long link.",
  "this message cannot be reported": "You cannot report this message.",

  /* Browser errors. */
  "the browser or the system did not allow this":
    "The browser or the system did not give permission. Check the permissions and try again.",
  "no microphone or camera was found": "No microphone or camera is connected to this device.",
  "the microphone or the camera is busy": "Another app uses the microphone or the camera. Close it and try again.",
  "no microphone or camera fits": "No microphone or camera on this device fits these settings. Choose another one in Settings.",
  "the browser stopped the operation": "The browser stopped the operation. Try again.",
  "the browser was not ready": "The browser was not ready for this. Try again.",
  "the browser blocked this for safety": "The browser blocked this for safety. Check the permissions of this site.",
  "this browser cannot do that": "This browser cannot do that. Use another browser or the desktop app.",

  /* Calls. */
  "could not open the microphone": (detalhe) => `Could not open the microphone. ${whyItDidNotOpen(detalhe)}`,
  "could not open the camera or the microphone": (detalhe) =>
    `Could not open the camera or the microphone. ${whyItDidNotOpen(detalhe)}`,
  "call signalling failed": "Could not send a call signal. Check the connection.",
  "that person did not answer the call": "A person did not answer the call. Maybe that person left.",
  "the network blocks the call to that person":
    "Could not connect to a person in the call. The network on one side blocks the call.",
  "no relay server for the call": "No relay server. The call can fail for people on another network.",
  "no stun or turn server for a direct call":
    "This server has no STUN or TURN. The direct call connects only to people on the same network. We do not use third-party servers.",
  "you are not in a call": "You are not in a call. Join a call, then share the screen.",
  "this call server carries only voice":
    "The server of this call carries only voice. The image does not go through. Nothing was shared.",
  "the afk room has no voice and no text": "The AFK room has no voice and no text.",
  "only a voice room can be the afk room": "Only a voice room can be the AFK room.",
  "the call is too large to share a screen": (detalhe) => {
    const pessoas = detalhe["pessoas"]
    const tecto = detalhe["tecto"]
    const fim = "To share, the call must have fewer people."
    if (typeof pessoas !== "number" || typeof tecto !== "number") {
      return `The call has too many people to share the screen. ${fim}`
    }
    return detalhe["caminho"] === "directo"
      ? `There are ${pessoas} people in the call. The screen goes directly to each person. Above ${tecto} people, your connection is not enough and the call drops, sound included. ${fim}`
      : `There are ${pessoas} people in the call. The screen leaves the server once for each person. Above ${tecto} people, the server does not have the bandwidth. ${fim}`
  },
  "this device cannot share the screen from the app": "This device does not let the app share the screen.",
  "could not share the screen": "Could not share the screen. Check the system permissions.",
  "the system did not give the screen sound":
    "The system did not give the screen sound. The others see the screen, but they do not hear it. On macOS, open System Settings › Privacy & Security › Screen & System Audio Recording, turn on Orwell and open the app again.",
  "the screen sound would carry the call":
    "The sound did not go out. Here it also has the call voices, and the others would hear themselves. To send the sound, update the browser or share a tab.",
  "this system cannot share the screen sound":
    "This system does not let you share the screen sound. The others see the screen, but they do not hear it.",
  "the browser did not give the screen sound":
    "The browser did not give the screen sound. The others see the screen, but they do not hear it. To send the sound, share again: choose a tab, or tick the audio box in the browser picker.",
  "someone already shares a screen in this call":
    "This call already has 2 shared screens. That is the maximum. Wait until one share stops.",
  "the call has the maximum of cameras": "This call already has the maximum of cameras. Turn off a camera first.",
  "the call is full": "This call is full. The server cannot carry more people.",
  "the server is full of broadcasts": "The server is full of broadcasts. Try again in a moment.",
  "no media key for this person yet": (detalhe) => {
    const nome = detalhe["nome"]
    const quem = typeof nome === "string" && nome !== "" ? nome : "one person in this call"
    return `You cannot hear ${quem} yet: the call key is missing. The sound starts by itself when the key arrives.`
  },
  "the microphone keeps stopping": "Your microphone stopped several times. Leave the call and join again.",
  "the sound of this person is not here yet": (detalhe) => {
    const nome = detalhe["nome"]
    const quem = typeof nome === "string" && nome !== "" ? nome : "one person in this call"
    return `You cannot hear ${quem} yet. The app is asking for the sound again.`
  },
  "your media is not going out yet": (detalhe) => {
    const fonte = detalhe["fonte"]
    if (fonte === "camara") return "Your camera is not sending yet: preparing the encryption."
    if (fonte === "ecra") return "Your screen is not being shared yet: preparing the encryption."
    if (fonte === "ecra-som") return "Your screen sound is not sending yet: preparing the encryption."
    if (fonte === "musica") return "Your music is not sending yet: preparing the encryption."
    return "Your microphone is not sending yet: preparing the encryption."
  },
  "the call media could not be encrypted": (detalhe) => {
    const fonte = detalhe["fonte"]
    const base = "The call encryption was not ready. Nothing goes out without encryption."
    if (fonte === "camara") return `${base} The others do not see your camera.`
    if (fonte === "ecra") return `${base} Your screen was not shared.`
    if (fonte === "ecra-som") return `${base} The others see your screen, but do not hear the screen sound.`
    if (fonte === "musica") return `${base} Your music does not go out.`
    return `${base} You left the call. Join again.`
  },
  "this device is in too many calls": "This device is in too many calls. Leave a call first.",
  "too many call requests": "Too many call requests in this minute. Wait one minute.",
  "this server does not relay call media": "This server does not relay the sound and image of calls.",
  "join the call first": "Join the call first.",
  "the call server refused the request": "The call server refused the request. Try again.",
  "could not announce you in the call": "Could not tell the others that you joined. Leave the call and join again.",
  "the call media key failed": "The call key did not renew. Leave the call and join again.",
  "the call media failed": "The call connection failed. Leave the call and join again.",
  "audio-invalid-profile": "This voice profile does not exist. Pick a profile from the list.",
  "audio-invalid-stage": "This voice stage does not exist. Pick a stage from the list.",
  "audio-invalid-strength": "The suppression strength must be between 0 and 100 %.",
  "audio-preference-save-failed": "The choice applies on this device. Could not save it to the account.",
  "audio-preview-unavailable": "This browser cannot process the voice. Try another browser or the app.",
  "audio-preview-failed": "Could not open the microphone to hear yourself. Check the microphone permissions.",
  "audio-invalid-threshold": "The microphone line must be between -80 and 0 dB.",
  "audio-meter-denied": "The browser does not let Orwell use the microphone. Give the microphone permission to Orwell and open this screen again.",
  "audio-meter-failed": "The microphone did not open. Close the other apps that use it and open this screen again.",

  /* Files and pages. */
  "could not read the page": "Could not read the page.",

  /* Video in posts (508 to 514). */
  "the video is too large": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `The video is too large. The maximum is ${Math.round(detalhe["max"] / 1_048_576)} MB.`
      : "The video is too large.",
  "the video is too long": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `The video is too long. The maximum is ${detalhe["max"]} seconds.`
      : "The video is too long.",
  "this video format is not accepted": "This video format is not accepted. Use MP4, WebM or MOV.",
  "the video upload was cancelled": "You cancelled the video upload. The post was deleted.",
  "could not read this video": "This device cannot read that video. Choose another one.",
  "a video upload is already in progress": "A video is already uploading. Wait until it ends.",
  "the video upload failed": "The video upload stopped. The post was deleted. Publish it again.",
  "the video compression was cancelled": "You cancelled the video compression. The video was not attached.",
  "this video cannot be sent safely":
    "This video cannot be sent safely. Orwell cannot remove its hidden data, such as the place where it was made. Export it again from another app, then try again.",
  "the original image is too large to send": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `The original is too large to send. The maximum is ${Math.round(detalhe["max"] / 1024)} KB.`
      : "The original is too large to send.",
  "the attachment request failed": "The request for the file failed. Try again.",

  /* The media store on this device (520 to 522). */
  "media store is full": "The image storage on this device is full. New images are not stored here.",
  "media store failed": "Could not store the image on this device.",
  "media blob is damaged": "The image on this device is damaged. Use \"Fetch\" to get it again.",
  "conversation archive page is missing": "A page of older messages did not open on this device. Tap again to go on to the earlier ones.",
  "media blob could not be opened now": "The image did not open now. It is still on this device. Try again.",

  /* Friends and feed. */
  "too many friend lists in a row":
    "The shown friend list changed 3 times in a row. The new list goes out with the next post.",

  /* Devices. */
  "this device is not on the account's list":
    "The server does not know this device as a device of the account. This device cannot sign in.",
  /* Account state between devices. Programming errors of the interface, but they reach the screen if they happen. */
  "read mark channel is invalid": "The read mark has no valid channel. The mark was not saved.",
  "read mark time is invalid": "The read mark has no valid time. The mark was not saved.",
  "preference key is invalid": "The name of this preference is not valid. The preference was not saved.",
  "preference value is too long": "This preference is too long. The preference was not saved.",
  "too many preferences": (detalhe) =>
    typeof detalhe["tecto"] === "number"
      ? `This account already has ${detalhe["tecto"]} preferences. The new preference was not saved.`
      : "This account already has the maximum of preferences. The new preference was not saved.",
  "archive channel is invalid": "This conversation has no valid channel. The conversation was not archived.",

  /* Device revocation. */
  "device-revoke-no-account-key": "Only the main device can revoke devices. Revoke from the main device.",
  "device-revoke-unsupported": "This server cannot revoke devices. Nothing changed.",
  "device-key-invalid": "The key of this device is not valid. Nothing changed.",
  "device-revoke-self": "You cannot revoke this device from itself. Revoke it from another device.",
  /* The fifth device and device names (1.4.0). */
  "device-replace-self": "This device adds the new device, so it cannot sign out. Choose another device.",
  "device-replace-last-key": "This is the last main device of the account, so it cannot sign out. Choose another device.",
  "device-replace-not-in-manifest": "This device is not on the account's list now. Choose again.",
  "this account is full, so choose the device that leaves": "This account has 4 devices. Choose the device that signs out.",
  "device-rename-invalid": "Write a name of 1 to 40 characters.",
  "device-revoke-manifest-unread": "Could not read the device list of the account. Nothing changed. Try again.",
  "device-not-in-manifest": "This device is not on the account's list. Nothing changed.",
  "device-revoke-manifest-refused": (detalhe) =>
    detalhe["reason"] === "no-answer"
      ? "The server did not answer in time. This device is already marked as revoked. Repeat to finish the revocation."
      : "The server did not accept the new device list. Nothing changed. Try again.",
  "device-revoke-incomplete": (detalhe) =>
    Array.isArray(detalhe["channels"])
      ? `The device left the account, but it is still in ${detalhe["channels"].length} channels. Revoke again to finish.`
      : "The device left the account, but it is still in some channels. Revoke again to finish.",
  "device-revoked": "This device left the account.",
  "pairing-unfinished": "This device did not finish joining the account. Sign in again.",
  "public-room-banned": "A moderator removed this account from the Orwell channel. You cannot read or write there.",
  "public-room-migration-failed": "Some rooms of the Orwell channel did not move yet. The app tries again soon.",
  "the public room could not be read": "The Orwell channel could not be read now. The app tries again by itself.",
  "public-room-join-failed": "The app could not join the Orwell channel now. It tries again by itself.",
  "the public room refused this send": (detalhe) =>
    detalhe["code"] === "pub-banido"
      ? "A moderator removed this account from the Orwell channel. You cannot write there."
      : detalhe["code"] === "pub-ritmo"
        ? "You sent too many messages. Wait one minute and try again."
        : detalhe["code"] === "pub-grande"
          ? "This message is too large for the Orwell channel. Send a smaller file."
          : detalhe["code"] === "pub-tipo"
            ? "The Orwell channel does not take this kind of message."
            : "The Orwell channel did not accept this message. Try again.",
  "public-event-too-large": (detalhe: DetalheDoErro): string =>
    typeof detalhe["max"] === "number"
      ? `This is too large for the Orwell channel. The maximum is ${Math.round(detalhe["max"] / 1024)} KB, text and photos together.`
      : "This message is too large for the Orwell channel. Send a smaller file.",
  "this server has no public room": "This server has no Orwell channel.",
  "could not join the voice room": "You could not join this voice room. Try again.",
  "you may not ban this person here": "You cannot ban this person in this channel.",
  "you are timed out in this community": "You are in a timeout in this channel. You can write again when it ends.",
  "slow mode is on in this room, wait before you write again": "Slow mode is on in this room. Wait a little, then send again.",
  "you may not time out this person here": "You cannot put this person in a timeout in this channel.",
  "the timeout length is not valid": "Choose a timeout from 1 minute to 28 days.",
  "you may not change slow mode in this room": "You cannot change slow mode in this room.",
  "this account is banned from this channel": "This person is banned from this channel. A moderator must lift the ban first.",
  "the server records the founder of the public room": "The server records who founded the Orwell channel. Nobody can claim it.",
  "the public room has no seats to repair": "The Orwell channel has no seats to repair.",
  "the older messages did not load": "The older messages did not load. Try again.",
  "this room is not a feed room in the public community": "This room in the public community is not a feed room.",
  "this server does not support public feed rooms": "This server does not support feed rooms in this community yet.",
  "the public room has no posts or polls": "The Orwell channel has no posts or polls.",
  "friend requests go in a direct conversation, not in the public room":
    "Send a friend request in a direct conversation. The Orwell channel does not carry it.",
  "this account file is from a device that left the account":
    "This file no longer opens the account. Use a newer one.",
  "this account is full, so the file cannot add a device":
    "This account already has four devices. Remove one on another device and try again.",
  "this account file cannot add a device":
    "This file cannot add a device. Save a new file on another device of the account.",
  "the server did not add this device to the account": "The server did not add this device to the account. Try again.",
  "account-channel-foreign":
    "The account channel had a device that is not of this account. This device left that channel. The state passes again when the channel is made again.",
  "this call server does not carry music": "This call server does not carry music yet. The call goes on without it.",
  "could not read this audio file": (detalhe) =>
    typeof detalhe["nome"] === "string" && detalhe["nome"] !== ""
      ? `Could not read "${detalhe["nome"]}". The list goes to the next file.`
      : "Could not read this file. The list goes to the next file.",
  "could not play this audio file": "The browser did not let the file play. Press Play again.",
  "the chosen source gave no sound": "The source gave no sound. Share again: in the browser picker, tick the audio box.",
  "this device does not give the system sound": "This device does not give the system sound to the app. You need Windows, or macOS 14.2 or later.",
  "could not capture this sound source": "Could not capture this sound. Check the system permissions.",
  "this device cannot capture a sound source": "This browser does not let you capture the sound of a source. Use files or the desktop app.",
  "the system does not allow recording the sound":
    "macOS does not let the app record the sound. Open System Settings › Privacy & Security › Screen & System Audio Recording, turn on Orwell and open the app again.",
  "the system does not allow the microphone":
    "macOS does not let Orwell use the microphone. Open System Settings › Privacy & Security › Microphone, turn on Orwell and open the app again.",
  "the system does not allow the camera":
    "macOS does not let Orwell use the camera. Open System Settings › Privacy & Security › Camera, turn on Orwell and open the app again.",
  "you may not add a bot to this community": "Only a founder or an administrator who can invite people can add a bot. Ask them to add it.",
  "the bot could not be removed": "The app could not remove the bot. Try again.",
  "a bot does not run in the public community": "A bot does not run in the public Orwell community. Choose another community.",
  "this bot needs the desktop app": "This bot reads the web. In a browser it cannot. Use the Orwell app for Windows or macOS.",
}

/** Why the microphone or the camera did not open, by the name of the browser error. See `porqueNaoAbriu` in `pt.ts`. */
function whyItDidNotOpen(detalhe: DetalheDoErro): string {
  switch (detalhe["nome"]) {
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "This device has no microphone connected."
    case "NotReadableError":
    case "TrackStartError":
      return "Another app uses it."
    case "OverconstrainedError":
      return "The chosen device does not fit. Choose another one in Settings."
    default:
      return "Check the system permissions."
  }
}
