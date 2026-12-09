// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { criarCaixaDeLigacoes, ESQUEMA_DA_APP, lerLigacaoDoSistema, ligacaoNosArgumentos } from "./ligacao-do-sistema.js"

/**
 * An invite link opened OUTSIDE the installed app (1.4.11): the system hands it to Orwell.
 *
 * The web page at `/app/l/...` offers "Open in the Orwell app", an `orwell://` link. The
 * system starts the app with it (Windows and Linux: in `argv`; a running app gets it in
 * `second-instance`) or sends `open-url` (macOS). The main process turns it into the https
 * form and passes it to the window, which joins. The secret is in the fragment: nothing here
 * writes it anywhere.
 */

const LIGACAO = "https://casa.pt/app/l/%21lagar%3Acasa.pt#AAAAAAAAAAAAAAAAAAAAAA.BBBB"

describe("lerLigacaoDoSistema", () => {
  it("the custom scheme becomes the https form, host, path and fragment unchanged", () => {
    expect(ESQUEMA_DA_APP).toBe("orwell")
    expect(lerLigacaoDoSistema(LIGACAO.replace("https:", "orwell:"))).toBe(LIGACAO)
  })

  it("the https form passes as it is", () => {
    expect(lerLigacaoDoSistema(LIGACAO)).toBe(LIGACAO)
  })

  it("refuses everything else", () => {
    for (const texto of [
      "",
      "orwell:",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "http://casa.pt/app/l/x#y",
      "orwell://ana:segredo@casa.pt/app/l/x#y",
      "vscode://ficheiro",
      `orwell://casa.pt/${"a".repeat(3000)}`,
      "--inspect",
    ]) {
      expect(lerLigacaoDoSistema(texto), texto).toBeNull()
    }
  })
})

describe("ligacaoNosArgumentos", () => {
  it("finds the link among the switches (Windows and Linux put it in argv)", () => {
    const orwell = LIGACAO.replace("https:", "orwell:")
    expect(ligacaoNosArgumentos(["/Applications/Orwell", "--allow-file-access", orwell])).toBe(LIGACAO)
    expect(ligacaoNosArgumentos(["/Applications/Orwell", "--allow-file-access"])).toBeNull()
  })
})

describe("criarCaixaDeLigacoes", () => {
  it("before the window asks, links wait; when it asks it gets them, and later ones go straight", () => {
    const enviar = vi.fn()
    const caixa = criarCaixaDeLigacoes(enviar)
    caixa.receber(LIGACAO.replace("https:", "orwell:"))
    expect(enviar).not.toHaveBeenCalled()
    expect(caixa.tirar()).toEqual([LIGACAO])
    expect(caixa.tirar()).toEqual([])
    caixa.receber(LIGACAO)
    expect(enviar).toHaveBeenCalledExactlyOnceWith(LIGACAO)
  })

  it("a reloaded window asks again: links wait until then", () => {
    const enviar = vi.fn()
    const caixa = criarCaixaDeLigacoes(enviar)
    caixa.tirar()
    caixa.esquecerJanela()
    caixa.receber(LIGACAO)
    expect(enviar).not.toHaveBeenCalled()
    expect(caixa.tirar()).toEqual([LIGACAO])
  })

  it("ignores what is not a link, and keeps at most four waiting", () => {
    const enviar = vi.fn()
    const caixa = criarCaixaDeLigacoes(enviar)
    caixa.receber("file:///etc/passwd")
    for (let i = 0; i < 6; i++) caixa.receber(LIGACAO.replace("lagar", `lagar${i}`))
    const tiradas = caixa.tirar()
    expect(tiradas).toHaveLength(4)
    expect(tiradas.at(-1)).toContain("lagar5")
  })
})

describe("the main process wiring", () => {
  const fonte = readFileSync(new URL("./index.ts", import.meta.url), "utf8")

  it("registers the scheme only in the packaged app, so a script never takes orwell:// from the installed one", () => {
    expect(fonte).toMatch(/if \(app\.isPackaged\) app\.setAsDefaultProtocolClient\(ESQUEMA_DA_APP\)/)
  })

  it("listens to open-url (macOS) before the app is ready, and hands second-instance argv to the box", () => {
    const antesDoStart = fonte.split("async function start(")[0] ?? ""
    expect(antesDoStart).toMatch(/app\.on\("open-url", \(evento, url\) => \{\s*evento\.preventDefault\(\)\s*ligacoesDoSistema\.receber\(url\)/)
    expect(fonte).toMatch(/app\.on\("second-instance", \(_evento, argv\) => \{[\s\S]{0,200}?ligacaoNosArgumentos\(argv\)/)
    expect(fonte).toMatch(/const primeira = ligacaoNosArgumentos\(process\.argv\)/)
  })

  it("answers the window's question and forgets the window on each load", () => {
    expect(fonte).toContain('tratar("invite-link:pending", () => ligacoesDoSistema.tirar())')
    expect(fonte).toMatch(/window\.webContents\.on\("did-start-loading", \(\) => ligacoesDoSistema\.esquecerJanela\(\)\)/)
  })

  it("the preload exposes explore.onLinkOpened: it subscribes, then asks for what waited", () => {
    const preload = readFileSync(new URL("../preload/index.ts", import.meta.url), "utf8")
    expect(preload).toMatch(/onLinkOpened: \(handler: \(url: string\) => void\) => \{/)
    expect(preload).toContain('subscribe("event:invite-link"')
    expect(preload).toContain('ipcRenderer.invoke("invite-link:pending")')
  })

  it("the installers declare the scheme (macOS Info.plist, Linux desktop file)", () => {
    const builder = readFileSync(new URL("../../electron-builder.yml", import.meta.url), "utf8")
    expect(builder).toMatch(/protocols:\s*\n\s*- name: Orwell\s*\n\s*schemes:\s*\n\s*- orwell/)
  })
})
