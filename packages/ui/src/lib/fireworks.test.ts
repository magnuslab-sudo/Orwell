import { describe, expect, it } from "vitest"
import {
  drawingRatio,
  fireworkColours,
  makeShells,
  REDUCED_MOTION_SPEED,
  SHELL_GAP_S,
  SHELLS,
  showSettings,
  SPARK_LIFE_S,
  sparkAlpha,
  sparkAt,
  SPARKS_PER_SHELL,
} from "./fireworks.js"

describe("showSettings: reduced motion is slower, never still", () => {
  it("full motion runs at full speed with every spark", () => {
    expect(showSettings(false)).toEqual({ speed: 1, sparks: SPARKS_PER_SHELL })
  })

  it("reduced motion is slower and has fewer sparks, but neither is zero", () => {
    const reduced = showSettings(true)
    expect(reduced.speed).toBe(REDUCED_MOTION_SPEED)
    expect(reduced.speed).toBeGreaterThan(0)
    expect(reduced.speed).toBeLessThan(1)
    expect(reduced.sparks).toBeGreaterThan(0)
    expect(reduced.sparks).toBeLessThan(SPARKS_PER_SHELL)
  })
})

describe("makeShells", () => {
  it.each([0, 0.5, 0.999])("every shell opens inside the area, whatever the draw (%s)", (value) => {
    const shells = makeShells(10, 4, () => value)
    expect(shells).toHaveLength(SHELLS)
    for (const shell of shells) {
      expect(shell.x).toBeGreaterThan(0)
      expect(shell.x).toBeLessThan(1)
      expect(shell.y).toBeGreaterThan(0)
      expect(shell.y).toBeLessThan(0.6)
      expect(shell.sparks).toHaveLength(10)
    }
  })

  it("never opens more than three shells in one second (WCAG 2.3.1)", () => {
    expect(1 / SHELL_GAP_S).toBeLessThanOrEqual(3)
    const times = makeShells(4, 4).map((shell) => shell.at)
    for (const start of times) expect(times.filter((at) => at >= start && at < start + 1).length).toBeLessThanOrEqual(3)
  })
})

describe("a spark", () => {
  const spark = { angle: 0, force: 1 }

  it("starts at the centre, goes out, slows down and falls", () => {
    expect(sparkAt(spark, 0)).toEqual({ x: 0, y: 0 })
    expect(sparkAt(spark, -1)).toEqual({ x: 0, y: 0 })
    const early = sparkAt(spark, 0.1).x
    const late = sparkAt(spark, 1.1).x - sparkAt(spark, 1).x
    expect(early).toBeGreaterThan(late)
    expect(sparkAt(spark, 1).y).toBeGreaterThan(0)
  })

  it("is full at first and out at the end of its life", () => {
    expect(sparkAlpha(0)).toBe(1)
    expect(sparkAlpha(SPARK_LIFE_S * 0.8)).toBeLessThan(0.5)
    expect(sparkAlpha(SPARK_LIFE_S)).toBe(0)
  })
})

describe("drawingRatio: devicePixelRatio, used sensibly", () => {
  it("stays between 1 and 2", () => {
    expect(drawingRatio(3, 400, 800)).toBe(2)
    expect(drawingRatio(0.5, 400, 800)).toBe(1)
  })

  it("a huge canvas gives up resolution before it gives up frames", () => {
    expect(drawingRatio(2, 3840, 2160)).toBeLessThan(2)
    expect(drawingRatio(2, 3840, 2160)).toBeGreaterThanOrEqual(1)
  })
})

describe("fireworkColours: seen in the dark, light and Aurora themes", () => {
  const dark = fireworkColours("rgb(23, 24, 27)")

  it("the same light palette on Dark and Aurora, a deeper one on Light", () => {
    expect(fireworkColours("rgb(8, 12, 26)")).toBe(dark)
    expect(fireworkColours("rgb(227, 229, 232)")).not.toBe(dark)
  })

  it("an unreadable or transparent colour counts as dark", () => {
    expect(fireworkColours("rgba(0, 0, 0, 0)")).toBe(dark)
    expect(fireworkColours("")).toBe(dark)
  })
})
