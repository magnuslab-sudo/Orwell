// The homepage demos. Loaded as a module from this origin (the site policy has no inline script).
// Without JavaScript every demo has a static fallback (see `html:not(.js)` in style.css).
(() => {
  const d = document, root = d.documentElement;
  const T = JSON.parse(d.body.dataset.texts || "{}");
  const RM = matchMedia("(prefers-reduced-motion: reduce)");
  const K = () => (RM.matches ? 2.6 : 1);
  const $ = (s, c = d) => c.querySelector(s), $$ = (s, c = d) => [...c.querySelectorAll(s)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * K()));

  /* headings decrypt as you scroll: progress follows the scroll position, both ways */
  const GL = "#$%&*+<=>?@/{}[]~^ABCDEFXYZabcdefxyz0123456789";
  const rg = () => GL[(Math.random() * GL.length) | 0];
  const sd = !!(window.CSS && CSS.supports && CSS.supports("animation-timeline: view()"));
  const t0 = performance.now();
  const dxs = $$("[data-dx]").map((h) => {
    const sr = d.createElement("span"); sr.className = "sr";
    h.childNodes.forEach((n) => sr.append(n.cloneNode(true)));
    const vis = d.createElement("span"); vis.setAttribute("aria-hidden", "true");
    const chars = [];
    const conv = (node, into) => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) {
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { into.append(part); return; }
            const w = d.createElement("span"); w.className = "dx-w";
            for (const ch of part) { const c = d.createElement("span"); c.className = "dx-c"; c.textContent = ch; w.append(c); chars.push(c); }
            into.append(w);
          });
        } else if (n.nodeType === 1) { const e = n.cloneNode(false); conv(n, e); into.append(e); }
      }
    };
    conv(h, vis); h.replaceChildren(sr, vis);
    const n = chars.length;
    chars.forEach((c, i) => {
      c._t = 0.03 + (i / Math.max(1, n - 1)) * 0.8 + Math.random() * 0.15;
      if (Math.random() < (RM.matches ? 0.6 : 0.35)) c.classList.add("xb");
      if (Math.random() < 0.3) c.classList.add("xl");
      c.dataset.g = rg();
    });
    return { h, chars, intro: h.dataset.dx === "intro", delay: +(h.dataset.dxDelay || 300) };
  });
  const prog = (o) => {
    if (o.intro) return Math.max(0, Math.min(1, (performance.now() - t0 - o.delay * K()) / (1600 * K())));
    if (sd) { const v = parseFloat(getComputedStyle(o.h).getPropertyValue("--dxp")); if (!isNaN(v)) return v; }
    const r = o.h.getBoundingClientRect(), vh = innerHeight, X = RM.matches ? 0.62 : 0.5;
    return Math.max(0, Math.min(1, (vh - r.top) / (X * (vh + r.height))));
  };
  const render = (o, tick) => {
    const p = prog(o); let pending = false;
    for (const c of o.chars) {
      const s = p < c._t;
      if (s !== c._s) { c._s = s; c.classList.toggle("s", s); }
      if (s) { pending = true; if (tick && Math.random() < (RM.matches ? 0.12 : 0.35)) c.dataset.g = rg(); }
    }
    o.h.dataset.p = p.toFixed(2);
    return pending;
  };
  const live = new Set(); let raf = 0, lastTick = 0;
  const loop = (now) => {
    raf = 0; const tick = now - lastTick > (RM.matches ? 420 : 70); if (tick) lastTick = now;
    let again = false; for (const o of live) if (render(o, tick)) again = true;
    if (again) raf = requestAnimationFrame(loop);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const dio = new IntersectionObserver((es) => es.forEach((e) => {
    const o = dxs.find((x) => x.h === e.target);
    if (e.isIntersecting) live.add(o); else { live.delete(o); render(o, false); }
    kick();
  }), { rootMargin: "10% 0px 10% 0px" });
  dxs.forEach((o) => { render(o, false); dio.observe(o.h); });
  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", kick);

  /* hearts on the group bubbles */
  $$(".heart").forEach((b) => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on);
    if (!on) return;
    for (let i = 0; i < 3; i++) {
      const f = d.createElementNS("http://www.w3.org/2000/svg", "svg");
      f.setAttribute("class", "fly"); f.setAttribute("aria-hidden", "true");
      f.style.setProperty("--dx", (i - 1) * 18 + "px"); f.style.setProperty("--hf", "currentColor"); f.style.animationDelay = i * 90 * K() + "ms";
      f.innerHTML = '<use href="#i-heart"/>'; b.append(f);
      f.addEventListener("animationend", () => f.parentNode && f.parentNode.removeChild(f));
    }
  }));

  /* parallax-lite on the hero bars */
  const bars = $$(".hero-bars i");
  let ticking = false;
  const par = () => { const y = scrollY, f = RM.matches ? 0.25 : 1; bars.forEach((b, i) => { b.style.transform = `translate3d(${-y * (0.04 + i * 0.025) * f}px,${y * (0.1 + (i % 3) * 0.06) * f}px,0)`; }); ticking = false; };
  addEventListener("scroll", () => { if (!ticking && scrollY < 1400) { ticking = true; requestAnimationFrame(par); } }, { passive: true });

  /* 1. the seam: members' view vs server's view */
  const st = $(".stage"), seam = $(".seam", st);
  let val = 100, user = false, drag = false;
  const set = (v) => { val = Math.max(0, Math.min(100, v)); st.style.setProperty("--seam", val + "%"); const s = Math.round(100 - val); seam.setAttribute("aria-valuenow", String(s)); seam.setAttribute("aria-valuetext", T.seamValue.replace("{n}", String(s))); };
  set(100);
  const fromX = (x) => { const r = st.getBoundingClientRect(); set(((x - r.left) / r.width) * 100); };
  st.addEventListener("pointerdown", (e) => { if (e.button) return; user = true; drag = true; st.classList.remove("anim"); fromX(e.clientX); try { st.setPointerCapture(e.pointerId); } catch (_) {} });
  st.addEventListener("pointermove", (e) => { if (drag) fromX(e.clientX); });
  const end = () => { drag = false; };
  st.addEventListener("pointerup", end); st.addEventListener("pointercancel", end);
  seam.addEventListener("keydown", (e) => {
    const m = { ArrowLeft: 5, ArrowDown: 5, ArrowRight: -5, ArrowUp: -5, PageUp: -20, PageDown: 20, Home: 100, End: 0 };
    if (!(e.key in m)) return; e.preventDefault(); user = true; st.classList.add("anim");
    if (e.key === "Home" || e.key === "End") set(m[e.key]); else set(val + m[e.key]);
  });
  (async () => { st.classList.add("anim"); await wait(700); if (user) return; set(30); await wait(1300); if (user) return; set(55); await wait(1000); if (!user) st.classList.remove("anim"); })();

  /* 2. tabs */
  const tabs = $$('[role="tab"]');
  const show = (t, focus) => {
    tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $("#" + x.getAttribute("aria-controls")).hidden = !on; });
    if (focus) t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => show(t));
    t.addEventListener("keydown", (e) => {
      const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (n) { e.preventDefault(); show(tabs[(i + n + tabs.length) % tabs.length], true); }
      if (e.key === "Home") { e.preventDefault(); show(tabs[0], true); }
      if (e.key === "End") { e.preventDefault(); show(tabs[tabs.length - 1], true); }
    });
  });
  show(tabs[0]);

  /* 3. rooms demo: messages arrive, a reaction, people go offline, the invite */
  const rp = $(".rp"), cap = $("#invite-cap"), inv = $(".invite"), typing = $(".typing");
  const msgs = $$(".rp-msgs .msg[data-seq]"), react = $(".react"), mira = $("#mira"), sysJ = $("#sys-join"), sysOff = $("#sys-off");
  let run = 0, joined = false;
  const reset = () => {
    run++; joined = false;
    msgs.forEach((m) => { m.classList.add("wait"); m.classList.remove("in"); });
    react.classList.add("wait"); react.classList.remove("in");
    mira.hidden = true; mira.classList.remove("new"); sysJ.hidden = true; sysOff.hidden = true;
    $$(".mem[data-off]").forEach((m) => m.classList.remove("away"));
    inv.removeAttribute("aria-disabled"); inv.classList.remove("pulse");
    typing.innerHTML = ""; cap.textContent = T.inviteCaptionIdle;
  };
  const play = async () => {
    reset(); const me = run;
    for (const m of msgs) {
      if (m.dataset.seq === "3") { typing.innerHTML = T.typing + "<i></i><i></i><i></i>"; await wait(1100); typing.innerHTML = ""; }
      else await wait(800);
      if (me !== run || joined) return;
      m.classList.remove("wait"); m.classList.add("in");
      if (m.dataset.seq === "2") { await wait(500); if (me !== run) return; react.classList.remove("wait"); react.classList.add("in"); }
    }
    await wait(1200); if (me !== run || joined) return;
    for (const m of $$(".mem[data-off]")) { m.classList.add("away"); await wait(260); if (me !== run || joined) return; }
    sysOff.hidden = false; inv.classList.add("pulse");
  };
  inv.addEventListener("click", () => {
    if (joined) return; joined = true; run++;
    msgs.forEach((m) => { m.classList.remove("wait"); }); react.classList.remove("wait");
    $$(".mem[data-off]").forEach((m) => m.classList.add("away")); sysOff.hidden = false; typing.innerHTML = "";
    inv.classList.remove("pulse"); inv.setAttribute("aria-disabled", "true");
    mira.hidden = false; mira.classList.add("new"); sysJ.hidden = false;
    cap.textContent = T.inviteCaptionDone;
  });
  $("#replay").addEventListener("click", play);
  reset();
  const rio = new IntersectionObserver((es) => { if (es[0].isIntersecting) { play(); rio.disconnect(); } }, { threshold: 0.35 });
  rio.observe(rp);

  /* voice */
  const vj = $("#vjoin"), vbar = $(".vbar"), vme = $("#vme"), vmute = $("#vmute"), vleave = $("#vleave");
  vj.addEventListener("click", () => { vbar.hidden = false; vme.hidden = false; vj.hidden = true; rp.classList.add("has-voice"); vmute.focus(); });
  vmute.addEventListener("click", () => { const p = vmute.getAttribute("aria-pressed") !== "true"; vmute.setAttribute("aria-pressed", p); vmute.setAttribute("aria-label", p ? T.unmute : T.mute); vme.classList.toggle("speaking", !p); });
  vleave.addEventListener("click", () => { vbar.hidden = true; vme.hidden = true; vj.hidden = false; rp.classList.remove("has-voice"); vj.focus(); });

  /* small toggles inside the mockups */
  $$(".switch").forEach((s) => s.addEventListener("click", () => {
    const on = s.getAttribute("aria-checked") !== "true"; s.setAttribute("aria-checked", on);
    const st2 = s.parentElement.querySelector("small"); if (st2) st2.textContent = on ? T.running : T.off;
  }));
  $$(".likebtn").forEach((b) => b.addEventListener("click", () => {
    const p = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", p);
    const n = b.querySelector("span"); n.textContent = String(+n.textContent + (p ? 1 : -1));
  }));

  /* tell a friend: copy the link */
  $$(".copy").forEach((b) => b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(b.dataset.url); } catch (e) {}
    const was = b.textContent; b.textContent = b.dataset.done; b.classList.add("done");
    const lv = $("#copy-live"); if (lv) lv.textContent = b.dataset.done;
    setTimeout(() => { b.textContent = was; b.classList.remove("done"); }, 2400 * K());
  }));

  /* community switcher in the live app */
  const rbs = $$(".rbtn");
  const showView = (b) => rbs.forEach((x) => { const on = x === b; x.setAttribute("aria-pressed", on); $("#" + x.dataset.view).hidden = !on; });
  rbs.forEach((x) => x.addEventListener("click", () => showView(x)));
  if (rbs.length) showView(rbs[0]);
  /* poll: pick one option */
  $$(".poll").forEach((p) => { const os = $$(".popt", p); os.forEach((o) => o.addEventListener("click", () => os.forEach((x) => x.setAttribute("aria-pressed", x === o)))); });

  /* 4. bots flip */
  $$(".bot").forEach((b) => b.addEventListener("click", () => b.setAttribute("aria-expanded", b.getAttribute("aria-expanded") !== "true")));

  /* 5. crop toggle */
  const ct = $("#crop"), jr = $("#jr");
  ct.addEventListener("click", () => { const on = ct.getAttribute("aria-pressed") !== "true"; ct.setAttribute("aria-pressed", on); jr.classList.toggle("cropped", on); $("span", ct).textContent = on ? T.cropOff : T.cropOn; });

  /* 7. carousel: native scroll-snap track, plus buttons, dots and keys */
  const tr = $("#car-track"), sls = $$(".slide", tr), dots = $$(".dot"), pv = $("#car-prev"), nx = $("#car-next");
  let cs = 0;
  const goTo = (i) => { i = Math.max(0, Math.min(sls.length - 1, i)); tr.scrollTo({ left: sls[i].offsetLeft - tr.offsetLeft - 2, behavior: RM.matches ? "auto" : "smooth" }); };
  const mark = (i) => {
    cs = i;
    dots.forEach((dt, k) => { if (k === i) dt.setAttribute("aria-current", "true"); else dt.removeAttribute("aria-current"); });
    pv.setAttribute("aria-disabled", i === 0); nx.setAttribute("aria-disabled", i === sls.length - 1);
  };
  const cio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) mark(sls.indexOf(e.target)); }), { root: tr, threshold: 0.6 });
  sls.forEach((s) => cio.observe(s));
  pv.addEventListener("click", () => goTo(cs - 1));
  nx.addEventListener("click", () => goTo(cs + 1));
  dots.forEach((dt, k) => dt.addEventListener("click", () => goTo(k)));
  tr.addEventListener("keydown", (e) => {
    const m = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (m) { e.preventDefault(); goTo(cs + m); }
    if (e.key === "Home") { e.preventDefault(); goTo(0); }
    if (e.key === "End") { e.preventDefault(); goTo(sls.length - 1); }
  });
  mark(0);

  /* 6. post-quantum steps */
  const dg = $(".dg"), steps = $$(".step");
  let pqRun = 0;
  const go = (n) => { dg.dataset.step = n; steps.forEach((s, i) => { if (i + 1 === n) s.setAttribute("aria-current", "step"); else s.removeAttribute("aria-current"); }); };
  const pqPlay = async () => { const me = ++pqRun; for (const n of [1, 2, 3]) { go(n); await wait(n === 3 ? 0 : 3200); if (me !== pqRun) return; } };
  steps.forEach((s, i) => s.addEventListener("click", () => { pqRun++; go(i + 1); }));
  $("#pqplay").addEventListener("click", pqPlay);
  go(1);
  const det = dg.closest("details");
  if (det) det.addEventListener("toggle", () => { if (det.open) pqPlay(); else pqRun++; });
})();
