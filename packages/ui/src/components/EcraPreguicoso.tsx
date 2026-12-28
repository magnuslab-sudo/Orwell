import { Component, lazy, Suspense, type ComponentType } from "react"
import { reloadPage } from "../lib/reloadPage.js"
import { strings, translateError } from "../strings.js"
import { EmptyState } from "./EmptyState.js"
import { Skeleton } from "./Skeleton.js"

/**
 * A screen loaded on demand (1.4.16, P20.1): its code is a chunk of its own,
 * fetched the first time the screen opens.
 *
 * While the chunk loads: the same skeleton of three cards that Explore draws
 * while its index loads, so the screen does not jump. If the chunk does not
 * load (the network dropped, or a deploy replaced the files while an old index
 * was open): "Error 910" and Reload, never a blank page.
 *
 * Only a failed `import()` is Error 910. A screen that loads and then breaks
 * goes to the app's own boundary (Error 901), as before: this boundary passes
 * those errors on.
 */

/** The failure of the `import()` itself, told apart from an error inside the screen. */
class ErroDoCarregamento extends Error {
  constructor(causa: unknown) {
    super("could not load this screen", { cause: causa })
  }
}

/** `React.lazy`, with the failure of the import marked as Error 910. */
export function aPedido<P extends object>(carregar: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  return lazy(() =>
    carregar().catch((causa: unknown) => {
      throw new ErroDoCarregamento(causa)
    }),
  ) as unknown as ComponentType<P>
}

function Esqueleto(): React.JSX.Element {
  return (
    <main className="main marketplace-main">
      <div className="marketplace">
        <ul className="marketplace-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <Skeleton className="explorar-esqueleto" />
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}

/**
 * Error 910 with Reload, for a part of a screen that did not load (R1-43).
 * `onRetry` asks for the piece again without a reload: what the person wrote
 * and did not send stays.
 */
export function CartaoNaoCarregou({ onRetry }: { onRetry?: (() => void) | undefined }): React.JSX.Element {
  const [codigo, ...frase] = translateError("could not load this screen").split("\n")
  return (
    <EmptyState
      title={codigo ?? ""}
      body={frase.join(" ")}
      action={{ label: strings.errors.reload, onClick: () => reloadPage("lazy-screen") }}
      segunda={onRetry && { label: strings.common.retry, onClick: onRetry }}
    />
  )
}

function NaoCarregou(): React.JSX.Element {
  return (
    <main className="main marketplace-main">
      <div className="marketplace">
        <CartaoNaoCarregou />
      </div>
    </main>
  )
}

class LimiteDoCarregamento extends Component<{ children: React.ReactNode }, { erro: unknown }> {
  override state: { erro: unknown } = { erro: null }

  static getDerivedStateFromError(erro: unknown): { erro: unknown } {
    return { erro }
  }

  override render(): React.ReactNode {
    const { erro } = this.state
    if (erro === null) return this.props.children
    // Not ours: the screen loaded and broke. The app's boundary says so.
    if (!(erro instanceof ErroDoCarregamento)) throw erro
    return <NaoCarregou />
  }
}

export function EcraPreguicoso({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <LimiteDoCarregamento>
      <Suspense fallback={<Esqueleto />}>{children}</Suspense>
    </LimiteDoCarregamento>
  )
}
