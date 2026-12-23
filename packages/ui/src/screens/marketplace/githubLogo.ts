/// <reference path="../../svg-raw.d.ts" />
import githubSvg from "../../assets/bots/github.svg?raw"

/**
 * The GitHub mark (F19, 1.4.17), from `assets/bots/github.svg` (simple-icons,
 * CC0). The drawing is not changed: the only change is its colour, white, as
 * GitHub's logo rules allow, on the bot's tile.
 */
export const GITHUB_LOGO_WHITE = `data:image/svg+xml,${encodeURIComponent(githubSvg.replace("<svg ", '<svg fill="#ffffff" '))}`
