/**
 * The roles redesign (1.4.7), in a real layout engine: the desktop list with
 * Founder locked on top and Everyone at the bottom, an open role on its
 * Permissions tab (cards), and at 390 px the list and its Reorder mode.
 *
 * jsdom applies no stylesheet, so the screen tests cannot see overflow. This
 * mounts the real `RoleEditor` with the real stylesheet, checks that nothing
 * leaves the sheet, and saves screenshots.
 *
 *   node scripts/capture-roles-redesign.mjs [output folder]
 *
 * Default output: `scripts/.saida-cargos-147/`.
 */
import { build } from "esbuild"
import { chromium } from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const BUILD = join(HERE, ".saida-cargos-147")
const OUT = process.argv[2] ? resolve(process.argv[2]) : BUILD
const ROOT = join(HERE, "..")
const UI = (path) => JSON.stringify(join(ROOT, "packages/ui/src", path))
mkdirSync(BUILD, { recursive: true })
mkdirSync(OUT, { recursive: true })

const ROLES = [
  { role: "moderador", name: "Moderador", powers: ["expulsar", "fixar", "silenciar"], colour: "menta", rank: 4 },
  { role: "anfitriao", name: "Anfitrião", powers: ["convidar", "mover"], colour: "ceu", rank: 3 },
  { role: "membro", name: "Membro", powers: [], colour: "lilas", rank: 2 },
]
const MEMBERS = [
  { address: "@ana:orwell.test", name: "Ana", roles: ["moderador"] },
  { address: "@rui:orwell.test", name: "Rui", roles: ["anfitriao", "membro"] },
]

const ENTRY = join(BUILD, "entrada.tsx")
writeFileSync(
  ENTRY,
  `
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { RoleEditor } from ${UI("screens/chat/RoleEditor.js")}
import ${UI("styles.css")}

function Demo() {
  const [roles, setRoles] = useState(${JSON.stringify(ROLES)})
  return (
    <div className="app">
      <div className="modal-backdrop" style={{ position: "static" }}>
        <div className="sheet">
          <header className="sheet-header"><h2>Channel properties</h2></header>
          <div className="sheet-body">
            <div className="sheet-grupo">
              <RoleEditor
                roles={roles}
                souFundador
                membros={${JSON.stringify(MEMBERS)}}
                onSetMemberRole={() => {}}
                onCreateRole={() => {}}
                onEditRole={() => {}}
                onDeleteRole={() => {}}
                onReorder={(order) => setRoles((all) => order.map((id, i) => ({ ...all.find((r) => r.role === id), rank: order.length - i })))}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById("raiz")).render(<Demo />)
`,
  "utf8",
)

await build({
  entryPoints: [ENTRY],
  bundle: true,
  outfile: join(BUILD, "pagina.js"),
  jsx: "automatic",
  // `.svg` as text: the interface imports the GitHub logo with `?raw` (1.4.17), which Vite gives as the file's text.
  loader: { ".css": "css", ".tsx": "tsx", ".ts": "ts", ".json": "json", ".woff2": "file", ".svg": "text" },
  external: ["@sapphi-red/*"],
  format: "iife",
  logLevel: "error",
})
writeFileSync(
  join(BUILD, "index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="pagina.css"><body><div id="raiz"></div><script>try{localStorage.setItem("orwell.lingua","en")}catch{}</script><script src="pagina.js"></script></body></html>`,
  "utf8",
)

const OVERFLOW = `
  (() => {
    const sheet = document.querySelector(".sheet").getBoundingClientRect()
    const out = []
    for (const el of document.querySelectorAll(".role-editor button, .role-editor .role-card, .role-fixa, .cargo-poder")) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || el.closest(".cargos-lista")) continue
      if (r.left < sheet.left - 0.5 || r.right > sheet.right + 0.5) out.push((el.textContent || el.className).trim().slice(0, 30))
    }
    return { out, doc: document.documentElement.scrollWidth, win: window.innerWidth }
  })()
`

const browser = await chromium.launch()
let failed = 0
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` - ${detail}` : ""}`)
}

for (const [width, height] of [
  [1280, 900],
  [390, 844],
]) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "en-GB" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto(`file://${join(BUILD, "index.html")}`)
  await page.waitForSelector(".role-card", { timeout: 10_000 })
  check(`${width}: no page errors`, errors.length === 0, errors[0] ?? "")
  const rows = await page.evaluate(() => [...document.querySelectorAll(".role-editor > ul > li")].map((li) => li.getAttribute("data-fixa") ?? li.querySelector(".role-name")?.textContent))
  check(`${width}: Founder first, Everyone last`, rows[0] === "fundador" && rows[rows.length - 1] === "todos", rows.join(", "))
  let o = await page.evaluate(OVERFLOW)
  check(`${width}: list, nothing leaves the sheet`, o.out.length === 0 && o.doc <= o.win, o.out.join(", "))
  await page.locator(".sheet").screenshot({ path: join(OUT, `roles-list-${width}.png`) })

  if (width === 390) {
    const reorder = page.locator(".cargos-ordenar")
    check("390: a Reorder button", (await reorder.count()) === 1)
    await reorder.click()
    await page.locator(".cep-setas button").first().waitFor()
    o = await page.evaluate(OVERFLOW)
    check("390: Reorder mode, nothing leaves the sheet", o.out.length === 0 && o.doc <= o.win, o.out.join(", "))
    const sizes = await page.evaluate(() => [...document.querySelectorAll(".cep-setas button")].map((b) => Math.round(b.getBoundingClientRect().height)))
    check("390: arrows are 44 px targets", sizes.every((h) => h >= 44), sizes.join(","))
    await page.locator(".sheet").screenshot({ path: join(OUT, `roles-reorder-390.png`) })
    await reorder.click()
  }

  await page.getByTitle("Edit the Moderador role").click()
  await page.getByRole("tab").nth(1).click()
  await page.locator(".cargo-poder").first().waitFor()
  o = await page.evaluate(OVERFLOW)
  check(`${width}: open role, permissions, nothing leaves the sheet`, o.out.length === 0 && o.doc <= o.win, o.out.join(", "))
  await page.locator(".sheet").screenshot({ path: join(OUT, `roles-permissions-${width}.png`) })
  await ctx.close()
}

await browser.close()
console.log(failed === 0 ? "ALL PASS" : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
