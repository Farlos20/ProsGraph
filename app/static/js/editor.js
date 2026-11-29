(() => {
  "use strict";

  const MAX_FULL = 4096;     // maior lado da imagem exportada
  const MAX_PREVIEW = 1400;  // maior lado da prévia em tela

  const DEFAULTS = { brilho: 0, contraste: 0, saturacao: 0, matiz: 0, temperatura: 0, tonalidade: 0, nitidez: 0, vinheta: 0 };

  const PRESETS = {
    "Original": {},
    "Vívido": { contraste: 15, saturacao: 35, nitidez: 20 },
    "Quente": { temperatura: 35, saturacao: 10, brilho: 4 },
    "Frio": { temperatura: -35, contraste: 8 },
    "Cinema": { contraste: 22, saturacao: -12, temperatura: -12, tonalidade: 8, vinheta: 35 },
    "P&B": { saturacao: -100, contraste: 18, nitidez: 15 },
    "Suave": { contraste: -12, brilho: 6, saturacao: -8 },
  };

  const GROUPS = [
    { id: "filtros", label: "Filtros" },
    { id: "luz", label: "Luz", items: [
      ["brilho", "Brilho", -100, 100],
      ["contraste", "Contraste", -100, 100],
    ] },
    { id: "cor", label: "Cor", items: [
      ["saturacao", "Saturação", -100, 100],
      ["matiz", "Matiz", -180, 180, "hue"],
      ["temperatura", "Temperatura", -100, 100, "temp"],
      ["tonalidade", "Tom (verde e magenta)", -100, 100, "tint"],
    ] },
    { id: "detalhe", label: "Detalhe", items: [
      ["nitidez", "Nitidez", 0, 100],
      ["vinheta", "Vinheta", 0, 100],
    ] },
  ];

  const $ = (s) => document.querySelector(s);
  const app = $("#app"), canvas = $("#canvas"), wrap = $("#canvas-wrap");
  const dropzone = $("#dropzone"), fileInput = $("#file"), stage = $("#stage");
  const btnDownload = $("#btn-download"), btnReset = $("#btn-reset"), btnNew = $("#btn-new"), btnCompare = $("#btn-compare");
  const quality = $("#quality"), qOut = $("#q-out"), toastEl = $("#toast");

  let params = { ...DEFAULTS };
  let full = null, base = null, ctx = null, fileName = "foto";
  let showOriginal = false, raf = 0, toastTimer = 0;

  /* ---------- Painel ---------- */
  function buildPanel() {
    const tabs = $("#tabs"), body = $("#tab-body");
    GROUPS.forEach((g, i) => {
      const tab = document.createElement("button");
      tab.className = "tab"; tab.type = "button"; tab.id = "tab-" + g.id;
      tab.setAttribute("role", "tab"); tab.setAttribute("aria-controls", "pane-" + g.id);
      tab.textContent = g.label;
      tab.addEventListener("click", () => selectTab(g.id));
      tabs.appendChild(tab);

      const pane = document.createElement("div");
      pane.id = "pane-" + g.id; pane.setAttribute("role", "tabpanel"); pane.setAttribute("aria-labelledby", tab.id);
      if (g.id === "filtros") {
        const chips = document.createElement("div"); chips.className = "chips"; chips.id = "chips";
        Object.keys(PRESETS).forEach((name) => {
          const b = document.createElement("button");
          b.className = "chip"; b.type = "button"; b.textContent = name; b.dataset.preset = name;
          b.addEventListener("click", () => applyPreset(name));
          chips.appendChild(b);
        });
        pane.appendChild(chips);
        const hint = document.createElement("p");
        hint.className = "hint";
        hint.textContent = "Escolha um filtro e refine nas abas Luz, Cor e Detalhe. Toque duas vezes no nome de um ajuste para zerá-lo.";
        pane.appendChild(hint);
      } else {
        g.items.forEach(([key, label, min, max, track]) => {
          const row = document.createElement("div"); row.className = "row";
          row.innerHTML = `<div class="row-head"><label for="s-${key}" title="Toque duas vezes para zerar">${label}</label><output id="o-${key}">0</output></div>` +
            `<input type="range" id="s-${key}" data-key="${key}" min="${min}" max="${max}" step="1" value="0"${track ? ` data-track="${track}"` : ""}>`;
          const input = row.querySelector("input");
          input.addEventListener("input", () => { params[key] = +input.value; paintRow(input); schedule(); updateChips(); });
          row.querySelector("label").addEventListener("dblclick", () => { params[key] = 0; paintRow(input, 0); schedule(); updateChips(); });
          pane.appendChild(row);
        });
      }
      body.appendChild(pane);
    });
    selectTab("filtros");
  }

  function selectTab(id) {
    GROUPS.forEach((g) => {
      const on = g.id === id;
      $("#tab-" + g.id).setAttribute("aria-selected", on);
      $("#pane-" + g.id).hidden = !on;
    });
  }

  function paintRow(input, forced) {
    if (forced !== undefined) input.value = forced;
    const min = +input.min, max = +input.max, v = +input.value;
    const pos = ((v - min) / (max - min)) * 100, zero = ((0 - min) / (max - min)) * 100;
    input.style.setProperty("--a", Math.min(pos, zero) + "%");
    input.style.setProperty("--b", Math.max(pos, zero) + "%");
    $("#o-" + input.dataset.key).textContent = v;
  }

  function syncSliders() {
    document.querySelectorAll("input[data-key]").forEach((el) => paintRow(el, params[el.dataset.key]));
  }

  function updateChips() {
    document.querySelectorAll(".chip").forEach((c) => {
      const p = PRESETS[c.dataset.preset];
      c.setAttribute("aria-pressed", Object.keys(DEFAULTS).every((k) => params[k] === (p[k] ?? 0)));
    });
  }

  function applyPreset(name) {
    params = { ...DEFAULTS, ...PRESETS[name] };
    syncSliders(); updateChips(); schedule();
  }

  function resetAll() { params = { ...DEFAULTS }; syncSliders(); updateChips(); schedule(); }

  /* ---------- Processamento ---------- */
  function process(src, p) {
    const w = src.width, h = src.height;
    const out = new ImageData(new Uint8ClampedArray(src.data), w, h);
    const d = out.data;

    const bri = p.brilho * 1.6;
    const k = p.contraste * 2.55, cf = (259 * (k + 255)) / (255 * (259 - k));
    const sat = 1 + p.saturacao / 100;
    const t = p.temperatura / 100, tn = p.tonalidade / 100;
    const hue = p.matiz !== 0, rad = p.matiz * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    const m0 = 0.213 + c * 0.787 - s * 0.213, m1 = 0.715 - c * 0.715 - s * 0.715, m2 = 0.072 - c * 0.072 + s * 0.928;
    const m3 = 0.213 - c * 0.213 + s * 0.143, m4 = 0.715 + c * 0.285 + s * 0.140, m5 = 0.072 - c * 0.072 - s * 0.283;
    const m6 = 0.213 - c * 0.213 - s * 0.787, m7 = 0.715 - c * 0.715 + s * 0.715, m8 = 0.072 + c * 0.928 + s * 0.072;
    const vig = p.vinheta / 100, cx = w / 2, cy = h / 2, maxd = Math.hypot(cx, cy);
    const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let r = d[i], g = d[i + 1], b = d[i + 2];

        if (hue) {
          const nr = r * m0 + g * m1 + b * m2, ng = r * m3 + g * m4 + b * m5, nb = r * m6 + g * m7 + b * m8;
          r = nr; g = ng; b = nb;
        }
        r += t * 45 + tn * 12 + bri;
        g += -tn * 30 + bri;
        b += -t * 45 + tn * 12 + bri;

        r = cl((r - 128) * cf + 128); g = cl((g - 128) * cf + 128); b = cl((b - 128) * cf + 128);

        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;

        if (vig) {
          const dd = Math.hypot(x - cx, y - cy) / maxd;
          const f = 1 - vig * dd * dd * 1.1;
          r *= f; g *= f; b *= f;
        }
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
    }
    if (p.nitidez > 0) sharpen(out, p.nitidez / 100);
    return out;
  }

  function sharpen(img, amount) {
    const w = img.width, h = img.height, d = img.data, src = new Uint8ClampedArray(d), k = amount * 1.2, row = w * 4;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const j = i + ch;
          d[j] = src[j] * (1 + 4 * k) - k * (src[j - 4] + src[j + 4] + src[j - row] + src[j + row]);
        }
      }
    }
  }

  function render() {
    if (!base) return;
    ctx.putImageData(showOriginal ? base : process(base, params), 0, 0);
  }
  function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); }

  /* ---------- Imagem ---------- */
  function fit(w, h, max) {
    const s = Math.min(1, max / Math.max(w, h));
    return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  }

  function loadFile(file) {
    if (!file || !file.type.startsWith("image/")) return toast("Escolha um arquivo de imagem: JPEG, PNG ou WebP.");
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); setup(im, file.name); };
    im.onerror = () => { URL.revokeObjectURL(url); toast("Não foi possível abrir essa imagem. Tente outro arquivo."); };
    im.src = url;
  }

  function setup(im, name) {
    const [fw, fh] = fit(im.naturalWidth, im.naturalHeight, MAX_FULL);
    full = document.createElement("canvas");
    full.width = fw; full.height = fh;
    const fctx = full.getContext("2d");
    fctx.fillStyle = "#fff"; fctx.fillRect(0, 0, fw, fh);  // JPEG não tem transparência
    fctx.drawImage(im, 0, 0, fw, fh);

    const [pw, ph] = fit(fw, fh, MAX_PREVIEW);
    const pc = document.createElement("canvas");
    pc.width = pw; pc.height = ph;
    const pctx = pc.getContext("2d");
    pctx.drawImage(full, 0, 0, pw, ph);
    base = pctx.getImageData(0, 0, pw, ph);

    canvas.width = pw; canvas.height = ph;
    ctx = canvas.getContext("2d");
    fileName = name.replace(/\.[^.]+$/, "") || "foto";

    dropzone.hidden = true; wrap.hidden = false; btnNew.hidden = false;
    app.dataset.ready = "1";
    btnDownload.disabled = false; btnReset.disabled = false;
    resetAll(); render();
  }

  function download() {
    if (!full) return;
    const label = btnDownload.textContent;
    btnDownload.disabled = true; btnDownload.textContent = "Preparando…";
    setTimeout(() => {
      const c = document.createElement("canvas");
      c.width = full.width; c.height = full.height;
      const cctx = c.getContext("2d");
      cctx.drawImage(full, 0, 0);
      cctx.putImageData(process(cctx.getImageData(0, 0, c.width, c.height), params), 0, 0);
      c.toBlob((blob) => {
        btnDownload.disabled = false; btnDownload.textContent = label;
        if (!blob) return toast("Não foi possível gerar o JPEG. Tente uma qualidade menor.");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${fileName}-phosgraphe.jpg`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast("JPEG baixado.");
      }, "image/jpeg", quality.value / 100);
    }, 30);
  }

  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }

  /* ---------- Eventos ---------- */
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
  btnNew.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => { loadFile(fileInput.files[0]); fileInput.value = ""; });

  ["dragenter", "dragover"].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("is-over"); }));
  stage.addEventListener("drop", (e) => loadFile(e.dataTransfer.files[0]));

  btnReset.addEventListener("click", resetAll);
  btnDownload.addEventListener("click", download);
  quality.addEventListener("input", () => {
    qOut.textContent = quality.value + "%";
    quality.style.setProperty("--b", ((quality.value - 50) / 50) * 100 + "%");
  });
  quality.style.setProperty("--b", "80%");

  const hold = (on) => () => { showOriginal = on; render(); };
  btnCompare.addEventListener("pointerdown", hold(true));
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btnCompare.addEventListener(ev, hold(false)));
  btnCompare.addEventListener("contextmenu", (e) => e.preventDefault());

  buildPanel();
  updateChips();
})();
