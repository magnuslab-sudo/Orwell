import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { RICH_TEXTO_MAX, type CorRica, type MarcaRica, type RichDoc, type TipoDeBloco } from "@enclave/protocol"
import { strings, traduzirErro } from "../../strings.js"
import { combinacaoDeEvento } from "../../lib/atalhosDeVoz.js"
import {
  alternarMarca,
  apagar,
  caracteres,
  caret,
  colapsada,
  definirBloco,
  definirCor,
  definirLigacao,
  estadoDaSeleccao,
  estiloNoCursor,
  inserir,
  substituirBloco,
  textoSimples,
  type Estilo,
  type Seleccao,
} from "../../lib/editorRico/modelo.js"
import { ATRIBUTO_BLOCO, blocoDe, desenhar, lerBloco, pontoDoDom, posicaoDoDom } from "../../lib/editorRico/dom.js"
import { PaletaDeCores } from "./PaletaDeCores.js"

/** How many steps undo remembers. */
const DESFAZER_MAX = 100

/** Shortcuts of the post editor. Underline is safe here: it is a structured mark, not a `_` marker. */
const ATALHOS: Readonly<Record<string, MarcaRica>> = {
  "Mod+B": "b",
  "Mod+I": "i",
  "Mod+U": "u",
  "Mod+Shift+X": "s",
}

/**
 * The post editor: a `contentEditable` region whose only source of truth is
 * the `RichDoc` (decision 3: in-house, model-first, no dependency, no
 * HTML).
 *
 * - `beforeinput` is cancelled and applied to the model; the DOM is then drawn
 *   from the model (`lib/editorRico/dom.ts`, no `innerHTML`).
 * - Paste and drop take `text/plain` only. Images in a paste go to the host.
 * - IME composition and mobile keyboards write the DOM themselves (their
 *   `beforeinput` cannot be cancelled): after `compositionend` the block is
 *   read back through the same whitelist and normalised.
 * - `document.execCommand` is never used.
 */
export function EditorRico({
  doc,
  onDoc,
  rotulo,
  onKeyDown,
  onColarFicheiros,
  maxCaracteres = RICH_TEXTO_MAX,
  editorRef,
}: {
  doc: RichDoc
  onDoc: (doc: RichDoc) => void
  /** The label and the placeholder. */
  rotulo: string
  /** Keys the editor does not use (Ctrl+Enter to publish). */
  onKeyDown?: ((evento: React.KeyboardEvent) => void) | undefined
  /** Files in a paste (images): the host takes them and answers whether it did. */
  onColarFicheiros?: ((dados: DataTransfer) => boolean) | undefined
  maxCaracteres?: number
  editorRef?: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const raizPropria = useRef<HTMLDivElement | null>(null)
  const raiz = editorRef ?? raizPropria
  /** The selection in model terms, kept up to date from `selectionchange`. */
  const sel = useRef<Seleccao>(caret({ b: 0, o: 0 }))
  /** The document last drawn, so a redraw only happens when the model changed. */
  const desenhado = useRef<RichDoc | null>(null)
  /** Marks chosen at a collapsed caret, for what is typed next. */
  const pendente = useRef<Estilo | null>(null)
  const aCompor = useRef(false)
  const historico = useRef<{ antes: { doc: RichDoc; sel: Seleccao }[]; depois: { doc: RichDoc; sel: Seleccao }[] }>({ antes: [], depois: [] })
  const docAgora = useRef(doc)
  docAgora.current = doc
  /** Re-render the toolbar when the selection moves. */
  const [, setVersao] = useState(0)
  const [paletaAberta, setPaletaAberta] = useState(false)
  const [ligacao, setLigacao] = useState<{ endereco: string; erro: string | null } | null>(null)
  const idDoContador = useId()

  // Draw the model into the DOM when it changed, and put the caret back.
  useLayoutEffect(() => {
    const el = raiz.current
    if (!el || desenhado.current === doc || aCompor.current) return
    // Was the caret in here? Then it goes back after the redraw (the old text nodes are gone).
    const antes = el.ownerDocument.getSelection()?.anchorNode ?? null
    const estavaCa = antes !== null && el.contains(antes)
    desenhado.current = doc
    desenhar(el, doc)
    if (estavaCa || el.ownerDocument.activeElement === el) porSeleccao()
  })

  const porSeleccao = useCallback((): void => {
    const el = raiz.current
    const seleccao = el?.ownerDocument.getSelection()
    if (!el || !seleccao) return
    const [an, ao] = pontoDoDom(el, sel.current.ancora)
    const [fo, fof] = pontoDoDom(el, sel.current.foco)
    try {
      seleccao.setBaseAndExtent(an, ao, fo, fof)
    } catch {
      // A point that is gone after a redraw: the next selectionchange fixes it.
    }
  }, [raiz])

  /**
   * Read the DOM selection into the model, when it is inside the editor.
   * Done on `selectionchange` AND at the start of every edit: browsers fire
   * `selectionchange` as a task, so a key pressed right after a click can come first.
   */
  const lerSeleccao = useCallback((): void => {
    const el = raiz.current
    const seleccao = el?.ownerDocument.getSelection()
    if (!el || !seleccao || !seleccao.anchorNode || !seleccao.focusNode) return
    if (!el.contains(seleccao.anchorNode) || !el.contains(seleccao.focusNode)) return
    const ancora = posicaoDoDom(el, seleccao.anchorNode, seleccao.anchorOffset)
    const foco = posicaoDoDom(el, seleccao.focusNode, seleccao.focusOffset)
    if (!ancora || !foco) return
    const antes = sel.current
    sel.current = { ancora, foco }
    if (antes.foco.b !== foco.b || antes.foco.o !== foco.o || antes.ancora.b !== ancora.b || antes.ancora.o !== ancora.o) pendente.current = null
  }, [raiz])

  // Follow the DOM selection while it is inside the editor.
  useEffect(() => {
    const el = raiz.current
    if (!el) return
    const documento = el.ownerDocument
    const mudou = (): void => {
      lerSeleccao()
      setVersao((v) => v + 1)
    }
    documento.addEventListener("selectionchange", mudou)
    return () => documento.removeEventListener("selectionchange", mudou)
  }, [raiz, lerSeleccao])

  /** Apply a change: remember the step for undo, then hand the model to the host. */
  const aplicar = useCallback(
    (novo: RichDoc, novaSel: Seleccao): void => {
      const passado = historico.current
      passado.antes.push({ doc: docAgora.current, sel: sel.current })
      if (passado.antes.length > DESFAZER_MAX) passado.antes.shift()
      passado.depois = []
      sel.current = novaSel
      desenhado.current = null
      onDoc(novo)
      setVersao((v) => v + 1)
    },
    [onDoc],
  )

  const escrever = useCallback(
    (texto: string): void => {
      const r = inserir(docAgora.current, sel.current, texto, pendente.current ?? undefined)
      aplicar(r.doc, r.sel)
    },
    [aplicar],
  )

  const marcar = (marca: MarcaRica): void => {
    if (colapsada(sel.current)) {
      // At a caret: the mark waits for what is typed next.
      const base = pendente.current ?? estiloNoCursor(docAgora.current, sel.current.foco)
      const marcas = new Set(base.m ?? [])
      if (marcas.has(marca)) marcas.delete(marca)
      else marcas.add(marca)
      pendente.current = { ...base, m: [...marcas] }
      setVersao((v) => v + 1)
      return
    }
    aplicar(alternarMarca(docAgora.current, sel.current, marca), sel.current)
  }

  const desfazer = (refazer: boolean): void => {
    const passado = historico.current
    const de = refazer ? passado.depois : passado.antes
    const para = refazer ? passado.antes : passado.depois
    const passo = de.pop()
    if (!passo) return
    para.push({ doc: docAgora.current, sel: sel.current })
    sel.current = passo.sel
    desenhado.current = null
    onDoc(passo.doc)
  }

  // `beforeinput`: every edit goes to the model. Native listener: React's synthetic one does not carry `inputType`.
  useEffect(() => {
    const el = raiz.current
    if (!el) return
    const antesDeEntrar = (evento: InputEvent): void => {
      if (evento.isComposing || evento.inputType === "insertCompositionText") return
      lerSeleccao()
      const doc = docAgora.current
      switch (evento.inputType) {
        case "insertText":
        case "insertReplacementText": {
          const texto = evento.data ?? evento.dataTransfer?.getData("text/plain") ?? ""
          evento.preventDefault()
          if (texto) escrever(texto)
          return
        }
        case "insertParagraph":
        case "insertLineBreak":
          evento.preventDefault()
          escrever("\n")
          return
        case "insertFromPaste":
        case "insertFromDrop":
        case "insertFromPasteAsQuotation":
          // The `paste` and `drop` handlers do this, reading text/plain only.
          evento.preventDefault()
          return
        case "deleteContentBackward":
        case "deleteContentForward":
        case "deleteWordBackward":
        case "deleteWordForward":
        case "deleteByCut":
        case "deleteContent":
        case "deleteSoftLineBackward":
        case "deleteHardLineBackward": {
          evento.preventDefault()
          const para = evento.inputType.endsWith("Forward") ? "frente" : "tras"
          const unidade = evento.inputType.startsWith("deleteWord") ? "palavra" : "caracter"
          const r = apagar(doc, sel.current, para, unidade)
          aplicar(r.doc, r.sel)
          return
        }
        case "formatBold":
          evento.preventDefault()
          marcar("b")
          return
        case "formatItalic":
          evento.preventDefault()
          marcar("i")
          return
        case "formatUnderline":
          evento.preventDefault()
          marcar("u")
          return
        case "formatStrikeThrough":
          evento.preventDefault()
          marcar("s")
          return
        case "historyUndo":
          evento.preventDefault()
          desfazer(false)
          return
        case "historyRedo":
          evento.preventDefault()
          desfazer(true)
          return
        default:
          // Anything else would change the DOM behind the model's back.
          evento.preventDefault()
      }
    }
    el.addEventListener("beforeinput", antesDeEntrar)
    return () => el.removeEventListener("beforeinput", antesDeEntrar)
  })

  const fimDaComposicao = (): void => {
    aCompor.current = false
    const el = raiz.current
    const seleccao = el?.ownerDocument.getSelection()
    if (!el) return
    const bloco = blocoDe(el, seleccao?.focusNode ?? null) ?? el.querySelector<HTMLElement>(`[${ATRIBUTO_BLOCO}="${sel.current.foco.b}"]`)
    if (!bloco) return
    const b = Number(bloco.getAttribute(ATRIBUTO_BLOCO))
    const doc = docAgora.current
    const lido = lerBloco(bloco, doc.blocks[b]?.k ?? "p")
    const novaSel =
      seleccao?.focusNode && el.contains(seleccao.focusNode)
        ? caret(posicaoDoDom(el, seleccao.focusNode, seleccao.focusOffset) ?? sel.current.foco)
        : caret({ b, o: lido.runs.reduce((n, r) => n + r.t.length, 0) })
    aplicar(substituirBloco(doc, b, lido), novaSel)
  }

  const estado = estadoDaSeleccao(doc, sel.current)
  const marcasActivas = pendente.current ? (pendente.current.m ?? []) : estado.marcas
  const total = caracteres(doc)
  const longo = total > maxCaracteres
  const vazio = textoSimples(doc) === "" && doc.blocks.length === 1 && doc.blocks[0]?.k === "p"

  /** Toolbar buttons keep the editor's selection: no focus move on mouse down. */
  const semRoubarFoco = (evento: React.MouseEvent): void => evento.preventDefault()

  const botaoDeMarca = (marca: MarcaRica, rotuloDoBotao: string, letra: string): React.JSX.Element => (
    <button
      type="button"
      className={`editor-botao er-botao-${marca}`}
      aria-pressed={marcasActivas.includes(marca)}
      aria-label={rotuloDoBotao}
      title={rotuloDoBotao}
      onMouseDown={semRoubarFoco}
      onClick={() => marcar(marca)}
    >
      <span aria-hidden="true">{letra}</span>
    </button>
  )

  const botaoDeBloco = (k: TipoDeBloco, rotuloDoBotao: string, icone: React.JSX.Element): React.JSX.Element => (
    <button
      type="button"
      className="editor-botao"
      aria-pressed={estado.bloco === k}
      aria-label={rotuloDoBotao}
      title={rotuloDoBotao}
      onMouseDown={semRoubarFoco}
      onClick={() => aplicar(definirBloco(docAgora.current, sel.current, k), sel.current)}
    >
      {icone}
    </button>
  )

  const aplicarLigacao = (): void => {
    if (!ligacao) return
    try {
      aplicar(definirLigacao(docAgora.current, sel.current, ligacao.endereco.trim() || undefined), sel.current)
      setLigacao(null)
      raiz.current?.focus()
    } catch (erro) {
      setLigacao({ ...ligacao, erro: traduzirErro(erro) })
    }
  }

  return (
    <div className="editor-rico">
      <div className="editor-barra" role="toolbar" aria-label={strings.feed.editor.barra}>
        {botaoDeMarca("b", strings.feed.editor.negrito, "B")}
        {botaoDeMarca("i", strings.feed.editor.italico, "I")}
        {botaoDeMarca("u", strings.feed.editor.sublinhado, "U")}
        {botaoDeMarca("s", strings.feed.editor.rasurado, "S")}
        <span className="editor-separador" aria-hidden="true" />
        <select
          className="editor-tamanho"
          aria-label={strings.feed.editor.tamanho}
          title={strings.feed.editor.tamanho}
          value={estado.bloco === "large" || estado.bloco === "title" ? estado.bloco : "p"}
          onChange={(evento) => {
            aplicar(definirBloco(docAgora.current, sel.current, evento.target.value as TipoDeBloco), sel.current)
            raiz.current?.focus()
          }}
        >
          <option value="p">{strings.feed.editor.normal}</option>
          <option value="large">{strings.feed.editor.grande}</option>
          <option value="title">{strings.feed.editor.titulo}</option>
        </select>
        {botaoDeBloco(
          "ul",
          strings.feed.editor.listaComMarcas,
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
            <path d="M9 6h11M9 12h11M9 18h11" />
            <circle cx="4.5" cy="6" r="1" fill="currentColor" />
            <circle cx="4.5" cy="12" r="1" fill="currentColor" />
            <circle cx="4.5" cy="18" r="1" fill="currentColor" />
          </svg>,
        )}
        {botaoDeBloco(
          "ol",
          strings.feed.editor.listaNumerada,
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
            <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1V9M3.5 15.5a1.5 1.5 0 1 1 2.6 1L3.5 19h3" />
          </svg>,
        )}
        {botaoDeBloco(
          "quote",
          strings.feed.editor.citacao,
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M5 17h4l2-4V7H5v6h3zm8 0h4l2-4V7h-6v6h3z" />
          </svg>,
        )}
        <span className="editor-separador" aria-hidden="true" />
        <button
          type="button"
          className="editor-botao"
          aria-pressed={estado.ligacao !== undefined}
          aria-label={strings.feed.editor.ligacao}
          title={strings.feed.editor.ligacao}
          aria-expanded={ligacao !== null}
          onMouseDown={semRoubarFoco}
          onClick={() => setLigacao(ligacao ? null : { endereco: estado.ligacao ?? "https://", erro: null })}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          </svg>
        </button>
        <span className="editor-cor">
          <button
            type="button"
            className={estado.cor ? `editor-botao tinta-${estado.cor}` : "editor-botao"}
            aria-label={strings.feed.editor.cor}
            title={strings.feed.editor.cor}
            aria-haspopup="listbox"
            aria-expanded={paletaAberta}
            onMouseDown={semRoubarFoco}
            onClick={() => setPaletaAberta((aberta) => !aberta)}
          >
            <span aria-hidden="true" className="editor-a-cor">
              A
            </span>
          </button>
          {paletaAberta && (
            <PaletaDeCores
              cor={pendente.current && colapsada(sel.current) ? pendente.current.c : estado.cor}
              onFechar={() => {
                setPaletaAberta(false)
                raiz.current?.focus()
              }}
              onEscolher={(cor: CorRica | undefined) => {
                setPaletaAberta(false)
                if (colapsada(sel.current)) {
                  const { c: _antiga, ...resto } = pendente.current ?? estiloNoCursor(docAgora.current, sel.current.foco)
                  pendente.current = cor ? { ...resto, c: cor } : resto
                  setVersao((v) => v + 1)
                } else {
                  aplicar(definirCor(docAgora.current, sel.current, cor), sel.current)
                }
                raiz.current?.focus()
              }}
            />
          )}
        </span>
      </div>

      {ligacao && (
        <div className="editor-ligacao">
          <input
            type="url"
            aria-label={strings.feed.editor.enderecoDaLigacao}
            value={ligacao.endereco}
            autoComplete="off"
            onChange={(evento) => setLigacao({ endereco: evento.target.value, erro: null })}
            onKeyDown={(evento) => {
              if (evento.key === "Enter") {
                evento.preventDefault()
                aplicarLigacao()
              } else if (evento.key === "Escape") {
                setLigacao(null)
                raiz.current?.focus()
              }
            }}
          />
          <button type="button" className="ghost" onClick={aplicarLigacao}>
            {strings.feed.editor.aplicarLigacao}
          </button>
          {estado.ligacao && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                aplicar(definirLigacao(docAgora.current, sel.current, undefined), sel.current)
                setLigacao(null)
              }}
            >
              {strings.feed.editor.removerLigacao}
            </button>
          )}
          {ligacao.erro && (
            <p className="field-note warn" role="alert">
              {ligacao.erro}
            </p>
          )}
        </div>
      )}

      <div
        ref={raiz}
        className="editor-texto"
        role="textbox"
        aria-multiline="true"
        aria-label={rotulo}
        aria-placeholder={rotulo}
        aria-describedby={idDoContador}
        aria-invalid={longo || undefined}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        data-vazio={vazio ? "" : undefined}
        onKeyDown={(evento) => {
          lerSeleccao()
          const combinacao = combinacaoDeEvento(evento.nativeEvent)
          const marca = combinacao ? ATALHOS[combinacao] : undefined
          if (marca) {
            evento.preventDefault()
            marcar(marca)
            return
          }
          if (combinacao === "Mod+Z" || combinacao === "Mod+Shift+Z" || combinacao === "Mod+Y") {
            evento.preventDefault()
            desfazer(combinacao !== "Mod+Z")
            return
          }
          onKeyDown?.(evento)
        }}
        onCompositionStart={() => {
          aCompor.current = true
        }}
        onCompositionEnd={fimDaComposicao}
        onPaste={(evento) => {
          evento.preventDefault()
          const dados = evento.clipboardData
          if ((dados.files?.length ?? 0) > 0 && onColarFicheiros?.(dados)) return
          const texto = dados.getData("text/plain")
          if (texto) escrever(texto)
        }}
        onDrop={(evento) => {
          evento.preventDefault()
          const texto = evento.dataTransfer.getData("text/plain")
          if (texto) escrever(texto)
        }}
      />
      <p id={idDoContador} className={longo ? "editor-contador warn" : "editor-contador"}>
        <span>{strings.feed.editor.contador(total, maxCaracteres)}</span>
        {longo && <span role="status"> {strings.feed.editor.demasiadoLongo(maxCaracteres)}</span>}
      </p>
    </div>
  )
}
