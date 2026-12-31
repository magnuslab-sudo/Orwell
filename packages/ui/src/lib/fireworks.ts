/**
 * New year fireworks on a canvas (1.4.22), in the place of the snow of 1.4.14.
 *
 * One place uses them: a conversation where someone just wished a happy new
 * year (`components/ConversationFireworks.tsx`). Decoration only: the canvas is
 * `aria-hidden`, takes no pointer and no focus, and sits `position: fixed` over
 * its area, so nothing below it moves.
 *
 * A show is a fixed list of shells. Each rises, opens into sparks, and the
 * sparks slow down, fall and fade. Where a spark is depends only on the time
 * (`sparkAt`): nothing is carried from frame to frame, so a slow screen draws
 * fewer frames of the same show.
 *
 * The cost is kept low on purpose: one canvas, one `stroke()` per open shell,
 * a capped number of sparks, a backing store that follows `devicePixelRatio`
 * up to 2 and gives up resolution before frames on a very large canvas.
 *
 * No flash: the area never lights up, only thin lines do, and shells open one
 * after another and never faster than three in a second (WCAG 2.3.1).
 *
 * Reduced motion (the rule for every animation in Orwell): the same
 * show, slower and with fewer sparks. It never stops.
 */

/** Under reduced motion the show runs at this fraction of its speed. Never zero. */
export const REDUCED_MOTION_SPEED = 0.5

/** Under reduced motion each shell has this fraction of its sparks. Never zero. */
export const REDUCED_MOTION_SPARKS = 0.5

/** Shells in a show, and the sparks of each. */
export const SHELLS = 8
export const SPARKS_PER_SHELL = 44

/** Between one shell and the next, in seconds: never more than three openings in a second. */
export const SHELL_GAP_S = 0.4

/** From the bottom to where it opens, and from there until the last spark is out, in seconds. */
export const RISE_S = 0.6
export const SPARK_LIFE_S = 1.6

/** The whole show at full speed, in seconds. */
export const SHOW_S = (SHELLS - 1) * SHELL_GAP_S + RISE_S + SPARK_LIFE_S

/** The backing store never goes above this many device pixels per CSS pixel. */
const MAX_RATIO = 2

/** Nor above this many device pixels in all: a 4K screen at 2x would be 33 million. */
const MAX_PIXELS = 4_000_000

/** The longest step one frame may take, in seconds: a stalled tab does not skip the show. */
const MAX_STEP_S = 0.1

/** How strongly the air slows a spark, and how fast it falls (fractions of the reach per second squared). */
const DRAG = 3.2
const GRAVITY = 0.42

/** The tail of a spark: the line from where it was this long ago, in seconds. */
const TAIL_S = 0.07

export interface Spark {
  /** Direction, in radians. */
  angle: number
  /** How far it goes, as a fraction of the shell's reach. */
  force: number
}

export interface Shell {
  /** When it leaves the bottom, in seconds of the show. */
  at: number
  /** Where it opens, in fractions of the area. */
  x: number
  y: number
  /** How wide it opens, as a fraction of the area's smaller side. */
  reach: number
  /** Which colour of the palette. */
  colour: number
  sparks: Spark[]
}

/** How fast and how many, for this motion setting. */
export function showSettings(reduced: boolean): { speed: number; sparks: number } {
  return reduced ? { speed: REDUCED_MOTION_SPEED, sparks: Math.round(SPARKS_PER_SHELL * REDUCED_MOTION_SPARKS) } : { speed: 1, sparks: SPARKS_PER_SHELL }
}

/** The shells of one show. They take turns on the two halves of the area, so they do not pile up. */
export function makeShells(sparks: number, colours: number, random: () => number = Math.random): Shell[] {
  const shells: Shell[] = []
  for (let i = 0; i < SHELLS; i++) {
    const left = i % 2 === 0
    shells.push({
      at: i * SHELL_GAP_S,
      x: (left ? 0.12 : 0.52) + random() * 0.36,
      y: 0.16 + random() * 0.34,
      reach: 0.24 + random() * 0.14,
      colour: i % colours,
      sparks: Array.from({ length: sparks }, (_, n) => ({
        angle: ((n + random() * 0.6) / sparks) * Math.PI * 2,
        // Two rings: every third spark stays inside.
        force: (n % 3 === 0 ? 0.5 : 0.86) + random() * 0.14,
      })),
    })
  }
  return shells
}

/** Where a spark is `t` seconds after its shell opened, in fractions of the reach, from the centre of the shell. */
export function sparkAt(spark: Spark, t: number): { x: number; y: number } {
  const time = Math.max(0, t)
  const out = spark.force * (1 - Math.exp(-DRAG * time))
  return { x: Math.cos(spark.angle) * out, y: Math.sin(spark.angle) * out + (GRAVITY * time * time) / 2 }
}

/** How visible a shell's sparks are `t` seconds after it opened: full at first, then out. */
export function sparkAlpha(t: number): number {
  if (t < 0 || t >= SPARK_LIFE_S) return 0
  const left = 1 - t / SPARK_LIFE_S
  return Math.min(1, left * 1.6)
}

/** Device pixels per CSS pixel for a canvas of this CSS size: `devicePixelRatio`, between 1 and 2, and within `MAX_PIXELS`. */
export function drawingRatio(devicePixelRatio: number, width: number, height: number): number {
  let ratio = Math.min(MAX_RATIO, Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1))
  const area = Math.max(1, width * height)
  if (area * ratio * ratio > MAX_PIXELS) ratio = Math.max(1, Math.sqrt(MAX_PIXELS / area))
  return ratio
}

/** Light colours for Dark and Aurora, deeper ones for Light, where the light ones would vanish. */
const ON_DARK = ["#ffd36b", "#8fc7ff", "#ff9bb3", "#a5ecc0"] as const
const ON_LIGHT = ["#b87400", "#1f6fc4", "#c42f5b", "#1f8a50"] as const

/**
 * The palette for the background the show plays over. Read from the computed
 * background and not from the theme's name, so a theme added later is covered
 * without a line here. An unreadable colour counts as dark.
 */
export function fireworkColours(background: string): readonly string[] {
  const parts = /rgba?\(([^)]+)\)/.exec(background)?.[1]?.split(/[\s,/]+/).filter(Boolean).map(Number)
  const [r, g, b, a = 1] = parts ?? []
  const readable = r !== undefined && g !== undefined && b !== undefined && [r, g, b, a].every(Number.isFinite) && a > 0
  const luminance = readable ? (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 : 0
  return luminance > 0.6 ? ON_LIGHT : ON_DARK
}

/** What the show needs from the page. Swapped in tests, where jsdom has no canvas. */
export interface CanvasEnvironment {
  supported: () => boolean
  context: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null
  requestFrame: (callback: () => void) => number
  cancelFrame: (handle: number) => void
  now: () => number
  reducedMotion: () => boolean
  pixelRatio: () => number
}

export const browserCanvasEnvironment: CanvasEnvironment = {
  supported: () =>
    typeof document !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof requestAnimationFrame === "function" &&
    // jsdom (every other UI test) has a canvas element and no 2D context, and
    // says so on the console when asked. Nothing plays there.
    !(typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)),
  context: (canvas) => {
    try {
      return canvas.getContext("2d")
    } catch {
      return null
    }
  },
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
  now: () => performance.now(),
  reducedMotion: () => {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    } catch {
      return false
    }
  },
  pixelRatio: () => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1),
}

/** A rectangle on the viewport, in CSS px. */
export interface CanvasArea {
  left: number
  top: number
  width: number
  height: number
}

export interface FireworksOptions {
  /** Where to play, read every frame: the area may move (a keyboard opening, a resize). Null skips the frame. */
  area: () => CanvasArea | null
  /** Stacking order of the fixed canvas. */
  zIndex: number
}

/**
 * One show on its own canvas.
 *
 * The caller puts `canvas` in the document; `start()` runs it, and it ends on
 * its own, or with `stop()`: either way the canvas leaves the document. A frame
 * that finds the canvas out of the document ends the show, and so does a page
 * that is hidden: a show nobody sees is over, not saved for later.
 */
export class Fireworks {
  readonly canvas: HTMLCanvasElement
  readonly speed: number
  readonly shells: Shell[]
  readonly #options: FireworksOptions
  readonly #env: CanvasEnvironment
  readonly #colours: readonly string[]
  #ctx: CanvasRenderingContext2D | null = null
  #handle: number | null = null
  #last = 0
  #time = 0
  #size = { width: 0, height: 0, ratio: 0 }

  constructor(options: FireworksOptions, env: CanvasEnvironment = browserCanvasEnvironment) {
    this.#options = options
    this.#env = env
    this.#colours = fireworkColours(typeof getComputedStyle === "function" && document.body ? getComputedStyle(document.body).backgroundColor : "")
    const settings = showSettings(env.reducedMotion())
    this.speed = settings.speed
    this.shells = makeShells(settings.sparks, this.#colours.length)
    const canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    canvas.className = "fireworks"
    Object.assign(canvas.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: String(options.zIndex),
      left: "0px",
      top: "0px",
      width: "0px",
      height: "0px",
      margin: "0",
      padding: "0",
      border: "0",
      display: "block",
    })
    this.canvas = canvas
  }

  get running(): boolean {
    return this.#handle !== null
  }

  /** Seconds of the show played so far. */
  get time(): number {
    return this.#time
  }

  start(): void {
    if (this.#handle !== null) return
    this.#ctx ??= this.#env.context(this.canvas)
    if (!this.#ctx || document.visibilityState === "hidden") {
      this.stop()
      return
    }
    document.addEventListener("visibilitychange", this.#onVisibility)
    this.#last = this.#env.now()
    this.#handle = this.#env.requestFrame(this.#frame)
  }

  /** Ends the show and takes the canvas out of the document. */
  stop(): void {
    if (this.#handle !== null) this.#env.cancelFrame(this.#handle)
    this.#handle = null
    document.removeEventListener("visibilitychange", this.#onVisibility)
    this.canvas.remove()
  }

  readonly #onVisibility = (): void => {
    if (document.visibilityState === "hidden") this.stop()
  }

  readonly #frame = (): void => {
    this.#handle = null
    const now = this.#env.now()
    this.#time += Math.min(MAX_STEP_S, Math.max(0, (now - this.#last) / 1000)) * this.speed
    this.#last = now
    if (!this.canvas.isConnected || this.#time >= SHOW_S) {
      this.stop()
      return
    }
    const area = this.#options.area()
    if (area && area.width > 0 && area.height > 0) this.#draw(area)
    this.#handle = this.#env.requestFrame(this.#frame)
  }

  #draw(area: CanvasArea): void {
    const ctx = this.#ctx
    if (!ctx) return
    const s = this.canvas.style
    const left = `${Math.round(area.left)}px`
    const top = `${Math.round(area.top)}px`
    if (s.left !== left) s.left = left
    if (s.top !== top) s.top = top
    const width = Math.round(area.width)
    const height = Math.round(area.height)
    const ratio = drawingRatio(this.#env.pixelRatio(), width, height)
    if (width !== this.#size.width || height !== this.#size.height || ratio !== this.#size.ratio) {
      this.#size = { width, height, ratio }
      s.width = `${width}px`
      s.height = `${height}px`
      this.canvas.width = Math.round(width * ratio)
      this.canvas.height = Math.round(height * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.lineCap = "round"
    ctx.lineWidth = 2
    for (const shell of this.shells) {
      const age = this.#time - shell.at
      if (age < 0) continue
      ctx.strokeStyle = this.#colours[shell.colour % this.#colours.length] ?? ON_DARK[0]
      const x = shell.x * width
      const y = shell.y * height
      ctx.beginPath()
      if (age < RISE_S) {
        // Rising: fast at first, slower near the top.
        const climb = (at: number): number => height + (y - height) * (1 - (1 - Math.max(0, at) / RISE_S) ** 2)
        ctx.globalAlpha = 0.7
        ctx.moveTo(x, climb(age - TAIL_S * 1.5))
        ctx.lineTo(x, climb(age))
      } else {
        const open = age - RISE_S
        const alpha = sparkAlpha(open)
        if (alpha === 0) continue
        ctx.globalAlpha = alpha
        const reach = shell.reach * Math.min(width, height)
        for (const spark of shell.sparks) {
          const to = sparkAt(spark, open)
          const from = sparkAt(spark, open - TAIL_S)
          ctx.moveTo(x + from.x * reach, y + from.y * reach)
          ctx.lineTo(x + to.x * reach, y + to.y * reach)
        }
      }
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
}
