/**
 * The downloads page, in both languages.
 *
 * The site is in English first: English lives at
 * `/transferencias/` and Portuguese at `/pt/transferencias/`, like the other
 * pages. The English path keeps
 * the Portuguese name because it's the one from before: the installed app
 * fetches `versao.json` and `actualizacao-windows.json` from that folder, and
 * there are shared links to it.
 *
 * Separate from `publicar-instaladores.mjs` so you can test it without installers,
 * without a key and without a VPS: this only writes text. Publishing is done
 * by that script, which reads the files and writes both pages.
 *
 * On the VPS disk both live in the same installer folder:
 * `index.html` (English) and `pt/index.html` (Portuguese). Caddy serves the
 * Portuguese one at `/pt/transferencias/` (see `infra/Caddyfile`).
 */

/** The public paths of both versions. */
export const CAMINHOS = { en: "/transferencias/", pt: "/pt/transferencias/" }

/** Where each version is written, inside the installer folder. */
export const FICHEIROS = { en: "index.html", pt: "pt/index.html" }

export function tamanhoHumano(bytes) {
  const mb = bytes / 1024 / 1024
  return `${mb.toFixed(0)} MB`
}

/**
 * The phrases in each language. The English one is a translation of the Portuguese:
 * the same facts, phrase by phrase. Internal links stay in the page language;
 * files and the app are the same for both.
 */
const TEXTOS = {
  en: {
    lang: "en",
    locale: ["en_GB", "pt_PT"],
    rotuloLinguas: "Language",
    titulo: "Orwell · Download",
    descricao: "Download Orwell for macOS or Windows, and check each file with its SHA-256 checksum.",
    inicio: "/",
    entrar: "Sign in",
    apoiar: "Support us",
    selo: "Version",
    h1: "Download Orwell",
    lead: `The desktop app does everything the browser version does, and two more things. It tells you about
          new messages when the window is closed. And it keeps your keys outside the page that shows the
          conversations.`,
    instalar: { macOS: "Download for macOS", Windows: "Download for Windows" },
    emBreve: "Coming soon",
    /* Only on a page that has the Linux files. Ubuntu 24.04 blocks the sandbox of an AppImage
       (`apps/client/recursos/linux/AppRun`), so the text sends Ubuntu, Debian and Mint to the .deb. */
    linux: {
      descricao: "Download Orwell for macOS, Windows or Linux, and check each file with its SHA-256 checksum.",
      lead: `On macOS and Windows, the desktop app does everything the browser version does, and two more things. It
          tells you about new messages when the window is closed. And it keeps your keys outside the page that shows
          the conversations.`,
      botao: "Download for Linux",
      paraQuem: "For Ubuntu, Debian and Mint (.deb)",
      outro: "Another system?",
      outroLigacao: "Download the AppImage file",
      abrir: "How to open the file",
      titulo: "Open Orwell on Linux",
      texto: "Both files are for 64-bit Intel and AMD computers (x86-64). On Ubuntu, Debian and Mint, take the .deb file. On other systems, take the AppImage.",
      appimage: ["AppImage", "recommended on other systems"],
      deb: [".deb", "for Ubuntu, Debian and Mint"],
      passosAppImage: [
        ["Download the AppImage file."],
        ["Open the terminal in the folder where the file is. Make the file executable:", (f) => `chmod +x ${f}`],
        ["Open Orwell:", (f) => `./${f}`],
      ],
      passosDeb: [
        ["Download the .deb file."],
        ["Open the terminal in the folder where the file is. Install Orwell:", (f) => `sudo apt install ./${f}`],
        ["Open Orwell from the applications menu."],
      ],
      nota: "The AppImage updates itself. With the .deb file, Orwell tells you when there is a new version, and you download and install it. On Linux, when you share your screen, the others do not hear the sound of your computer.",
      somaMac: "macOS",
      soma: ["Linux", "In the terminal, in the folder where the file is:", "sha256sum FILE-NAME"],
    },
    movel: {
      sistema: "Android and iOS",
      meta: `In the phone browser, added to the Home screen. There is no app in the
            stores.`,
      /* One line per platform with the key step (1.4.11); the full steps are below, in `#phone`. */
      iphone: "iPhone: Safari › orwell.pt/app/ › Share › Add to Home Screen.",
      android: "Android: Chrome › orwell.pt/app/ › menu › Install app.",
      passos: "See the full steps",
    },
    /* The phone install steps (moved from the homepage, 09/12/2026). Labels as Safari, Chrome and the app say them. */
    telefone: {
      titulo: "Put Orwell on your phone",
      lead: "There is no app in the app stores. You add the web app to your Home Screen, and it opens in its own window.",
      teu: "Your phone",
      ios: ["iPhone and iPad", "in Safari"],
      android: ["Android", "in Chrome"],
      passosIos: [
        "Open Safari and go to orwell.pt/app/. Use this address, not the homepage.",
        'Tap "Share".',
        'Tap "Add to Home Screen", then "Add".',
        "Open Orwell from the new icon.",
        "Sign in with your other device.",
        'To get notifications, tap "Turn on" on the notifications card. This needs iOS 16.4 or later.',
      ],
      passosAndroid: [
        "Open Chrome and go to orwell.pt/app/.",
        "Tap the menu: the three dots next to the address bar.",
        'Tap "Install app" or "Add to Home screen".',
        "Open Orwell from the icon and sign in.",
      ],
      abrir: "Open orwell.pt/app/",
      nota: "On an iPhone, notifications only work in the app on the Home Screen.",
    },
    browser: {
      sistema: "Browser",
      meta: "nothing to install",
      abrir: "Open in the browser",
      nota: "There is no file to check. The app comes from this same server, with its certificate.",
    },
    aviso: {
      titulo: "Your system will not trust these files, and that is normal",
      paragrafos: [
        `These files <strong>are not signed with a commercial certificate</strong>. That signature means
              paying two companies every year to distribute our own code.`,
        `<strong>On macOS:</strong> the system refuses to open the app the first time. Go to System Settings,
              Privacy &amp; Security, and choose to open it anyway.`,
        `<strong>On Windows:</strong> a blue SmartScreen screen appears. Choose "More info" and then
              "Run anyway".`,
      ],
    },
    confirmar: {
      titulo: "Check that the file really came from here",
      texto: `Because we do not have that signature, we publish the <span class="mono">SHA-256</span> checksum
          of each file, calculated when we publish it. The checksum that your computer calculates must be the
          same as the one under the download button, character by character. If it is not, do not install.`,
      passos: [
        ["macOS and Linux", "In the terminal, in the folder where the file is:", "shasum -a 256 FILE-NAME"],
        ["Windows", "In PowerShell:", "Get-FileHash FILE-NAME -Algorithm SHA256"],
      ],
      depois: [
        "Then",
        `Compare it with the checksum under the download button. If they are the same, install. If they are different,
            delete the file and write to us.`,
      ],
      noutroSitio: (somas) => `This page and the files come from the same server. To check them against another place, use
            <a href="${somas}" target="_blank" rel="noopener noreferrer">the checksums of this version on GitHub</a>. A
            published version cannot be changed there.`,
    },
    versao: (curta, nome) => `Orwell ${curta} "${nome}"`,
    rodape: [
      ["/", "Home"],
      [CAMINHOS.en, "Download"],
      ["/privacy.html", "Privacy"],
      ["/terms.html", "Terms"],
      ["/ambassadors.html", "Ambassadors"],
    ],
    apoiar: "Support",
    codigoFonte: "Source code",
    terceiros: "Third-party notices",
    nota: `This page runs a single script, from this origin, to put the file for your system first. It sets no
        cookies and asked nothing of any server but this one. Made in Portugal.`,
  },
  pt: {
    lang: "pt-PT",
    locale: ["pt_PT", "en_GB"],
    rotuloLinguas: "Língua",
    titulo: "Orwell · Descarregar",
    descricao: "Descarrega o Orwell para macOS ou Windows, e confirma cada ficheiro com a sua soma SHA-256.",
    inicio: "/pt/",
    entrar: "Entrar",
    apoiar: "Apoia-nos",
    selo: "Versão",
    h1: "Descarregar o Orwell",
    lead: `A aplicação para computador faz tudo o que a versão do browser faz, e mais duas coisas. Avisa-te de
          mensagens novas com a janela fechada. E guarda as tuas chaves fora da página que mostra as conversas.`,
    instalar: { macOS: "Descarregar para macOS", Windows: "Descarregar para Windows" },
    emBreve: "Em breve",
    linux: {
      descricao: "Descarrega o Orwell para macOS, Windows ou Linux, e confirma cada ficheiro com a sua soma SHA-256.",
      lead: `No macOS e no Windows, a aplicação para computador faz tudo o que a versão do browser faz, e mais duas
          coisas. Avisa-te de mensagens novas com a janela fechada. E guarda as tuas chaves fora da página que mostra
          as conversas.`,
      botao: "Descarregar para Linux",
      paraQuem: "Para Ubuntu, Debian e Mint (.deb)",
      outro: "Outro sistema?",
      outroLigacao: "Descarregar o ficheiro AppImage",
      abrir: "Como abrir o ficheiro",
      titulo: "Abre o Orwell no Linux",
      texto: "Os dois ficheiros são para computadores Intel e AMD de 64 bits (x86-64). No Ubuntu, no Debian e no Mint, usa o ficheiro .deb. Nos outros sistemas, usa o AppImage.",
      appimage: ["AppImage", "recomendado nos outros sistemas"],
      deb: [".deb", "para Ubuntu, Debian e Mint"],
      passosAppImage: [
        ["Descarrega o ficheiro AppImage."],
        ["Abre o terminal na pasta onde o ficheiro está. Torna o ficheiro executável:", (f) => `chmod +x ${f}`],
        ["Abre o Orwell:", (f) => `./${f}`],
      ],
      passosDeb: [
        ["Descarrega o ficheiro .deb."],
        ["Abre o terminal na pasta onde o ficheiro está. Instala o Orwell:", (f) => `sudo apt install ./${f}`],
        ["Abre o Orwell a partir do menu das aplicações."],
      ],
      nota: "O AppImage actualiza-se sozinho. Com o ficheiro .deb, o Orwell avisa quando há uma versão nova, e tu descarregas e instalas. No Linux, quando partilhas o ecrã, os outros não ouvem o som do teu computador.",
      somaMac: "macOS",
      soma: ["Linux", "No terminal, na pasta onde o ficheiro está:", "sha256sum NOME-DO-FICHEIRO"],
    },
    movel: {
      sistema: "Android e iOS",
      meta: `Pelo browser do telemóvel, posta no ecrã principal. Não há aplicação nas
            lojas.`,
      iphone: "iPhone: Safari › orwell.pt/app/ › Partilhar › Adicionar ao ecrã principal.",
      android: "Android: Chrome › orwell.pt/app/ › menu › Instalar aplicação.",
      passos: "Ver todos os passos",
    },
    telefone: {
      titulo: "Põe o Orwell no telemóvel",
      lead: "Não há app nas lojas. Juntas a app web ao ecrã principal, e ela abre numa janela própria.",
      teu: "O teu telemóvel",
      ios: ["iPhone e iPad", "no Safari"],
      android: ["Android", "no Chrome"],
      passosIos: [
        "Abre o Safari e vai a orwell.pt/app/. Usa este endereço, e não a página inicial.",
        'Toca em "Partilhar".',
        'Toca em "Adicionar ao ecrã principal" e depois em "Adicionar".',
        "Abre o Orwell a partir do ícone novo.",
        "Entra com o teu outro aparelho.",
        'Para teres avisos, toca em "Ligar" no cartão dos avisos. Precisa do iOS 16.4 ou mais recente.',
      ],
      passosAndroid: [
        "Abre o Chrome e vai a orwell.pt/app/.",
        "Toca no menu: os três pontos ao lado da barra de endereço.",
        'Toca em "Instalar app" ou "Adicionar ao ecrã principal".',
        "Abre o Orwell a partir do ícone e entra.",
      ],
      abrir: "Abrir orwell.pt/app/",
      nota: "Num iPhone, os avisos só funcionam na app do ecrã principal.",
    },
    browser: {
      sistema: "Browser",
      meta: "sem instalares nada",
      abrir: "Abrir no browser",
      nota: "Não há ficheiro para confirmar. A aplicação vem deste mesmo servidor, com o certificado dele.",
    },
    aviso: {
      titulo: "O teu sistema vai desconfiar, e isso é normal",
      paragrafos: [
        `Estes ficheiros <strong>não têm assinatura com certificado comercial</strong>. Essa assinatura obriga
              a pagar todos os anos a duas empresas para distribuirmos o nosso próprio código.`,
        `<strong>No macOS:</strong> o sistema recusa a primeira abertura. Vai a Definições do Sistema,
              Privacidade e Segurança, e escolhe abrir mesmo assim.`,
        `<strong>No Windows:</strong> aparece um ecrã azul do SmartScreen. Escolhe "Mais informações" e depois
              "Executar mesmo assim".`,
      ],
    },
    confirmar: {
      titulo: "Confirma que o ficheiro veio mesmo daqui",
      texto: `Como não temos a assinatura, publicamos a soma <span class="mono">SHA-256</span> de cada ficheiro,
          calculada quando o publicamos. A soma que o teu computador calcular tem de ser igual à que está por baixo do
          botão, carácter a carácter. Se as somas não forem iguais, não instales.`,
      passos: [
        ["macOS e Linux", "No terminal, na pasta onde o ficheiro está:", "shasum -a 256 NOME-DO-FICHEIRO"],
        ["Windows", "No PowerShell:", "Get-FileHash NOME-DO-FICHEIRO -Algorithm SHA256"],
      ],
      depois: [
        "E depois",
        `Compara com a soma que está por baixo do botão. Se forem iguais, instala. Se forem diferentes, apaga o ficheiro e
            escreve-nos.`,
      ],
      noutroSitio: (somas) => `Esta página e os ficheiros vêm do mesmo servidor. Para os conferires com outro sítio, usa
            <a href="${somas}" target="_blank" rel="noopener noreferrer">as somas desta versão no GitHub</a>. Lá, uma
            versão publicada não se pode alterar.`,
    },
    versao: (curta, nome) => `Orwell ${curta} "${nome}"`,
    rodape: [
      ["/pt/", "Início"],
      [CAMINHOS.pt, "Descarregar"],
      ["/pt/privacidade.html", "Privacidade"],
      ["/pt/termos.html", "Termos"],
      ["/pt/embaixadores.html", "Embaixadores"],
    ],
    apoiar: "Apoiar",
    codigoFonte: "Código-fonte",
    terceiros: "Avisos de terceiros",
    nota: `Esta página corre um só guião, desta origem, para pôr primeiro o ficheiro do teu sistema. Não põe
        cookies e não pediu nada a servidor nenhum além deste. Feita em Portugal.`,
  },
}

/** The "EN · PT" selector, same as the other pages: the page language gets
 *  `aria-current`, the other gets its `lang`. Footer only, like all pages
 *  now. */
function selector(lingua, rotulo) {
  const en =
    lingua === "en"
      ? `<a href="${CAMINHOS.en}" hreflang="en" aria-current="page">EN</a>`
      : `<a href="${CAMINHOS.en}" hreflang="en" lang="en">EN</a>`
  const pt =
    lingua === "pt"
      ? `<a href="${CAMINHOS.pt}" hreflang="pt" aria-current="page">PT</a>`
      : `<a href="${CAMINHOS.pt}" hreflang="pt" lang="pt">PT</a>`
  return `<nav class="linguas" aria-label="${rotulo}">
        ${en}
        <span aria-hidden="true">·</span>
        ${pt}
      </nav>`
}

/** The sums of a version in its GitHub release (`publicar-instaladores.mjs` puts them there, and a published release is immutable). */
export const somasNoGitHub = (versao) => `https://github.com/magnuslab-sudo/orwell/releases/download/v${versao}/somas-sha256.txt`

/**
 * The whole page, in one language.
 *
 * In the "02 Editorial" direction of the front page (before this, the
 * downloads page had a different style from the rest of the site). Same header, same typeface, thin lines and nothing in cards: the
 * `<body class="editorial">` triggers the rules in `src/estilo.css`.
 *
 * @param {"en" | "pt"} lingua
 * @param {{
 *   versao: string,
 *   versaoCurta: string,
 *   nomeDaVersao: string,
 *   folha: string,
 *   guiao: string,
 *   folhaDoTelefone?: string,
 *   simbolos: string,
 *   ficheiros: { nome: string, sistema: string, formato?: string, bytes: number, soma: string }[],
 * }} dados
 */
export function paginaDeTransferencias(lingua, { versao, versaoCurta, nomeDaVersao, folha, guiao, folhaDoTelefone, simbolos, ficheiros }) {
  const t = TEXTOS[lingua]
  if (!t) throw new Error(`Língua desconhecida: ${lingua}`)
  if (!guiao) throw new Error("Falta o guião do site (o `sistema-*.js` de apps/site/dist/assets).")

  /*
    One button per installer, and below it the version, size, filename and
    checksum.
    
    The button is a wide line, with the OS and the arrow, like the questions on
    the front page: large, and no box. The text says the OS ("Download for Windows"),
    like the hero. The `instalador-<sistema>` class is what the stylesheet uses
    to put first the one for the visitor's OS (`:root[data-sistema]`, written by
    `src/sistema.ts`). Without the script it stays in the order of `ficheiros`.
    */
  const meta = (f) => `            <p class="instalador-meta">${t.selo} ${versao} · ${tamanhoHumano(f.bytes)} · <span class="mono">${f.nome}</span></p>
            <code class="descarga-soma">
              <span class="descarga-rotulo">SHA-256</span>${f.soma}</code>`
  const linhas = ficheiros
    .filter((f) => f.sistema !== "Linux")
    .map((f) => {
      const rotulo = t.instalar[f.sistema]
      if (!rotulo) throw new Error(`Sistema sem botão: ${f.sistema}`)
      return `          <li class="instalador instalador-${f.sistema.toLowerCase()}">
            <a class="botao botao-forte botao-instalador" href="${CAMINHOS.en}${f.nome}">${rotulo} <span aria-hidden="true">→</span></a>
${meta(f)}
          </li>`
    })
    .join("\n")

  /*
    Linux, last. A version without Linux files says "Coming soon": no file, no link, no checksum,
    as on the front page (12/2026). A version with them has one button, the .deb, and below
    it the AppImage for the other systems (founder, 29/12/2026: Ubuntu 24.04 blocks an AppImage). Both files or none: a link to a file that is not
    there is worse than no link.
    Existing classes, and the two new ones in `telefone.css`, so `estilo-<hash>.css` keeps its
    name (the pages already served load it by name).
    */
  const doLinux = ficheiros.filter((f) => f.sistema === "Linux")
  const appImage = doLinux.find((f) => f.formato === "AppImage")
  const deb = doLinux.find((f) => f.formato === "deb")
  if (doLinux.length > 0 && (doLinux.length !== 2 || !appImage || !deb)) {
    throw new Error("Linux: a página precisa do AppImage e do .deb, os dois, ou de nenhum.")
  }
  const temLinux = doLinux.length > 0
  const linux = temLinux
    ? `          <li class="instalador instalador-linux">
            <a class="botao botao-forte botao-instalador" href="${CAMINHOS.en}${deb.nome}">${t.linux.botao} <span aria-hidden="true">→</span></a>
            <p class="instalador-ajuda">${t.linux.paraQuem}</p>
${meta(deb)}
            <p class="instalador-outro">${t.linux.outro} <a href="${CAMINHOS.en}${appImage.nome}">${t.linux.outroLigacao}</a></p>
${meta(appImage)}
            <p class="instalador-ajuda"><a href="#linux">${t.linux.abrir} <span aria-hidden="true">→</span></a></p>
          </li>`
    : `          <li class="instalador instalador-linux instalador-em-breve" aria-disabled="true">
            <span class="botao-instalador" aria-disabled="true">Linux</span>
            <p class="instalador-meta">${t.emBreve}</p>
          </li>`

  /* How to open each Linux file, with the lines of the phone steps (`src/telefone.css`). */
  const passosLinux = (id, [nome, onde], lista, f) => `          <article class="telefone-sistema" aria-labelledby="linux-${id}-h">
            <h3 id="linux-${id}-h">${nome} <span class="caminho-meta">${onde}</span></h3>
            <ol class="telefone-passos">
${lista.map(([texto, comando]) => `              <li>${texto}${comando ? ` <code class="descarga-soma">${comando(f.nome)}</code>` : ""}</li>`).join("\n")}
            </ol>
          </article>`
  const seccaoLinux = temLinux
    ? `      <section class="seccao telefone" id="linux" aria-labelledby="linux-h">
        <h2 id="linux-h">${t.linux.titulo}</h2>
        <p class="seccao-texto">${t.linux.texto}</p>
        <div class="telefone-sistemas">
${passosLinux("deb", t.linux.deb, t.linux.passosDeb, deb)}
${passosLinux("appimage", t.linux.appimage, t.linux.passosAppImage, appImage)}
        </div>
        <p class="telefone-nota">${t.linux.nota}</p>
      </section>

`
    : ""

  /*
    Two file-less paths: mobile and browser. Android and iOS labeled as they are,
    the browser app on the home screen, no store. One line per platform with its key
    step; the full steps are this page's section `#phone` (09/12/2026: they moved here
    from the homepage).
    */
  const caminhos = `        <ul class="caminhos">
          <li>
            <h3>${t.movel.sistema}</h3>
            <p>${t.movel.meta}</p>
            <p class="caminho-passo">${t.movel.iphone}</p>
            <p class="caminho-passo">${t.movel.android}</p>
            <p class="caminho-ligacao"><a href="#phone">${t.movel.passos} <span aria-hidden="true">→</span></a></p>
          </li>
          <li>
            <h3>${t.browser.sistema} <span class="caminho-meta">${t.browser.meta}</span></h3>
            <p>${t.browser.nota}</p>
            <p class="caminho-ligacao"><a href="/app/">${t.browser.abrir} <span aria-hidden="true">→</span></a></p>
          </li>
        </ul>`

  /*
    The phone install steps (09/12/2026, from the homepage): one ordered list per system,
    iPhone first. The page's one script (`src/telefone.ts`) writes `data-telefone` on <html>,
    and `src/telefone.css` then puts that phone's steps first and shows "Your phone" on them.
    Without the script, both lists in this order. The address is in bold, as the person types it.
    */
  const lista = (id, [nome, onde], passos) => `          <article class="telefone-sistema" id="telefone-${id}" aria-labelledby="telefone-${id}-h">
            <p class="telefone-teu">${t.telefone.teu}</p>
            <h3 id="telefone-${id}-h">${nome} <span class="caminho-meta">${onde}</span></h3>
            <ol class="telefone-passos" id="passos-${id}">
${passos.map((p) => `              <li>${p.replace("orwell.pt/app/", '<b class="mono">orwell.pt/app/</b>')}</li>`).join("\n")}
            </ol>
          </article>`
  const telefone = `      <section class="seccao telefone" id="phone" aria-labelledby="phone-h">
        <h2 id="phone-h">${t.telefone.titulo}</h2>
        <p class="seccao-texto">${t.telefone.lead}</p>
        <div class="telefone-sistemas">
${lista("ios", t.telefone.ios, t.telefone.passosIos)}
${lista("android", t.telefone.android, t.telefone.passosAndroid)}
        </div>
        <p class="telefone-abrir"><a class="botao botao-forte telefone-botao" href="/app/">${t.telefone.abrir}</a></p>
        <p class="telefone-nota">${t.telefone.nota}</p>
      </section>`

  /* The steps of the sum, in lines without numbers: the system on the left,
     the command on the right. */
  const [passoMac, ...outrosPassos] = t.confirmar.passos
  const passosDaSoma = temLinux ? [[t.linux.somaMac, ...passoMac.slice(1)], ...outrosPassos, t.linux.soma] : t.confirmar.passos
  const passos = passosDaSoma
    .map(
      ([titulo, texto, comando]) => `          <li>
            <h3>${titulo}</h3>
            <div>
              <p>${texto}</p>
              <code class="descarga-soma">${comando}</code>
            </div>
          </li>`,
    )
    .join("\n")

  const rodape = t.rodape.map(([href, nome]) => `        <a href="${href}">${nome}</a>`).join("\n")

  return `<!doctype html>
<html lang="${t.lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    />
    <title>${t.titulo}</title>
    <meta name="description" content="${temLinux ? t.linux.descricao : t.descricao}" />
    <link rel="icon" href="/marca.04656517.svg" type="image/svg+xml" />
    <link rel="canonical" href="https://orwell.pt${CAMINHOS[lingua]}" />
    <link rel="alternate" hreflang="en" href="https://orwell.pt${CAMINHOS.en}" />
    <link rel="alternate" hreflang="pt" href="https://orwell.pt${CAMINHOS.pt}" />
    <link rel="alternate" hreflang="x-default" href="https://orwell.pt${CAMINHOS.en}" />
    <meta property="og:locale" content="${t.locale[0]}" />
    <meta property="og:locale:alternate" content="${t.locale[1]}" />
    <link rel="stylesheet" href="/assets/${folha}" />${folhaDoTelefone ? `\n    <link rel="stylesheet" href="/assets/${folhaDoTelefone}" />` : ""}
    <script type="module" src="/assets/${guiao}"></script>
  </head>
  <body class="editorial">
    <!-- Escrito por scripts/pagina-de-transferencias.mjs. Editar lá, não aqui. -->
    <svg class="desenhos" aria-hidden="true">
      <defs>
        ${simbolos}
      </defs>
    </svg>

    <!-- O MESMO topo das outras páginas: a marca, o "Apoia-nos" e o "Entrar". -->
    <header class="topo">
      <a class="marca" href="${t.inicio}">
        <svg class="marca-desenho" aria-hidden="true"><use href="#i-marca" /></svg>
        <span>Orwell</span>
      </a>
      <a class="topo-apoio" href="https://ko-fi.com/orwell_eu" target="_blank" rel="noopener noreferrer">${t.apoiar}</a>
      <a class="topo-entrar" href="/app/">${t.entrar}</a>
    </header>

    <main>
      <section class="cabeca">
        <p class="etiqueta">${t.selo} ${versao}</p>
        <h1>${t.h1}</h1>
        <p class="cabeca-lead">
          ${temLinux ? t.linux.lead : t.lead}
        </p>
      </section>

      <section class="seccao transferir">
        <ul class="instaladores">
${linhas}
${linux}
        </ul>

${caminhos}

        <div class="aviso">
          <h2>${t.aviso.titulo}</h2>
${t.aviso.paragrafos.map((p) => `          <p>\n            ${p}\n          </p>`).join("\n")}
        </div>
      </section>

${seccaoLinux}${telefone}

      <section class="seccao confirmar">
        <h2>${t.confirmar.titulo}</h2>
        <p class="seccao-texto">
          ${t.confirmar.texto}
        </p>
        <ul class="confirmar-passos">
${passos}
          <li>
            <h3>${t.confirmar.depois[0]}</h3>
            <div>
              <p>${t.confirmar.depois[1]}</p>
              <p>${t.confirmar.noutroSitio(somasNoGitHub(versao))}</p>
            </div>
          </li>
        </ul>
      </section>
    </main>

    <footer class="rodape">
      <!-- O MESMO rodapé das outras páginas, na língua desta. -->
      <div class="rodape-marca">
        <svg class="marca-desenho" aria-hidden="true"><use href="#i-marca" /></svg>
        <span>${t.versao(versaoCurta, nomeDaVersao)}</span>
      </div>
      <nav class="rodape-links">
${rodape}
        <a href="https://ko-fi.com/orwell_eu" target="_blank" rel="noopener noreferrer">${t.apoiar}</a>
        <a href="mailto:orwell.eu@proton.me">orwell.eu@proton.me</a>
      </nav>
      ${selector(lingua, t.rotuloLinguas)}
      <p class="rodape-nota">
        ${t.nota}
      </p>
      <p class="rodape-nota"><a href="https://github.com/magnuslab-sudo/orwell" target="_blank" rel="noopener noreferrer">${t.codigoFonte}</a></p>
      <p class="rodape-nota"><a href="/terceiros.txt">${t.terceiros}</a></p>
    </footer>
  </body>
</html>
`
}
