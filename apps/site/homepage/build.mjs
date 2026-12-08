// The homepage, in both languages, from one template.
//
//   npm run homepage -w @enclave/site     (or: node apps/site/homepage/build.mjs)
//
// Writes `apps/site/index.html` (English) and `apps/site/pt/index.html` (Portuguese), which
// Vite then builds like every other page of the site. Do not edit those two files by hand:
// edit this template, `texts.mjs` (the words), `style.css` and `main.js`, then run this.
// `testes/homepage.test.ts` fails when the committed pages differ from what this writes.
//
// The pages obey the site policy (`style-src 'self'; script-src 'self'`): no inline script and no
// inline style. The few `style="..."` the template writes for one-off values (a bar width, an
// aspect ratio) are moved into `generated.css` as classes when the page is written; see `hoist`.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { en, pt } from "./texts.mjs";

const here = new URL(".", import.meta.url);
// The logo symbol is written by `marca/gerar-marca.py` into the site pages; every page must carry
// the same one (`testes/pagina.test.ts`). Read it from a page that script writes, never copy it.
const symbolFrom = (page, id) => {
  const html = readFileSync(new URL(page, here), "utf8");
  const at = html.indexOf(`<symbol id="${id}"`);
  if (at < 0) throw new Error(`no <symbol id="${id}"> in ${page}`);
  return html.slice(at, html.indexOf("</symbol>", at) + "</symbol>".length);
};
const marcaSymbol = symbolFrom("../privacy.html", "i-marca");

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const hex = (n) => { let s = ""; for (let i = 0; i < n; i++) { s += "0123456789abcdef"[Math.floor(rnd() * 16)]; if (i % 4 === 3) s += " "; } return s.trim(); };
const b64 = (n) => { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; let s = ""; for (let i = 0; i < n; i++) s += a[Math.floor(rnd() * 64)]; return s; };
const bar = (w, hi) => `<span class="bar${hi ? " hi" : ""}" style="width:${w}"></span>`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ic = (id, extra = "") => `<svg aria-hidden="true" focusable="false"${extra}><use href="#i-${id}"/></svg>`;

// The last three symbols are not used on this page: `scripts/publicar-instaladores.mjs` reads them
// FROM `apps/site/index.html` for the downloads page. Keep them here.
const sprite = `<svg class="sprite" width="0" height="0" aria-hidden="true">
<defs>
${marcaSymbol}
<symbol id="i-hash" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18"/></symbol>
<symbol id="i-vol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></symbol>
<symbol id="i-mic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/></symbol>
<symbol id="i-hang" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14.5c5-4.7 13-4.7 18 0l-2.2 2.6-3.6-1.4V13a12 12 0 0 0-6.4 0v2.7l-3.6 1.4z"/></symbol>
<symbol id="i-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></symbol>
<symbol id="i-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" stroke-width="2"/><path d="m7.5 12.5 3 3 6-6.5"/></symbol>
<symbol id="i-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/></symbol>
<symbol id="i-grip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 7-5 5 5 5M15 7l5 5-5 5"/></symbol>
<symbol id="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/></symbol>
<symbol id="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/></symbol>
<symbol id="i-rss" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.4" fill="currentColor"/></symbol>
<symbol id="i-gh" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.2v9.6M18 9.2c0 5-12 3-12 7.6"/></symbol>
<symbol id="i-up" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4l3-8 6 16 3-8h4"/></symbol>
<symbol id="i-wel" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/></symbol>
<symbol id="i-device" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></symbol>
<symbol id="i-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/></symbol>
<symbol id="i-link" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></symbol>
<symbol id="i-chat" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></symbol>
<symbol id="i-feed" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="11" rx="2"/><rect x="13" y="3" width="8" height="6" rx="2"/><rect x="13" y="11" width="8" height="10" rx="2"/><rect x="3" y="16" width="8" height="5" rx="2"/></symbol>
<symbol id="i-store" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 9h16l-1.5-5h-13zM5 9v11h14V9M10 20v-6h4v6"/></symbol>
<symbol id="i-user" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></symbol>
<symbol id="i-thumb" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/></symbol>
<symbol id="i-crop" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/></symbol>
<symbol id="i-code" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 7-5 5 5 5M16 7l5 5-5 5"/></symbol>
<symbol id="i-cup" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2M12 3v2"/></symbol>
<symbol id="i-win" viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.5 10.5 4.5V11.5H3zM12 4.3 21 3V11.5H12zM3 12.5H10.5V19.5L3 18.5zM12 12.5H21V21L12 19.7z"/></symbol>
<symbol id="i-mac" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M2 14h20M9 21h6M12 17v4"/></symbol>
<symbol id="i-linux" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="m7 10 3 2.5L7 15M12.5 15H17"/></symbol>
<symbol id="i-phone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></symbol>
<symbol id="i-face1" viewBox="0 0 24 24"><g fill="none" stroke="#1d1830" stroke-width="1.7" stroke-linecap="round"><circle cx="8.6" cy="10" r=".9" fill="#1d1830"/><circle cx="15.4" cy="10" r=".9" fill="#1d1830"/><path d="M8.2 14.2q3.8 3.6 7.6 0"/></g></symbol>
<symbol id="i-face2" viewBox="0 0 24 24"><circle cx="6.4" cy="13.6" r="1.6" fill="#ff6f7d" opacity=".45"/><circle cx="17.6" cy="13.6" r="1.6" fill="#ff6f7d" opacity=".45"/><g fill="#1d1830"><circle cx="8.6" cy="10" r="1"/><circle cx="15.4" cy="10" r="1"/><path d="M8.3 13.6h7.4a3.7 3.7 0 0 1-7.4 0z"/></g></symbol>
<symbol id="i-face3" viewBox="0 0 24 24"><g fill="none" stroke="#1d1830" stroke-width="1.7" stroke-linecap="round"><path d="M7.4 10.4q1.3-1.3 2.6 0"/><circle cx="15.4" cy="10" r=".9" fill="#1d1830"/><path d="M9 14.6q3 2.4 6 0"/></g></symbol>
<symbol id="i-heart" viewBox="0 0 24 24"><path d="M12 20.5s-8-4.7-8-10.6A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.6c0 5.9-8 10.6-8 10.6z" fill="var(--hf,none)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></symbol>
<symbol id="i-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></symbol>
<symbol id="i-bug" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="7" y="7" width="10" height="13" rx="5"/><path d="M9 7a3 3 0 0 1 6 0M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 20l3-2M20 20l-3-2"/></symbol>
<symbol id="i-cam" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="m15.5 10.5 6-3.5v10l-6-3.5z"/></symbol>
<symbol id="i-pad" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8h10a5 5 0 0 1 4.8 6.4l-.9 3a2.5 2.5 0 0 1-4.3.9L14.5 16h-5l-2.1 2.3a2.5 2.5 0 0 1-4.3-.9l-.9-3A5 5 0 0 1 7 8zM7.5 11v3M6 12.5h3M15.5 12h.01M17.5 13.5h.01"/></symbol>
<symbol id="i-mega" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10v4h3l8 5V5L6 10zM17.5 9a4 4 0 0 1 0 6M6 14l1.5 6h3L9 15"/></symbol>
<symbol id="i-brief" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2M3 13h18"/></symbol>
<symbol id="i-hills" viewBox="0 0 400 100" preserveAspectRatio="none"><path fill="currentColor" d="M0 70 60 38l50 30 70-52 60 40 50-26 60 34 50-18v54H0z"/></symbol>
<symbol id="i-secretaria" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M2 20h20" /></symbol>
<symbol id="i-browser" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="M3 9h18" /><circle cx="6.4" cy="6.8" r="0.6" /><circle cx="8.8" cy="6.8" r="0.6" /></symbol>
<symbol id="i-escudo" viewBox="0 0 24 24"><path d="M12 3.2 5 6v5.5c0 4.2 2.9 7.6 7 9.3 4.1-1.7 7-5.1 7-9.3V6Z" /><path d="M9.2 11.8 11.3 14l3.7-4.2" /></symbol>
</defs></svg>`;

const AVC = { Kaori: "k", Vesna: "v", Lucas: "l", Sofia: "s", Noah: "n", Carla: "c", Mira: "m", Ana: "a", You: "y", Tu: "y" };
const face = (n) => `<svg aria-hidden="true" focusable="false"><use href="#i-face${((n.charCodeAt(0) + n.length) % 3) + 1}"/></svg>`;
const av = (n, extra = "") => `<span class="av ${AVC[n] || "y"}"${extra} aria-hidden="true">${face(n)}</span>`;
const scene = (cls, label, dur) => `<div class="scene ${cls}"><svg class="hills" aria-hidden="true" preserveAspectRatio="none"><use href="#i-hills"/></svg>${label ? `<span class="lbl">${label}</span>` : ""}${dur ? `<span class="dur">${dur}</span>` : ""}</div>`;

// ---------------------------------------------------------------- hero mini app
function mini(t, server) {
  const S = server;
  const name = (s, w) => (S ? bar(w) : esc(s));
  const room = (icon, s, w, on) => `<li class="room${on ? " on" : ""}">${ic(icon)}${name(s, w)}</li>`;
  const m = (n, text, extra = "") => `<div class="msg">${av(n)}<div><div class="who">${S ? bar("64px", 1) : esc(n)}</div>${S ? `<p class="cipher">${hex(40 + Math.floor(rnd() * 40))}</p>` : `<p>${esc(text)}</p>`}${extra}</div></div>`;
  const [a, b, c, d] = t.hm;
  return `<div class="mini">
  <div class="mini-top"><b>${name(t.heroCommunity, "112px")}</b><span class="lock">${ic("lock")}${S ? "MLS" : esc(t.privateBadge)}</span></div>
  <ul class="mini-rooms">
    <li class="grp">${S ? bar("58px") : esc(t.textRooms)}</li>
    ${room("hash", t.heroRooms[0], "60px")}${room("hash", t.heroRooms[1], "78px", 1)}${room("hash", t.heroRooms[2], "70px")}
    <li class="grp">${S ? bar("52px") : esc(t.voiceRooms)}</li>
    ${room("vol", t.heroVoice, "64px")}
  </ul>
  <div class="mini-chat">
    <div class="msgs">
      ${m(a[0], a[1])}
      ${m(b[0], b[1])}
      ${m(c[0], c[1])}
      ${m(d[0], d[1], `<div class="pic clip">${S ? "" : `<span class="play" aria-hidden="true"></span>`}</div>`)}
    </div>
    <div class="hvoice">${ic("vol")}<b>${S ? bar("70px", 1) : esc(t.heroVoice)}</b><span class="hv-who">${av("Kaori", ' style="width:22px;height:22px"')}${av("Lucas", ' style="width:22px;height:22px"')}</span><span class="hv-t">${S ? bar("120px") : esc(t.heroVoiceBar)}</span></div>
    <div class="composer">${S ? `<span class="cipher" style="-webkit-line-clamp:1">${b64(48)}</span>` : esc(t.heroComposer)}</div>
  </div>
</div>`;
}

// ---------------------------------------------------------------- page
// `up` is the path from the written page back to `apps/site/`: "" for index.html, "../" for pt/index.html.
// Vite resolves every `src`/`href` below from the page and gives the built file a content hash.
function page(t, up) {
  const img = (f) => `${up}homepage/img/${f}`;
  // The words main.js needs, read from `<body data-texts>` (no inline script under the policy).
  const T = { heart: t.heart, mute: t.mute, unmute: t.unmute, running: t.running, off: t.off, typing: t.typing, cropOn: t.cropOn, cropOff: t.cropOff, inviteCaptionIdle: t.inviteCaptionIdle, inviteCaptionDone: t.inviteCaptionDone, seamValue: t.seamValue };
  const isEn = t.home === "/";
  const pair = { en: "/", pt: "/pt/" };
  const self = isEn ? pair.en : pair.pt;
  seed = 7;
  const memberMsg = (cls, n, text, seq, extra = "") => `<div class="msg"${seq !== "" ? ` data-seq="${seq}"` : ""}>${av(n)}<div><div class="who">${esc(n)}</div><p>${esc(text)}</p>${extra}</div></div>`;
  const cut = (r) => Math.round((1 - Math.min(r, 1 / r)) * 100);
  const ji = (r, sc, label, dur) => `<div class="ji" style="--r:${r}" role="img" aria-label="${esc(label)}">${scene(sc, label, dur)}<span class="cutb" aria-hidden="true">-${cut(r)}% ${esc(t.cropCut)}</span></div>`;
  const jt = (r, cls, inner) => `<div class="ji txt ${cls}" style="--r:${r}">${inner}<span class="cutb" aria-hidden="true">${esc(t.cropCut)}</span></div>`;
  const jrowsFull = `
    ${ji(0.5625, "sc-dusk", "9:16 " + t.shapeVideo, "0:24")}
    ${jt(0.78, "t1", `<q>${esc(t.tQuote)}</q>`)}
    ${ji(1.7778, "sc-blue", "16:9 " + t.shapePhoto)}
    ${ji(0.8, "sc-green", "4:5 " + t.shapePhoto)}
    ${ji(3, "sc-gold", "3:1 " + t.shapePano)}
    ${jt(0.82, "t2", `<b>${esc(t.tNoteH)}</b><span>${esc(t.tNote)}</span>`)}
    ${ji(0.5625, "sc-violet", "9:16 " + t.shapePhoto)}
    ${ji(1.7778, "sc-night", "16:9 " + t.shapeVideo, "1:12")}
    ${jt(0.9, "t3", `<span>${esc(t.tAsk)}</span>`)}
    ${ji(1, "sc-rose", "1:1 " + t.shapePhoto)}`;
  const botIcon = { rss: "rss", gh: "gh", up: "up", wel: "wel" };

  return `<!doctype html>
<html lang="${isEn ? "en" : "pt-PT"}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<!--
  GENERATED by homepage/build.mjs from homepage/texts.mjs. Do not edit here: edit the template and run
  \`npm run homepage -w @enclave/site\`.

  Nothing from outside, the same policy as every page of the site. \`script-src 'self'\` is for two
  files from this origin: scripting.js (one line, before the first paint, that marks the page as
  having JavaScript so the demos lay out once) and homepage/main.js (the demos). No inline script
  and no inline style. \`connect-src 'self'\` stays for the support meter of src/apoio.ts, switched
  off. The front nginx adds its own header (infra/nginx-enclave.conf); the browser applies both.
-->
<meta
  http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
/>
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.desc)}" />
<meta name="color-scheme" content="dark light" />
<link rel="icon" href="/marca.04656517.svg" type="image/svg+xml" />
<link rel="canonical" href="https://orwell.pt${self}" />
<link rel="alternate" hreflang="en" href="https://orwell.pt${pair.en}" />
<link rel="alternate" hreflang="pt" href="https://orwell.pt${pair.pt}" />
<link rel="alternate" hreflang="x-default" href="https://orwell.pt${pair.en}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="https://orwell.pt${self}" />
<meta property="og:title" content="${esc(t.title)}" />
<meta property="og:description" content="${esc(t.desc)}" />
<meta property="og:image" content="https://orwell.pt/cartao.png" />
<meta property="og:locale" content="${isEn ? "en_GB" : "pt_PT"}" />
<meta property="og:locale:alternate" content="${isEn ? "pt_PT" : "en_GB"}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="preload" href="${up}../../packages/ui/src/fontes/space-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin />
<script src="/scripting.js"></script>
<link rel="stylesheet" href="${up}homepage/style.css" />
<link rel="stylesheet" href="${up}homepage/generated.css" />
<script type="module" src="${up}homepage/main.js"></script>
</head>
<body data-texts="${esc(JSON.stringify(T))}">
${sprite}
<a class="skip" href="#main">${esc(t.skip)}</a>
<header class="top">
  <div class="wrap">
    <a class="brand" href="${t.home}" aria-label="Orwell">${ic("marca")}<span>Orwell</span></a>
    <nav class="nav" aria-label="${esc(t.mainNav)}">
      <a href="#who">${esc(t.navWho)}</a><a href="#how">${esc(t.navHow)}</a><a href="#faq">${esc(t.navPq)}</a><a href="#source">${esc(t.navSource)}</a>
    </nav>
    <a class="lang" href="${t.langHref}" hreflang="${t.langOtherCode}" lang="${t.langOtherCode}">${esc(t.langOther)}</a>
    <a class="btn btn-p top-cta" href="/app/">${esc(t.open)}</a>
    <details class="menu">
      <summary aria-label="${esc(t.menu)}"><span class="burger" aria-hidden="true"><i></i><i></i></span></summary>
      <nav class="menu-panel" aria-label="${esc(t.menu)}">
        <a href="#who">${esc(t.navWho)}</a><a href="#how">${esc(t.navHow)}</a><a href="#faq">${esc(t.navPq)}</a><a href="#source">${esc(t.navSource)}</a>
        <a href="${t.langHref}" hreflang="${t.langOtherCode}" lang="${t.langOtherCode}">${esc(t.langOther)}</a>
        <a class="btn btn-p" href="/app/">${esc(t.open)}</a>
      </nav>
    </details>
  </div>
</header>

<main id="main">
<section class="hero" aria-labelledby="h1">
  <div class="hero-bars" aria-hidden="true">
    <i style="top:30%;width:44vw;right:-4vw"></i><i style="top:41%;width:16vw;right:24vw"></i><i style="top:41%;width:16vw;right:-6vw"></i><i style="top:52%;width:15vw;right:25vw"></i><i style="top:52%;width:15vw;right:-5vw"></i><i style="top:63%;width:16vw;right:23vw"></i><i style="top:63%;width:16vw;right:-7vw"></i><i style="top:74%;width:44vw;right:-4vw"></i>
  </div>
  <div class="wrap hero-grid">
    <h1 class="h1" id="h1" data-dx="intro">${esc(t.h1)}</h1>
    <p class="sub">${esc(t.sub)}</p>
    <p class="lead">${esc(t.lead)}</p>
    <div class="ctas">
      <a class="btn btn-p" href="/app/">${esc(t.open)}</a>
      <a class="btn btn-s" href="${t.downloadHref}">${esc(t.download)}</a>
    </div>
    <p class="see"><a class="btn btn-t" href="#how">${esc(t.seeHow)}</a></p>
    <p class="pq">${ic("lock")}<span data-dx="intro" data-dx-delay="1500">${esc(t.pqLine).replace("E2E", `<abbr title="${esc(t.e2eTitle)}">E2E</abbr>`)}</span></p>
    <p class="small">${esc(t.platforms)}</p>
    <figure class="stage-fig">
      <div class="stage-labels" aria-hidden="true"><span class="tag">${ic("user")}${esc(t.seeMembers)}</span><span class="tag r">${esc(t.seeServer)}${ic("eye")}</span></div>
      <div class="stage">
        <div class="layer mem-l">${mini(t, false)}</div>
        <div class="layer srv" aria-hidden="true">${mini(t, true)}</div>
        <div class="seam no-js-hide" role="slider" tabindex="0" aria-label="${esc(t.seamLabel)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="grip">${ic("grip")}</span></div>
        <p class="sr">${esc(t.srServer)} ${hex(32)}.</p>
      </div>
      <figcaption class="stage-cap"><p>${esc(t.stageCaption)}</p><span class="no-js-hide" style="display:inline">${esc(t.seamHint)}</span></figcaption>
    </figure>
  </div>
</section>

<section class="sec who" id="who" aria-labelledby="who-h">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="h2" id="who-h" data-dx>${esc(t.whoTitle)}</h2>
      <p class="lead">${esc(t.whoLead)}</p>
    </div>
    <ul class="bubbles">
      ${t.who.map(([g, msg, n, kind, x1, x2, x3], i) => `<li class="bub b${i + 1}"><div class="bub-h">${av(n)}<b>${esc(g)}</b></div><p>${esc(msg)}</p>${
        kind === "voice" ? `<div class="bx bx-voice">${ic("vol")}<b>${esc(x1)}</b><span class="hv-who">${av("Vesna", ' style="width:24px;height:24px"')}${av("Kaori", ' style="width:24px;height:24px"')}${av("Lucas", ' style="width:24px;height:24px"')}</span><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></div>`
        : kind === "poll" ? `<div class="bx bx-poll">${ic("chat")}<b>${esc(x1)}</b><span>${esc(x2)}</span><span class="on">${esc(x3)}</span></div>`
        : kind === "ticket" ? `<div class="bx bx-ticket"><span class="tk">${esc(t.ticketTag)}</span><span>${esc(x1)}</span><span class="tst">${esc(t.ticketOpen)}</span></div>`
        : kind === "gh" ? `<div class="bx bx-gh"><span class="ic g-gh">${ic("gh")}</span><b>GitHub</b><span class="btag">${esc(t.botTag)}</span><span>${esc(x1)}</span></div>`
        : kind === "club" ? `<div class="bx bx-club"><span class="cl-room">${ic("hash")}${esc(t.clubRooms[0])}</span><span class="cl-room cl-lock">${ic("lock")}${esc(t.clubRooms[1])}</span><span class="bx-call">${ic("vol")}${esc(t.clubCall)}</span><b>${ic("chat")}${esc(x1)}</b><span class="cl-opt">${esc(x2)}</span><span class="cl-opt on">${esc(x3)}</span></div>`
        : kind === "photos" ? `<div class="bx bx-photos"><span class="ph" style="--r:.5625"><i class="scene sc-dusk"></i></span><span class="ph" style="--r:1.7778"><i class="scene sc-blue"></i></span><span class="ph" style="--r:.8"><i class="scene sc-green"></i></span><span class="bx-call">${ic("vol")}${esc(x1)}</span></div>`
        : ""}<button class="heart no-js-hide" type="button" aria-pressed="false" aria-label="${esc(t.heart)}: ${esc(g)}">${ic("heart")}</button></li>`).join("")}
    </ul>
  </div>
</section>

<section style="background:var(--bg2)" class="sec" id="how" aria-labelledby="how-h">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="h2" id="how-h" data-dx>${esc(t.howTitle)}</h2>
      <p class="lead">${esc(t.howLead)}</p>
    </div>
    <div class="tabs no-js-hide" role="tablist" aria-label="${esc(t.tabsLabel)}" style="display:flex">
      <button class="tab" role="tab" id="t-rooms" aria-controls="p-rooms" aria-selected="true" type="button">${ic("chat")}${esc(t.tabRooms)}</button>
      <button class="tab" role="tab" id="t-feed" aria-controls="p-feed" aria-selected="false" tabindex="-1" type="button">${ic("feed")}${esc(t.tabFeed)}</button>
      <button class="tab" role="tab" id="t-market" aria-controls="p-market" aria-selected="false" tabindex="-1" type="button">${ic("store")}${esc(t.tabMarket)}</button>
      <button class="tab" role="tab" id="t-profile" aria-controls="p-profile" aria-selected="false" tabindex="-1" type="button">${ic("user")}${esc(t.tabProfile)}</button>
    </div>
    <div class="win">
      <div class="win-bar" aria-hidden="true"><i></i><i></i><i></i><span>orwell.pt/app</span></div>

      <div class="panel" role="tabpanel" id="p-rooms" aria-labelledby="t-rooms">
        <div class="rail no-js-hide" role="group" aria-label="${esc(t.railLabel)}">
          <button class="rbtn" type="button" aria-pressed="true" data-view="v0"><span class="ri ri0" aria-hidden="true">${ic("pad")}</span>${esc(t.community)}</button>
          <button class="rbtn" type="button" aria-pressed="false" data-view="v1"><span class="ri ri1" aria-hidden="true">${ic("mega")}</span>${esc(t.campName)}</button>
          <button class="rbtn" type="button" aria-pressed="false" data-view="v2"><span class="ri ri2" aria-hidden="true">${ic("brief")}</span>${esc(t.studioName)}</button>
        </div>
        <div class="view" id="v0">
        <div class="rp">
          <div class="rp-rooms">
            <div class="grp">${esc(t.textRooms)}</div>
            <div class="room">${ic("hash")}${esc(t.rooms[0])}</div>
            <div class="room on">${ic("hash")}${esc(t.rooms[1])}</div>
            <div class="room">${ic("hash")}${esc(t.rooms[2])}</div>
            <div class="grp">${esc(t.voiceRooms)}</div>
            <div class="voice-row"><div class="room">${ic("vol")}${esc(t.voiceRoom)}</div><button class="mini-btn no-js-hide" id="vjoin" type="button" aria-label="${esc(t.joinVoice)}" style="display:inline-flex;align-items:center">${esc(t.join)}</button></div>
            <ul class="lounge">
              <li class="speaking">${av("Kaori")}<span>Kaori</span></li>
              <li id="vme" hidden class="speaking">${av("You")}<span>${esc(t.you)}</span></li>
            </ul>
            <div class="spacer"></div>
            <div class="vbar" hidden>
              <div class="st">${ic("vol", ' style="width:16px;height:16px"')}<div>${esc(t.voiceConnected)}<small>${esc(t.voiceRoom)}</small></div></div>
              <div class="row">
                <button class="vbtn" id="vmute" type="button" aria-pressed="false" aria-label="${esc(t.mute)}">${ic("mic")}</button>
                <button class="vbtn end" id="vleave" type="button" aria-label="${esc(t.leave)}">${ic("hang")}</button>
              </div>
              <p class="sf">${ic("lock")}${esc(t.sframe)}</p>
            </div>
          </div>
          <div class="rp-chat">
            <div class="rp-head">${ic("hash")}${esc(t.roomOn)}<span class="lock" style="margin-left:auto">${ic("lock")}${esc(t.privateBadge)}</span></div>
            <div class="rp-msgs" aria-live="off">
              ${memberMsg("", t.dm[0][0], t.dm[0][1], 1)}
              ${memberMsg("", t.dm[1][0], t.dm[1][1], 2, `<span class="react wait">${t.reactEmoji} 2</span>`)}
              ${memberMsg("", t.dm[2][0], t.dm[2][1], 3)}
              <div class="msg botmsg" data-seq="4"><span class="av g-rss" aria-hidden="true">${ic("rss")}</span><div><div class="who">${esc(t.botMsgName)} <span class="btag">${esc(t.botTag)}</span></div><p>${esc(t.botMsg)}</p></div></div>
              ${memberMsg("", t.dm[3][0], t.dm[3][1], 4, `<div class="pic clip wide"><span class="play" aria-hidden="true"></span></div>`)}
              ${memberMsg("", "Vesna", t.inviteMsg, 5, `<br><button class="invite" type="button" aria-label="${esc(t.inviteAria)}">${ic("link")}${esc(t.inviteLink)}</button>`)}
              <p class="sys" id="sys-off" hidden>${esc(t.everyoneOff)}</p>
              <p class="sys" id="sys-join" hidden>${t.joinedSys}</p>
            </div>
            <div class="typing" aria-hidden="true"></div>
            <div class="composer rp-comp">${esc(t.composer)}</div>
          </div>
          <ul class="rp-mem" aria-label="${esc(t.members)}">
            <li class="grp">${esc(t.members)}</li>
            <li class="mem new" id="mira" hidden>${av("Mira")}Mira</li>
            <li class="mem" data-off>${av("Vesna")}Vesna</li>
            <li class="mem" data-off>${av("Kaori")}Kaori</li>
            <li class="mem" data-off>${av("Lucas")}Lucas</li>
            <li class="mem" data-off>${av("Sofia")}Sofia</li>
            <li class="mem away">${av("Noah")}Noah</li>
          </ul>
        </div>
        </div>
        <div class="view" id="v1">
        <div class="rp rp-static">
          <div class="rp-rooms">
            <div class="grp">${esc(t.textRooms)}</div>
            ${t.campRooms.map((r, i) => `<div class="room${i === 1 ? " on" : ""}">${ic("hash")}${esc(r)}</div>`).join("")}<div class="room">${ic("lock")}${esc(t.campPrivate)}</div>
            <div class="grp">${esc(t.voiceRooms)}</div>
            <div class="voice-row"><div class="room">${ic("vol")}${esc(t.campVoice)}</div></div>
            
          </div>
          <div class="rp-chat">
            <div class="rp-head">${ic("hash")}${esc(t.campRooms[1])}<span class="lock" style="margin-left:auto">${ic("lock")}${esc(t.privateBadge)}</span></div>
            <div class="rp-msgs">
              ${memberMsg("", t.cm[0][0], t.cm[0][1], "")}
              <div class="msg botmsg"><span class="av g-rss" aria-hidden="true">${ic("rss")}</span><div><div class="who">${esc(t.botMsgName)} <span class="btag">${esc(t.botTag)}</span></div><p>${esc(t.campBot)}</p></div></div>
              <div class="msg">${av("Kaori")}<div><div class="who">Kaori</div><div class="poll" role="group" aria-label="${esc(t.pollLabel)}: ${esc(t.pollQ)}"><b>${ic("chat")}${esc(t.pollQ)}</b>${t.pollOpts.map((o) => `<button class="popt" type="button" aria-pressed="false">${esc(o)}</button>`).join("")}</div></div></div>
              ${memberMsg("", t.cm[1][0], t.cm[1][1], "")}
            </div>
            <div class="composer rp-comp">${esc(t.campComposer)}</div>
          </div>
          <ul class="rp-mem" aria-label="${esc(t.members)}">
            <li class="grp">${esc(t.members)}</li>
            <li class="mem">${av("Noah")}Noah</li><li class="mem">${av("Vesna")}Vesna</li><li class="mem">${av("Kaori")}Kaori</li><li class="mem away">${av("Lucas")}Lucas</li>
          </ul>
        </div>
        </div>
        <div class="view" id="v2">
        <div class="rp rp-static">
          <div class="rp-rooms">
            <div class="grp">${esc(t.textRooms)}</div>
            ${t.studioRooms.map((r, i) => `<div class="room${i === 0 ? " on" : ""}">${ic("hash")}${esc(r)}</div>`).join("")}<div class="room">${ic("lock")}${esc(t.studioPrivate)}</div>
            <div class="grp">${esc(t.voiceRooms)}</div>
            <div class="voice-row"><div class="room">${ic("vol")}${esc(t.studioVoice)}</div></div>
            <ul class="lounge"><li class="speaking">${av("Lucas")}<span>Lucas</span></li><li>${av("Ana")}<span>Ana</span></li></ul><p class="share">${ic("device")}${esc(t.screenShare)}</p>
          </div>
          <div class="rp-chat">
            <div class="rp-head">${ic("hash")}${esc(t.studioRooms[0])}<span class="lock" style="margin-left:auto">${ic("lock")}${esc(t.privateBadge)}</span></div>
            <div class="rp-msgs">
              ${memberMsg("", t.sm[0][0], t.sm[0][1], "")}
              <div class="msg botmsg"><span class="av g-gh" aria-hidden="true">${ic("gh")}</span><div><div class="who">GitHub <span class="btag">${esc(t.botTag)}</span></div><p>${esc(t.ghBot)}</p></div></div>
              <div class="msg">${av("Carla")}<div><div class="who">Carla</div><div class="ticket"><span class="tk">${esc(t.ticketTag)}</span><p>${esc(t.ticketText)}</p><span class="tst">${esc(t.ticketOpen)}</span></div></div></div>
              ${memberMsg("", t.sm[1][0], t.sm[1][1], "")}
            </div>
            <div class="composer rp-comp">${esc(t.studioComposer)}</div>
          </div>
          <ul class="rp-mem" aria-label="${esc(t.members)}">
            <li class="grp">${esc(t.members)}</li>
            <li class="mem">${av("Sofia")}Sofia</li><li class="mem">${av("Lucas")}Lucas</li><li class="mem">${av("Ana")}Ana</li><li class="mem away">${av("Carla")}Carla</li>
          </ul>
        </div>
        </div>
      </div>

      <div class="panel" role="tabpanel" id="p-feed" aria-labelledby="t-feed">
        <div class="fp">
          <div class="fp-head">${esc(t.feedTitle)}<span class="lock">${ic("lock")}${esc(t.friendsOnly)}</span></div>
          <div class="stories" aria-hidden="true">
            <div class="story"><span class="av plus">+</span>${esc(t.yourPost)}</div>
            <div class="story">${av("Carla")}Carla</div>
            <div class="story">${av("Lucas")}Lucas</div>
            <div class="story">${av("Sofia")}Sofia</div>
            <div class="story">${av("Noah")}Noah</div>
          </div>
          <article class="post">
            <div class="post-h">${av("Carla")}<div><b>${esc(t.postAuthor)}</b><small>${esc(t.postAgo)}</small></div></div>
            <p>${esc(t.postText)}</p>
            ${scene("sc-night", "16:9 " + t.shapeVideo, "4:03")}
            <div class="post-f"><button class="likebtn" type="button" aria-pressed="false" aria-label="${esc(t.like)}">${ic("thumb")}<span>5</span></button>${esc(t.comments)}</div>
          </article>
        </div>
      </div>

      <div class="panel" role="tabpanel" id="p-market" aria-labelledby="t-market">
        <div class="mp">
          <div class="mp-side">
            <h3>${esc(t.myBots)}</h3>
            <div class="mybot"><span class="ic g-rss">${ic("rss")}</span><div>${esc(t.bots[0].name)}<small>${esc(t.running)}</small></div><button class="switch" type="button" role="switch" aria-checked="true" aria-label="${esc(t.bots[0].name)}"><span></span></button></div>
            <div class="mybot"><span class="ic g-wel">${ic("wel")}</span><div>${esc(t.bots[3].name)}<small>${esc(t.off)}</small></div><button class="switch" type="button" role="switch" aria-checked="false" aria-label="${esc(t.bots[3].name)}"><span></span></button></div>
          </div>
          <div class="mp-main">
            <p>${esc(t.marketIntro)}</p>
            <div class="mp-tiles">
              ${t.bots.map((b) => `<div class="mtile g-${b.id}"><span class="badge">${esc(t.official)}</span><span class="ic">${ic(botIcon[b.id])}</span><div><b>${esc(b.name)}</b><small>${esc(b.line)}</small></div></div>`).join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="panel" role="tabpanel" id="p-profile" aria-labelledby="t-profile">
        <div class="pp">
          <div class="pp-head">${av("Ana")}<div><h3>${esc(t.profileName)}</h3><p>${esc(t.profileHandle)}</p><p>${esc(t.profileBio)}</p></div><span class="btn btn-p" aria-hidden="true">${esc(t.message)}</span></div>
          <div class="pp-tabs" aria-hidden="true"><span>${esc(t.posts)}</span><span>${esc(t.about)}</span></div>
          <div class="jrows">${jrowsFull}</div>
        </div>
      </div>
    </div>
    <div class="panel-cap">
      <p id="invite-cap" aria-live="polite">${esc(t.inviteCaptionIdle)}</p>
      <button class="toggle no-js-hide" id="replay" type="button" style="display:inline-flex">${ic("flip")}${esc(t.replay)}</button>
    </div>
  </div>
</section>

<section class="sec" id="feed" aria-labelledby="feed-h">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="h2" id="feed-h" data-dx>${esc(t.feedSecTitle)}</h2>
      <p class="lead">${esc(t.feedSecLead)}</p>
    </div>
    <div class="feed-tools no-js-hide" style="display:flex"><button class="toggle" id="crop" type="button" aria-pressed="false" aria-controls="jr">${ic("crop")}<span>${esc(t.cropOn)}</span></button></div>
    <figure>
      <div class="jrows" id="jr">${jrowsFull}</div>
      <figcaption class="sr">${esc(t.feedFig)}</figcaption>
    </figure>
  </div>
</section>

<section style="background:var(--bg2)" class="sec" id="bots" aria-labelledby="bots-h">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="h2" id="bots-h" data-dx>${esc(t.botsTitle)}</h2>
      <p class="lead">${esc(t.botsLead)}</p>
    </div>
    <ul class="bots">
      ${t.bots.map((b) => `<li><button class="bot ${b.id}" type="button" aria-expanded="false">
        <span class="bot-in">
          <span class="face g-${b.id}"><span class="ic">${ic(botIcon[b.id])}</span><span><span class="nm">${esc(b.name)}</span><span class="ln">${esc(b.line)}</span></span><span class="more">${ic("flip")}${esc(t.showMore)}</span></span>
          <span class="face back"><dl><div><dt>${esc(t.botReads)}</dt><dd>${esc(b.reads)}</dd></div><div><dt>${esc(t.botPosts)}</dt><dd>${esc(b.does)}</dd></div><div><dt>${esc(t.botConnects)}</dt><dd>${esc(b.connects)}</dd></div><div><dt>${esc(t.botRuns)}</dt><dd class="dev">${ic("device")}${esc(t.botRunsVal)}</dd></div></dl></span>
        </span></button></li>`).join("")}
      <li><a class="bot-more" href="/app/"><span class="ghost" aria-hidden="true"><i></i><i></i><i></i></span><span class="nm">${esc(t.botsMore)}</span><span class="ln">${esc(t.botsMoreText)}</span><span class="cta">${esc(t.botsMoreCta)}</span></a></li>
    </ul>
  </div>
</section>

<section class="sec" aria-labelledby="shots-h">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="h2" id="shots-h" data-dx>${esc(t.screensTitle)}</h2>
      <p class="lead">${esc(t.screensLead)}</p>
    </div>
    <div class="car">
      <div class="car-track" id="car-track" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${esc(t.carLabel)}">
        ${t.slides.map(([k, cap], i, all) => {
          const A = { feed: t.altFeed, profile: t.altProfile, phone: t.altPhone, market: t.altMarket }[k];
          const im = (f, w, h, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="${img(f)}" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${esc(A)}">`;
          const media = k === "feed" ? im("feed.webp", 1280, 800)
            : k === "profile" ? im("profile-dark.webp", 1280, 900, "only-dark") + im("profile-light.webp", 1280, 900, "only-light")
            : k === "phone" ? im("phone.webp", 585, 1170)
            : im("marketplace-dark.webp", 1280, 800, "only-dark") + im("marketplace-light.webp", 1280, 800, "only-light");
          return `<figure class="slide${k === "phone" ? " is-phone" : ""}" role="group" aria-roledescription="slide" aria-label="${esc(t.carSlide(i + 1, all.length))}" id="sl-${i + 1}"><div class="frame">${media}</div><figcaption>${esc(cap)}</figcaption></figure>`;
        }).join("")}
      </div>
      <div class="car-ctl no-js-hide">
        <button class="car-btn" type="button" id="car-prev" aria-controls="car-track" aria-label="${esc(t.carPrev)}">${ic("chev", ' style="transform:scaleX(-1)"')}</button>
        <div class="dots">${t.slides.map((_, i, all) => `<button class="dot" type="button" aria-controls="car-track" aria-label="${esc(t.carDot(i + 1, all.length))}"${i === 0 ? ' aria-current="true"' : ""}><span></span></button>`).join("")}</div>
        <button class="car-btn" type="button" id="car-next" aria-controls="car-track" aria-label="${esc(t.carNext)}">${ic("chev")}</button>
      </div>
    </div>
  </div>
</section>

<section style="background:var(--bg2)" class="sec" id="faq" aria-labelledby="faq-h">
  <div class="wrap">
    <div class="sec-head"><h2 class="h2" id="faq-h" data-dx>${esc(t.faqTitle)}</h2></div>
    <div class="faq">
      ${t.faq.map(([q, a]) => q === "PQ" ? `<details class="qa" id="faq-pq"><summary><span>${esc(t.faqPqQ)}</span><i aria-hidden="true"></i></summary><div class="ans"><p class="lead">${esc(t.pqLead)}</p>
<div class="pq-grid">
      <ol class="steps">
        ${t.pqSteps.map((s, i) => `<li><button class="step" type="button"><span class="n" aria-hidden="true">${i + 1}</span><b><span class="sr">${esc(t.pqStepLabel)} ${i + 1}: </span>${esc(s[0])}</b><span class="d">${esc(s[1])}</span></button></li>`).join("")}
      </ol>
      <figure class="pq-fig">
        <svg class="dg" data-step="3" viewBox="0 0 680 340" role="img" aria-label="${esc(t.pqFig)}">
          <defs><linearGradient id="xw" x1="0" x2="1"><stop offset="0" stop-color="var(--indigo)"/><stop offset="1" stop-color="var(--cyan)"/></linearGradient></defs>
          <g class="obs"><line class="obsl" x1="340" y1="78" x2="340" y2="200"/><circle cx="340" cy="52" r="24"/><use href="#i-eye" x="326" y="38" width="28" height="28" style="color:var(--rose)"/><text class="t-s bad" x="380" y="58">${esc(t.svgRec)}</text></g>
          <path class="lane l1" d="M150 140H530"/>
          <path class="lane l2" d="M150 200H530"/>
          <text class="t-s" x="230" y="128" text-anchor="middle" style="fill:var(--indigo);font-weight:600">X25519</text>
          <text class="t-s" x="230" y="228" text-anchor="middle" style="fill:var(--cyan);font-weight:600">ML-KEM-768</text>
          <path class="crack" d="M332 126l12 9-9 7 13 11"/>
          <text class="t-s bad st3" x="440" y="128" text-anchor="middle">${esc(t.svgBroken)}</text>
          <text class="t-s good st3" x="440" y="228" text-anchor="middle">${esc(t.svgHolds)}</text>
          <circle class="pk pk1" cx="150" cy="140" r="7"/><circle class="pk pk1 b" cx="150" cy="140" r="7"/>
          <circle class="pk pk2" cx="150" cy="200" r="7"/><circle class="pk pk2 b" cx="150" cy="200" r="7"/>
          <rect class="dev" x="20" y="100" width="130" height="140" rx="22"/>
          <rect class="dev" x="530" y="100" width="130" height="140" rx="22"/>
          <rect class="hk hk1 u" x="45" y="140" width="80" height="16" rx="8"/><rect class="hk hk2 d" x="45" y="176" width="80" height="16" rx="8"/>
          <rect class="hk hk1 u" x="555" y="140" width="80" height="16" rx="8"/><rect class="hk hk2 d" x="555" y="176" width="80" height="16" rx="8"/>
          <rect class="xw" x="40" y="156" width="90" height="20" rx="10"/><rect class="xw" x="550" y="156" width="90" height="20" rx="10"/>
          <text class="t-b" x="85" y="270" text-anchor="middle">${esc(t.svgA)}</text>
          <text class="t-b" x="595" y="270" text-anchor="middle">${esc(t.svgB)}</text>
          <text class="t-s xwl" x="85" y="294" text-anchor="middle" style="fill:var(--cyan)">${esc(t.svgKey)}</text>
          <text class="t-s xwl" x="595" y="294" text-anchor="middle" style="fill:var(--cyan)">${esc(t.svgKey)}</text>
          <g class="lockg"><rect x="326" y="284" width="28" height="22" rx="5"/><path d="M332 284v-6a8 8 0 0 1 16 0v6"/><text class="t-s good" x="340" y="330" text-anchor="middle">${esc(t.svgLocked)}</text></g>
        </svg>
        <div class="pq-ctl no-js-hide" style="display:flex"><button class="toggle" id="pqplay" type="button">${ic("flip")}${esc(t.pqPlay)}</button></div>
      </figure>
    </div>
      </div></details>` : `<details class="qa"><summary><span>${esc(q)}</span><i aria-hidden="true"></i></summary><div class="ans"><p>${esc(a)}</p></div></details>`).join("")}
    </div>
  </div>
</section>

<section class="sec" id="source" aria-labelledby="get-h">
  <div class="wrap">
    <div class="sec-head"><h2 class="h2" id="get-h" data-dx>${esc(t.getTitle)}</h2></div>
    <div class="get">
      <a class="plat" href="/app/">${ic("globe")}<b>${esc(t.getWeb)}</b><span>${esc(t.getWebNote)}</span></a>
      <a class="plat" href="${t.downloadHref}">${ic("win")}<b>${esc(t.getWin)}</b><span>${esc(t.getAppNote)}</span></a>
      <a class="plat" href="${t.downloadHref}">${ic("mac")}<b>${esc(t.getMac)}</b><span>${esc(t.getAppNote)}</span></a>
      <div class="plat plat-soon" aria-disabled="true">${ic("linux")}<b>${esc(t.getLinux)}</b><span>${esc(t.getSoon)}</span></div>
      <a class="plat" href="/app/">${ic("phone")}<b>${esc(t.getPhone)}</b><span>${esc(t.getPhoneNote)}</span></a>
    </div>
    <div class="duo">
      <div><h3>${esc(t.srcTitle)}</h3><p>${esc(t.srcText)}</p><a class="btn btn-s" href="https://github.com/magnuslab-sudo/orwell" target="_blank" rel="noopener noreferrer">${ic("code")}${esc(t.srcCta)}</a></div>
    </div>
  </div>
</section>

<section class="sec sup-sec" id="support" aria-labelledby="sup-h">
  <div class="wrap">
    <div class="sup">
      <div class="sup-art" aria-hidden="true">
        <svg viewBox="0 0 220 220" class="cupart">
          <circle cx="110" cy="122" r="92" class="halo"/>
          <g class="steam" fill="none" stroke-width="7" stroke-linecap="round">
            <path class="s1" d="M84 70c-10-12 10-20 0-34"/>
            <path class="s2" d="M110 66c-10-12 10-20 0-34"/>
            <path class="s3" d="M136 70c-10-12 10-20 0-34"/>
          </g>
          <g class="cup">
            <path d="M52 92h116v40a46 46 0 0 1-46 46h-24a46 46 0 0 1-46-46z" class="body"/>
            <path d="M168 104h10a18 18 0 0 1 0 36h-12" fill="none" class="handle" stroke-width="9" stroke-linecap="round"/>
            <rect x="40" y="186" width="140" height="10" rx="5" class="saucer"/>
            <g class="mk"><use href="#i-marca" x="92" y="112" width="36" height="36"/></g>
          </g>
        </svg>
      </div>
      <div class="sup-body">
        <h2 class="h2" id="sup-h" data-dx>${esc(t.supTitle)}</h2>
        ${t.supNote.map((x) => `<p>${esc(x)}</p>`).join("")}
        <a class="btn btn-kofi" href="https://ko-fi.com/orwell_eu" target="_blank" rel="noopener noreferrer">${ic("cup")}${esc(t.kofiCta)}</a>
        <div class="sup-free">
          <h3>${esc(t.supFreeTitle)}</h3>
          <ul>
            <li><a href="https://github.com/magnuslab-sudo/orwell" target="_blank" rel="noopener noreferrer">${ic("star")}${esc(t.supStar)}</a></li>
            <li><a href="https://github.com/magnuslab-sudo/orwell/issues" target="_blank" rel="noopener noreferrer">${ic("bug")}${esc(t.supBug)}</a></li>
            <li class="friend">${ic("heart")}<span>${esc(t.supFriend)}</span><button class="copy no-js-hide" type="button" data-url="https://orwell.pt${self}" data-done="${esc(t.supCopied)}">${esc(t.supCopy)}</button><span class="sr" aria-live="polite" id="copy-live"></span></li>
            <li><a href="/app/">${ic("globe")}${esc(t.supTranslate)}</a></li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</section>
</main>

<!-- The same links as the footer of every other page in this language, in the same order. -->
<footer class="rodape">
  <div class="wrap">
    <div class="rodape-marca"><a class="brand" href="${t.home}" aria-label="Orwell">${ic("marca")}<span>Orwell</span></a><span class="rodape-versao">Orwell %VERSAO% "%NOME_DA_VERSAO%"</span></div>
    <p class="rodape-feito">${esc(t.madeEu)}</p>
    <nav class="rodape-links">
      ${t.footLinks.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join("\n      ")}
      <a href="https://ko-fi.com/orwell_eu" target="_blank" rel="noopener noreferrer">${esc(t.footSupport)}</a>
      <a href="https://mastodon.social/@orwell_eu" target="_blank" rel="me noopener noreferrer">Mastodon</a>
      <a href="mailto:orwell.eu@proton.me">orwell.eu@proton.me</a>
    </nav>
    <nav class="linguas" aria-label="${esc(t.footLang)}">
      ${isEn ? '<a href="/" hreflang="en" aria-current="page">EN</a>' : '<a href="/" hreflang="en" lang="en">EN</a>'}
      <span aria-hidden="true">·</span>
      ${isEn ? '<a href="/pt/" hreflang="pt" lang="pt">PT</a>' : '<a href="/pt/" hreflang="pt" aria-current="page">PT</a>'}
    </nav>
    <p class="rodape-nota">${esc(t.footScripts)}</p>
    <p class="rodape-nota">${esc(t.footDiscord)}</p>
    <p class="rodape-nota"><a href="https://github.com/magnuslab-sudo/orwell" target="_blank" rel="noopener noreferrer">${esc(t.footSource)}</a></p>
    <p class="rodape-nota"><a href="/terceiros.txt">${esc(t.footNotices)}</a></p>
  </div>
</footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- inline styles out
// The policy refuses `style="..."`. Each distinct declaration becomes a class in generated.css.
// The selector repeats the class three times so it outranks the stylesheet's ordinary rules, the
// way the inline style did; `!important` rules (`[hidden]`, the no-JS rules) still win, as they did.
const hoisted = new Map();
function hoist(html) {
  return html.replace(/<([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>/g, (tag, name, attrs, selfClose) => {
    const style = /\sstyle="([^"]*)"/.exec(attrs);
    if (!style) return tag;
    const decl = style[1].trim().replace(/;$/, "");
    const cls = "x-" + createHash("sha256").update(decl).digest("hex").slice(0, 8);
    hoisted.set(cls, decl);
    let rest = attrs.replace(style[0], "");
    rest = /\sclass="/.test(rest) ? rest.replace(/\sclass="([^"]*)"/, (_, c) => ` class="${c} ${cls}"`) : ` class="${cls}"${rest}`;
    return `<${name}${rest}${selfClose ? " /" : ""}>`;
  });
}

/** The two pages and the generated stylesheet, as strings, for this script and for the test. */
export function render() {
  hoisted.clear();
  const pages = [["index.html", page(en, "")], ["pt/index.html", page(pt, "../")]].map(([f, html]) => [f, hoist(html)]);
  for (const [f, html] of pages) {
    if (/\sstyle="/.test(html)) throw new Error(`${f}: an inline style survived`);
    if (/<script(?![^>]*\ssrc=)[^>]*>/.test(html)) throw new Error(`${f}: an inline script`);
  }
  const rules = [...hoisted].sort(([a], [b]) => a.localeCompare(b)).map(([c, d]) => `.${c}.${c}.${c}{${d}}`);
  const css = `/* GENERATED by homepage/build.mjs: the template's one-off inline styles, as classes. Do not edit. */\n${rules.join("\n")}\n`;
  return { pages: Object.fromEntries(pages), css, hoisted: hoisted.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = new URL("../", here);
  const out = render();
  for (const [f, html] of Object.entries(out.pages)) writeFileSync(new URL(f, site), html);
  writeFileSync(new URL("generated.css", here), out.css);
  console.log(`homepage: wrote index.html and pt/index.html (${out.hoisted} hoisted styles)`);
}
