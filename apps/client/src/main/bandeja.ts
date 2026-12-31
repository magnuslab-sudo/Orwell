import { app, Menu, nativeImage, Notification, Tray, type BrowserWindow } from "electron"
import { ICONE_CLARO_16, ICONE_CLARO_32, ICONE_ESCURO_16, ICONE_ESCURO_32, ICONE_LINUX_32 } from "./icone.js"
import { AvisosAbertos, entregaDoAviso, type Aviso, type Recusa } from "./aviso.js"
import { type LinguaDoAnfitriao, textosDoAnfitriao } from "./lingua-do-anfitriao.js"
import { type LinuxPlaces, setStartsWithTheSystem, startsWithTheSystem } from "./linux-integration.js"
import { ensureTrayIcon, readTrayState, systemRunner } from "./linux-tray.js"

export { sanearAviso, type Aviso, type Recusa } from "./aviso.js"

/**
 * The app in the system tray and the notices it sends.
 *
 * This exists to answer "notifications with the app closed" without paying the
 * usual price. The usual price is browser push: a third-party delivery service
 * learns what time someone writes to you, without knowing who wrote or what,  * conversation metadata handed to a third party, which is precisely what this
 * app exists not to do.
 *
 * On a desktop that price does not have to be paid. Closing the window hides
 * it and the process stays alive and connected, decrypting here inside as
 * always; the notice that shows on screen is from the local OS. No one gets in
 * the middle.
 *
 * What this module does NOT do, and must not start to do: decide what deserves
 * a notice. That rule is one and lives in `packages/ui/src/lib/notifications.ts`,
 * next to the bell inside the app. Here we only show what was already decided
 * there, two rules deciding the same thing always drift apart, and the day
 * they drift is the day a mention stops alerting.
 */

export interface Bandeja {
  /** Shows a notice. Returns the reason for refusal, or `null` if it appeared. */
  avisar: (aviso: Aviso) => Recusa
  /** Close notices still shown, by id: their conversation was read (1.4.14). Counted ones leave the badge. */
  fecharAvisos: (ids: readonly string[]) => void
  /** Brings the window back to the foreground, regardless of where the request came from. */
  revelar: () => void
  /** The vault closed: the count dies with it. */
  aoTrancar: () => void
  /** The app's language changed: the menu and the tooltip follow it. */
  redesenhar: () => void
  /** Can the person see the icon? Always yes outside Linux. See `linux-tray.ts`. */
  visivel: () => Promise<boolean>
  destruir: () => void
}

/**
 * The log, under the same flag as the rest of the main process.
 *
 * Never includes the notice body: a diagnostic log that copies decrypted
 * messages to stderr is a leak with another name. Only what happened and why,  * which is precisely what you need to know when a notice does not appear.
 */
const rasto = (linha: string): void => {
  if (process.env.ENCLAVE_TRACE) process.stderr.write(`[bandeja] ${linha}\n`)
}

function imagemDoIcone(): Electron.NativeImage {
  if (process.platform === "linux") return nativeImage.createFromDataURL(`data:image/png;base64,${ICONE_LINUX_32}`)
  // Outside macOS there is no template image, and the tray is usually dark.
  const molde = process.platform === "darwin"
  const imagem = nativeImage.createFromDataURL(`data:image/png;base64,${molde ? ICONE_ESCURO_16 : ICONE_CLARO_16}`)
  imagem.addRepresentation({
    scaleFactor: 2,
    dataURL: `data:image/png;base64,${molde ? ICONE_ESCURO_32 : ICONE_CLARO_32}`,
  })
  if (molde) imagem.setTemplateImage(true)
  return imagem
}

/**
 * Autostart: Electron controls it on macOS and Windows. On Linux it is a file
 * of ours (`linux-integration.ts`), and only for the packaged app: a
 * development run has no program to start at login.
 */
const ARRANQUE_GOVERNAVEL = process.platform === "darwin" || process.platform === "win32" || (process.platform === "linux" && app.isPackaged)

/** Where this app and this person live, for the files on Linux. */
export const lugaresNoLinux = (): LinuxPlaces => ({ env: process.env, home: app.getPath("home"), execPath: process.execPath })

function arrancaComOSistema(): boolean {
  if (!ARRANQUE_GOVERNAVEL) return false
  if (process.platform === "linux") return startsWithTheSystem(lugaresNoLinux())
  return app.getLoginItemSettings().openAtLogin
}

export interface OpcoesDaBandeja {
  janela: BrowserWindow
  /**
   * The vault is open.
   *
   * A notice with the vault closed would be a contradiction: when closed there
   * are no keys, and without keys there is nothing decrypted to say. An app
   * that stayed in the tray decrypting with the vault closed would be the
   * failure, not the feature.
   */
  cofreAberto: () => boolean
  /** Quit for real. Closing the window is not this, see `index.ts`. */
  sair: () => void
  /** The app's language, read at each draw: it can change while the app runs. */
  lingua: () => LinguaDoAnfitriao
}

export function montarBandeja({ janela, cofreAberto, sair, lingua }: OpcoesDaBandeja): Bandeja {
  let tray = new Tray(imagemDoIcone())
  let porLer = 0

  const revelar = (): void => {
    if (janela.isMinimized()) janela.restore()
    janela.show()
    janela.focus()
    // On macOS the window can be brought back with the app still in the background,
    // and then it appears behind what was in front.
    if (process.platform === "darwin") app.focus({ steal: true })
  }

  const desenhar = (): void => {
    const texto = textosDoAnfitriao(lingua()).bandeja
    tray.setToolTip(porLer > 0 ? texto.porLer(porLer) : "Orwell")
    // The dock badge follows the same count, and so the same silence: with
    // "Show content" off, `porLer` never goes up.
    app.setBadgeCount(porLer)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: texto.abrir, click: revelar },
        { type: "separator" },
        ...(ARRANQUE_GOVERNAVEL
          ? ([
              {
                label: texto.arrancarComOSistema,
                type: "checkbox",
                checked: arrancaComOSistema(),
                click: (item) => {
                  // Offered, never forced: born off and turns off here itself. `openAsHidden`
                  // is what makes the whole promise, start with the system and stay in the
                  // tray, not open a window on top of what someone was doing when they turned
                  // on the computer.
                  if (process.platform === "linux") setStartsWithTheSystem(lugaresNoLinux(), item.checked)
                  else app.setLoginItemSettings({ openAtLogin: item.checked, openAsHidden: true })
                  desenhar()
                },
              },
              { type: "separator" },
            ] satisfies Electron.MenuItemConstructorOptions[])
          : []),
        { label: texto.sair, click: sair },
      ]),
    )
  }

  /** The notices still shown, by id (1.4.14): a read conversation closes them. */
  const abertos = new AvisosAbertos()

  const limparContagem = (): void => {
    if (porLer === 0) return
    porLer = 0
    desenhar()
  }

  /**
   * The window is open and in the foreground.
   *
   * This question is answered here, not on screen, because on screen the
   * answer is false: measured, a hidden window still tells its document it is
   * visible and has focus. This process is what hides it, and it is what
   * knows.
   */
  const aFrente = (): boolean => !janela.isDestroyed() && janela.isVisible() && janela.isFocused()

  const anunciarEstado = (): void => {
    if (janela.isDestroyed()) return
    janela.webContents.send("event:window-state", { inFront: aFrente() })
  }

  // Viewing the window is having read what the count announced.
  janela.on("show", limparContagem)
  janela.on("focus", limparContagem)

  janela.on("show", anunciarEstado)
  janela.on("hide", anunciarEstado)
  janela.on("focus", anunciarEstado)
  janela.on("blur", anunciarEstado)
  janela.on("minimize", anunciarEstado)
  janela.on("restore", anunciarEstado)
  // And once on arrival: the screen is born after this setup, and without it
  // would be waiting for the first hide to know where it is.
  janela.webContents.on("did-finish-load", anunciarEstado)

  // A click on the icon opens the app. It is the gesture everyone tries first,
  // and on Windows and Linux the menu is already on the right button.
  tray.on("click", revelar)

  desenhar()

  return {
    avisar: (aviso) => {
      const { recusa, contar } = entregaDoAviso({
        cofreAberto: cofreAberto(),
        suportado: Notification.isSupported(),
        aFrente: aFrente(),
        contavel: aviso.countable,
      })
      if (recusa) {
        rasto(`recusado ${aviso.id}: ${recusa}`)
        return recusa
      }
      const notificacao = new Notification({
        title: aviso.title,
        body: aviso.body,
        // Silent by design: the app already has its own sounds, and that is where
        // "Busy", volume, and mute live. Two sounds for the same event is the sign of
        // two rules each playing their own thing.
        silent: true,
        // The avatar of who the notice is about (the friend who came online). It comes
        // sanitized: just an embedded small image (`aviso.ts`).
        ...(aviso.icon ? { icon: nativeImage.createFromDataURL(aviso.icon) } : {}),
      })
      /**
       * "Asking" and "showing" are different things, and the difference costs
       * hours.
       *
       * With notifications denied to the app, `show()` returns without error
       * and nothing ever appears, the symptom is indistinguishable from a bug
       * on our side. In development it is the NORMAL case on macOS: the
       * unpackaged Electron binary has no permission, and the system responds
       * `UNErrorDomain error 1`. Packaged and signed, the app asks once and
       * then shows. It gets written to the log so no one has to guess which
       * side the problem is on.
       */
      notificacao.on("show", () => rasto(`o sistema desenhou ${aviso.id}`))
      notificacao.on("failed", (_evento, erro) => rasto(`o sistema recusou desenhar ${aviso.id}: ${erro}`))
      // Dismissed by the person, or closed by us: nothing more to close.
      notificacao.on("close", () => abertos.esquecer(aviso.id))
      notificacao.on("click", () => {
        abertos.esquecer(aviso.id)
        revelar()
        // The interface knows what to open: here we only say which notice was clicked,
        // and the destination comes from the channel like any other click.
        janela.webContents.send("event:notice-open", { id: aviso.id, channel: aviso.channel })
      })
      notificacao.show()
      // The friend came online notice closes itself (2 s): it is presence, and does
      // not wait for the person to dismiss it.
      if (aviso.expiraEmMs) setTimeout(() => notificacao.close(), aviso.expiraEmMs)
      abertos.registar(aviso.id, contar, () => notificacao.close())
      if (contar) {
        porLer += 1
        desenhar()
      }
      rasto(`mostrado ${aviso.id} (contado=${aviso.countable}, porLer=${porLer})`)
      return null
    },
    fecharAvisos: (ids) => {
      const contados = abertos.fechar(ids)
      rasto(`fechados por lidos: ${ids.length} pedidos, ${contados} contados`)
      if (contados > 0 && porLer > 0) {
        porLer = Math.max(0, porLer - contados)
        desenhar()
      }
    },
    revelar,
    aoTrancar: limparContagem,
    redesenhar: desenhar,
    visivel: async () => {
      if (process.platform !== "linux") return true
      return ensureTrayIcon({
        read: () => readTrayState(process.pid, systemRunner(process.env)),
        recreate: () => {
          rasto("the tray came after the app: new icon")
          tray.destroy()
          tray = new Tray(imagemDoIcone())
          tray.on("click", revelar)
          desenhar()
        },
      })
    },
    destruir: () => {
      tray.destroy()
    },
  }
}
