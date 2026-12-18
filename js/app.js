// Clean-room interactive UI & WebGL2 controller for Aero 05 Konfigurator 3D Demo

import {
  SEAT_COLOURS,
  MESH_COLOURS,
  FRAME_COLOURS,
  BASE_FINISHES,
  buildRendererConfig,
} from "./materials.js?v=2";
import { parseGLB } from "./glb.js?v=2";
import { ChairStudioRenderer } from "./renderer.js?v=2";

(async () => {
  "use strict";

  const PALETTES = {
    seat: SEAT_COLOURS,
    back: MESH_COLOURS,
    frame: FRAME_COLOURS,
    baseFinish: BASE_FINISHES,
  };

  const values = {
    seat: SEAT_COLOURS.map((c) => c.hex),
    fabric: ["weave", "plain", "leather"],
    back: MESH_COLOURS.map((c) => c.hex),
    frame: FRAME_COLOURS.map((c) => c.hex),
    headrest: ["on", "off"],
    baseStyle: ["arch", "linear"],
    baseFinish: BASE_FINISHES.map((c) => c.hex),
    casterStyle: ["hollow", "hooded"],
    angle: ["hero", "front", "side", "back", "detail"],
  };
  const keys = Object.keys(values);
  const defaults = Object.freeze({
    seat: "#343638",
    fabric: "weave",
    back: "#343a39",
    frame: "#24282a",
    headrest: "on",
    baseStyle: "arch",
    baseFinish: "#c8cdd3",
    casterStyle: "hollow",
    angle: "hero",
  });
  const languages = ["pl", "en"];

  const change = (current, key, value) =>
    Object.hasOwn(values, key) && values[key].includes(value)
      ? { ...current, [key]: value }
      : current;

  function encode(current, lang) {
    const digits = keys.map((k) => values[k].indexOf(current[k])).join("");
    return `#a1-${digits}-${lang}`;
  }

  function decode(hash) {
    const m = /^#a1-([0-9]{9})-(pl|en)$/.exec(hash || "");
    if (!m) return null;
    const out = {};
    for (const [i, k] of keys.entries()) {
      const idx = Number(m[1][i]);
      if (idx >= values[k].length) return null;
      out[k] = values[k][idx];
    }
    return { state: out, language: m[2] };
  }

  const byId = (id) => document.getElementById(id);
  const all = (sel) => [...document.querySelectorAll(sel)];
  const listen = (id, fn) => byId(id).addEventListener("click", fn);

  const texts = all("[data-en]").map((el) => [el, el.textContent, el.dataset.en]);
  const labels = all("[data-label]").map((el) => [el, el.getAttribute("aria-label"), el.dataset.label]);
  const tabs = all('[role="tab"]');
  const poses = all(".poses button");
  const projects = all(".project");
  const canvas = byId("chair");
  const studio = byId("studio");
  const loader = byId("stageLoader");
  const compareDialog = byId("compareDialog");
  const compareRange = byId("compareRange");
  const saveDialog = byId("saveDialog");
  const gallery = byId("gallery");

  const initial = decode(location.hash);
  let state = initial ? initial.state : { ...defaults };
  let language = initial?.language || "pl";
  let renderer = null;
  let metricsData = null;
  let activeProject = 0;
  let toastTimer = null;

  const t = (pl, en) => (language === "pl" ? pl : en);
  const colourName = (field, hex) => {
    const item = PALETTES[field]?.find((c) => c.hex === hex);
    return item ? (language === "pl" ? item.pl : item.en) : hex;
  };

  function toast(text) {
    clearTimeout(toastTimer);
    byId("toast").textContent = text;
    toastTimer = setTimeout(() => {
      byId("toast").textContent = "";
    }, 1800);
  }

  function invalidateLink() {
    if (!/^#a1-/.test(location.hash)) return;
    if (location.hash === encode(state, language)) return;
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch {
      /* Ignore inside restricted embeds */
    }
  }

  function pushRendererState() {
    if (!renderer) return;
    renderer.setConfig(buildRendererConfig(state));
  }

  function sync() {
    invalidateLink();
    byId("seatValue").textContent = colourName("seat", state.seat);
    byId("backValue").textContent = colourName("back", state.back);
    byId("frameValue").textContent = colourName("frame", state.frame);
    byId("baseFinishValue").textContent = colourName("baseFinish", state.baseFinish);

    for (const radio of all('.panel input[type="radio"]')) {
      radio.checked = radio.value === state[radio.name];
    }
    byId("fabric").value = state.fabric;
    byId("seat").classList.toggle("woven", state.fabric === "weave");
    pushRendererState();
  }

  function syncExpand() {
    const expanded = studio.classList.contains("expanded");
    const button = byId("expand");
    button.setAttribute("aria-pressed", String(expanded));
    button.setAttribute("aria-label", expanded ? t("Zmniejsz widok", "Exit expanded view") : t("Powiększ widok", "Expand view"));
    button.title = button.getAttribute("aria-label");
    button.querySelector("use").setAttribute("href", expanded ? "#i-shrink" : "#i-expand");
  }

  function syncComparison() {
    if (!metricsData) return;
    const orig = metricsData.before;
    const opt = metricsData.after;
    const locale = t("pl-PL", "en-GB");
    const percent = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
      signDisplay: "exceptZero",
    });

    byId("originalTriangles").textContent = orig.triangles.toLocaleString(locale);
    byId("optimizedTriangles").textContent = opt.triangles.toLocaleString(locale);
    const fmtMB = (b) => (b / 1e6).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MB";
    byId("originalSize").textContent = fmtMB(orig.bytes);
    byId("originalSize").title = orig.bytes.toLocaleString(locale) + " B";
    byId("optimizedSize").textContent = fmtMB(opt.bytes);
    byId("optimizedSize").title = opt.bytes.toLocaleString(locale) + " B";
    byId("triangleReduction").textContent = percent.format(opt.triangles / orig.triangles - 1).replace("-", "−");
    byId("sizeReduction").textContent = percent.format(opt.bytes / orig.bytes - 1).replace("-", "−");
    showSplit();
  }

  function translate(lang) {
    language = lang;
    document.documentElement.lang = lang;
    document.title = "Aero 05 — " + t("Konfigurator 3D", "3D configurator");
    for (const code of languages) byId(code).setAttribute("aria-pressed", String(code === lang));
    for (const [el, pl, en] of texts) el.textContent = t(pl, en);
    for (const [el, pl, en] of labels) el.setAttribute("aria-label", t(pl, en));
    for (const tool of all(".tool")) tool.title = tool.getAttribute("aria-label");
    for (const input of all(".palette input")) {
      const lbl = colourName(input.name, input.value);
      input.setAttribute("aria-label", lbl);
      input.parentElement.title = lbl;
    }
    sync();
    syncExpand();
    syncComparison();
  }

  // Build circular swatches dynamically
  for (const [field, entries] of Object.entries(PALETTES)) {
    const host = byId(field);
    for (const entry of entries) {
      const label = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = field;
      radio.value = entry.hex;
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.setProperty("--tone", entry.hex);
      const [r, g, b] = entry.hex.slice(1).match(/../g).map((c) => parseInt(c, 16));
      swatch.style.setProperty("--tick", r * 0.299 + g * 0.587 + b * 0.114 > 148 ? "#202725" : "#fff");
      const check = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const use = document.createElementNS(check.namespaceURI, "use");
      use.setAttribute("href", "#i-check");
      check.setAttribute("aria-hidden", "true");
      check.append(use);
      swatch.append(check);
      label.append(radio, swatch);
      host.append(label);
    }
  }

  // Tabs
  function showTab(tab) {
    for (const other of tabs) {
      other.setAttribute("aria-selected", String(other === tab));
      other.tabIndex = other === tab ? 0 : -1;
      byId(other.getAttribute("aria-controls")).hidden = other !== tab;
    }
    tab.focus({ preventScroll: true });
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => showTab(tab));
    tab.addEventListener("keydown", (event) => {
      const direction = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: tabs.length - 1 - index }[event.key];
      if (direction === undefined) return;
      event.preventDefault();
      showTab(tabs[(index + direction + tabs.length) % tabs.length]);
    });
  });

  document.querySelector(".panel").addEventListener("change", ({ target }) => {
    const key = target.name || target.id;
    state = change(state, key, target.value);
    sync();
  });

  function markPose(name) {
    for (const button of poses) button.setAttribute("aria-pressed", String(name === button.dataset.pose));
  }

  function pose(name) {
    state = change(state, "angle", name === "reset" ? "hero" : name);
    invalidateLink();
    markPose(name === "reset" ? "hero" : state.angle);
    renderer?.setPose(name);
  }

  for (const button of all("[data-pose]")) {
    button.addEventListener("click", () => pose(button.dataset.pose));
  }
  for (const button of all("[data-zoom]")) {
    button.addEventListener("click", () => renderer?.zoomBy(button.dataset.zoom === "in" ? 1.16 : 1 / 1.16));
  }
  listen("spin", () => {
    const btn = byId("spin");
    const next = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(next));
    renderer?.setAutoSpin(next);
  });

  function expand(on) {
    studio.classList.toggle("expanded", on);
    for (const el of all(".masthead,.panel,.notice,.work")) el.inert = on;
    syncExpand();
    byId("expand").focus({ preventScroll: true });
    window.dispatchEvent(new Event("resize"));
  }
  listen("expand", () => expand(!studio.classList.contains("expanded")));
  document.addEventListener("keydown", (event) => {
    if (studio.classList.contains("expanded") && event.key === "Escape") expand(false);
  });

  listen("reset", () => {
    state = { ...defaults };
    byId("spin").setAttribute("aria-pressed", "false");
    renderer?.setAutoSpin(false);
    sync();
    pose("reset");
    toast(t("Przywrócono ustawienia początkowe.", "Default configuration restored."));
  });

  for (const code of languages) listen(code, () => translate(code));

  window.addEventListener("hashchange", () => {
    const restored = decode(location.hash);
    if (!restored) {
      if (location.hash) toast(t("Nieprawidłowy kod konfiguracji.", "Invalid configuration code."));
      return;
    }
    state = restored.state;
    translate(restored.language);
    pose(state.angle);
    if (saveDialog.open) fillSummary();
  });

  // Save configuration (Summary TXT + Copy Link only — no GLB or PNG export)
  function items() {
    const seatMatText = byId("fabric").selectedOptions[0].textContent;
    const variant = (name) => document.querySelector(`input[name="${name}"]:checked + span`).textContent;
    const baseText = `${variant("baseStyle")} · ${colourName("baseFinish", state.baseFinish)}`;
    return [
      [byId("seatLabel").textContent, `${colourName("seat", state.seat)} · ${seatMatText}`, state.seat],
      [byId("backLabel").textContent, `${colourName("back", state.back)} · ${t("Siatka", "Mesh")}`, state.back],
      [byId("frameLabel").textContent, colourName("frame", state.frame), state.frame],
      [byId("headrestLabel").textContent, variant("headrest"), null],
      [byId("baseLabel").textContent, baseText, state.baseFinish],
      [byId("castersLabel").textContent, variant("casterStyle"), null],
    ];
  }

  function fillSummary() {
    const summary = byId("summary");
    summary.replaceChildren();
    byId("message").textContent = "";
    for (const [label, value, tone] of items()) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      if (tone) {
        const sample = document.createElement("i");
        sample.style.background = tone;
        dd.append(sample);
      }
      dd.append(value);
      summary.append(dt, dd);
    }
    const local = !["http:", "https:"].includes(location.protocol);
    byId("shareLabel").textContent = local
      ? t("Kod do wklejenia po adresie pliku", "Code to append to the file address")
      : t("Link do konfiguracji", "Configuration link");
    byId("address").value = (local ? "" : location.origin + location.pathname) + encode(state, language);
  }

  listen("save", () => {
    fillSummary();
    const hash = encode(state, language);
    if (location.hash !== hash) {
      try {
        history.replaceState(null, "", hash);
      } catch {
        /* Ignore */
      }
    }
    saveDialog.showModal();
  });

  listen("address", () => byId("address").select());
  listen("copy", async () => {
    const field = byId("address");
    try {
      await navigator.clipboard.writeText(field.value);
      byId("message").textContent = t("Skopiowano do schowka.", "Copied to clipboard.");
    } catch {
      field.focus();
      field.select();
      byId("message").textContent = t("Skopiuj zaznaczony tekst ręcznie.", "Copy the selected text manually.");
    }
  });

  listen("description", () => {
    const lines = items().map(([label, value, tone]) =>
      label + " — " + value + (tone ? ` (${tone.toUpperCase()})` : "")
    );
    const tris = renderer ? renderer.getActiveTriangleCount() : 51754;
    const text = [
      "Aero 05 — Konfigurator 3D Demo",
      t("Podsumowanie konfiguracji", "Configuration summary"),
      "",
      ...lines,
      `${t("Aktywne trójkąty", "Active triangles")} — ${tris}`,
      "",
      byId("modelNote").textContent,
      "",
      encode(state, language),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Aero-05-" + encode(state, language).slice(4) + ".txt";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    byId("message").textContent = t("Przygotowano plik TXT.", "File ready — TXT.");
  });

  const compactHeader = matchMedia("(max-width: 860px)");
  function placeComparison() {
    const button = byId("compare");
    if (compactHeader.matches) document.querySelector(".notice").append(button);
    else byId("toWork").before(button);
  }
  placeComparison();
  compactHeader.addEventListener("change", placeComparison);

  // Comparison modal slider
  function showSplit() {
    const value = compareRange.valueAsNumber;
    compareRange.parentElement.style.setProperty("--split", value + "%");
    byId("beforeLabel").hidden = value < 32;
    byId("afterLabel").hidden = value > 68;
    compareRange.setAttribute(
      "aria-valuetext",
      t(`Przed ${value}%, po ${100 - value}%`, `Before ${value}%, after ${100 - value}%`)
    );
  }
  compareRange.addEventListener("input", showSplit);
  listen("compare", () => {
    for (const img of all(".comparison-view img:not([src])")) {
      img.addEventListener("error", () => {
        compareRange.parentElement.hidden = byId("compareHint").hidden = true;
        byId("compareError").hidden = false;
      });
      img.src = img.dataset.src;
    }
    showSplit();
    compareDialog.showModal();
  });

  for (const dialog of [gallery, saveDialog, compareDialog]) {
    dialog.querySelector(".close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        dialog.close();
      }
    });
  }

  function setProject(index) {
    activeProject = (index + projects.length) % projects.length;
    const project = projects[activeProject];
    byId("currentImage").src = project.querySelector("img").src;
    byId("currentCaption").textContent = project.querySelector(".caption").textContent;
  }
  projects.forEach((project, index) =>
    project.addEventListener("click", () => {
      setProject(index);
      gallery.showModal();
    })
  );
  listen("previous", () => setProject(activeProject - 1));
  listen("next", () => setProject(activeProject + 1));
  gallery.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") setProject(activeProject - 1);
    if (event.key === "ArrowRight") setProject(activeProject + 1);
  });

  const scrollMode = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
  listen("toWork", () => {
    byId("workTitle").focus({ preventScroll: true });
    byId("workTitle").scrollIntoView({ behavior: scrollMode(), block: "center" });
  });
  listen("toTop", () => {
    byId("toWork").focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: scrollMode() });
  });

  translate(language);
  markPose(initial ? state.angle : "hero");
  if (!initial && /^#a1-/.test(location.hash)) {
    toast(t("Nieprawidłowy kod. Wyświetlamy wariant początkowy.", "Invalid code. Showing default configuration."));
  }

  // Test helper hook matching DEMO harness auditability
  window.__aeroDemo = {
    ready: false,
    getWebGLInfo: () => {
      if (!renderer) return null;
      const gl = renderer.gl;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
        triangles: renderer.getActiveTriangleCount(),
      };
    },
    getStats: () => ({
      activeTriangles: renderer ? renderer.getActiveTriangleCount() : 0,
      hasDownloadPng: Boolean(byId("snapshot")),
      hasDownloadGlb: Boolean(byId("model")),
      state: { ...state },
      language,
    }),
    setCamera: (view) => renderer?.setCameraView(view, true),
  };

  function loadImageUrl(url) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(`Failed to load ${url}`));
      im.src = url;
    });
  }

  try {
    renderer = new ChairStudioRenderer(canvas);
    renderer.onInteract = () => markPose(null);
    renderer.onSpinStop = () => byId("spin").setAttribute("aria-pressed", "false");

    const [metricsResp, glbResp, aoImg] = await Promise.all([
      fetch("assets/metrics.json?v=2"),
      fetch("assets/aero05_optimized.glb?v=2"),
      loadImageUrl("assets/aero05_ao.png?v=2"),
    ]);
    if (!metricsResp.ok) throw new Error(`metrics.json HTTP ${metricsResp.status}`);
    if (!glbResp.ok) throw new Error(`aero05_optimized.glb HTTP ${glbResp.status}`);

    metricsData = await metricsResp.json();
    const glbBuf = await glbResp.arrayBuffer();
    const parsed = await parseGLB(glbBuf);

    renderer.loadChair(parsed, aoImg);
    renderer.setPose(state.angle, true);
    pushRendererState();
    syncComparison();
    loader.classList.add("hidden");
    window.__aeroDemo.ready = true;

    let lastTs = performance.now();
    function tick(now) {
      const dt = Math.min(0.05, (now - lastTs) * 0.001);
      lastTs = now;
      renderer.resizeToDisplay(2);
      renderer.renderFrame(dt);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  } catch (err) {
    console.error("Aero 05 viewer initialization failed:", err);
    loader.classList.add("hidden");
    byId("reference").src = "compare/optimized.webp";
    byId("reference").hidden = false;
    byId("unavailable").hidden = false;
    canvas.hidden = true;
  }
})();
