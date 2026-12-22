/* ==========================================================================
   Shared UI Utilities — Tooltips, HiDPI Canvas, Strip Charts, Shortcuts
   Zero dependencies | Classic script compatible with file:// & GitHub Pages
   ========================================================================== */
(function (global) {
  "use strict";

  const $ = (id) => document.getElementById(id);

  /**
   * Sync custom range slider fill percentage for WebKit track styling.
   */
  function syncSliderFill(input) {
    const min = parseFloat(input.min || "0");
    const max = parseFloat(input.max || "100");
    const val = parseFloat(input.value || "0");
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--pct", Math.max(0, Math.min(100, pct)).toFixed(2) + "%");
  }

  function initSliders(root) {
    const scope = root || document;
    scope.querySelectorAll('input[type="range"]').forEach((el) => {
      syncSliderFill(el);
      el.addEventListener("input", () => syncSliderFill(el));
    });
  }

  /**
   * Configure a canvas for crisp HiDPI rendering while keeping logical coords.
   * Returns { ctx, width, height, dpr }.
   */
  function setupHiDPICanvas(canvas, logicalW, logicalH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(logicalW * dpr);
    const targetH = Math.round(logicalH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: logicalW, height: logicalH, dpr };
  }

  /**
   * Resize a responsive graph canvas to match its CSS display width.
   */
  function fitGraphCanvas(canvas, cssHeight) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(220, Math.round(rect.width || canvas.clientWidth || 420));
    const h = Math.round(cssHeight || parseFloat(getComputedStyle(canvas).height) || 180);
    return setupHiDPICanvas(canvas, w, h);
  }

  /**
   * Accessible Tooltip Manager (hover + keyboard focus + mobile tap).
   * Attributes on .tip-btn: data-tip-title, data-tip, data-tip-meta
   */
  function initTooltips() {
    let tipEl = document.getElementById("sim-tooltip");
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.id = "sim-tooltip";
      tipEl.setAttribute("role", "tooltip");
      tipEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(tipEl);
    }

    let activeBtn = null;
    let pinned = false;

    function positionTooltip(btn) {
      const rect = btn.getBoundingClientRect();
      const pad = 10;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tw = tipEl.offsetWidth || 260;
      const th = tipEl.offsetHeight || 80;

      let left = rect.left + rect.width / 2 - tw / 2;
      left = Math.max(pad, Math.min(vw - tw - pad, left));

      let top = rect.top - th - 10;
      if (top < pad) {
        top = Math.min(vh - th - pad, rect.bottom + 10);
      }

      tipEl.style.left = Math.round(left) + "px";
      tipEl.style.top = Math.round(top) + "px";
    }

    function show(btn, shouldPin) {
      const text = btn.getAttribute("data-tip");
      if (!text) return;
      if (activeBtn && activeBtn !== btn) {
        activeBtn.setAttribute("aria-expanded", "false");
      }
      activeBtn = btn;
      pinned = Boolean(shouldPin);

      const title = btn.getAttribute("data-tip-title") || "";
      const meta = btn.getAttribute("data-tip-meta") || "";

      tipEl.innerHTML = "";
      if (title) {
        const t = document.createElement("span");
        t.className = "tip-title";
        t.textContent = title;
        tipEl.appendChild(t);
      }
      const body = document.createElement("span");
      body.textContent = text;
      tipEl.appendChild(body);
      if (meta) {
        const m = document.createElement("span");
        m.className = "tip-meta";
        m.textContent = meta;
        tipEl.appendChild(m);
      }

      btn.setAttribute("aria-expanded", "true");
      tipEl.setAttribute("aria-hidden", "false");
      tipEl.classList.add("open");
      positionTooltip(btn);
    }

    function hide(force) {
      if (pinned && !force) return;
      if (activeBtn) {
        activeBtn.setAttribute("aria-expanded", "false");
        activeBtn = null;
      }
      pinned = false;
      tipEl.classList.remove("open");
      tipEl.setAttribute("aria-hidden", "true");
    }

    document.querySelectorAll(".tip-btn").forEach((btn) => {
      if (!btn.hasAttribute("type")) btn.type = "button";
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Explain " + (btn.getAttribute("data-tip-title") || "parameter"));
      btn.textContent = "?";

      btn.addEventListener("mouseenter", () => {
        if (!pinned) show(btn, false);
      });
      btn.addEventListener("mouseleave", () => {
        if (!pinned) hide(false);
      });
      btn.addEventListener("focus", () => show(btn, false));
      btn.addEventListener("blur", () => hide(true));
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activeBtn === btn && pinned) {
          hide(true);
        } else {
          show(btn, true);
        }
      });
    });

    document.addEventListener("click", (e) => {
      if (pinned && !e.target.closest(".tip-btn")) {
        hide(true);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") hide(true);
    });
    window.addEventListener("scroll", () => {
      if (activeBtn) positionTooltip(activeBtn);
    }, { passive: true });
    window.addEventListener("resize", () => {
      if (activeBtn) positionTooltip(activeBtn);
    }, { passive: true });
  }

  /**
   * Bind Space (pause/resume) and R (reset) shortcuts safely.
   */
  function bindShortcuts(handlers) {
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || tag === "button") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === "Space" && handlers.togglePause) {
        e.preventDefault();
        handlers.togglePause();
      } else if ((e.key === "r" || e.key === "R") && handlers.reset) {
        e.preventDefault();
        handlers.reset();
      } else if (handlers.custom) {
        handlers.custom(e);
      }
    });
  }

  /**
   * Draw a crisp multi-series line chart on a canvas.
   * series: [{ data: number[], color: string, fill?: string, dash?: number[], width?: number }]
   */
  function drawLineChart(canvas, opts) {
    const { ctx, width: W, height: H } = fitGraphCanvas(canvas, opts.height || 180);
    const padL = opts.padL ?? 46;
    const padR = opts.padR ?? 12;
    const padT = opts.padT ?? 14;
    const padB = opts.padB ?? 24;
    const pw = Math.max(20, W - padL - padR);
    const ph = Math.max(20, H - padT - padB);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(0, 0, W, H);

    // Compute bounds
    let yMin = opts.yMin;
    let yMax = opts.yMax;
    if (yMin === undefined || yMax === undefined) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const s of opts.series) {
        for (let i = 0; i < s.data.length; i++) {
          const v = s.data[i];
          if (Number.isFinite(v)) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
      }
      if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
      if (opts.symmetric) {
        const m = Math.max(Math.abs(lo), Math.abs(hi), opts.minSpan || 0.05);
        lo = -m * 1.12;
        hi = m * 1.12;
      } else {
        const span = Math.max(hi - lo, opts.minSpan || 0.1);
        if (yMin === undefined) lo = opts.includeZero ? Math.min(0, lo) : lo - span * 0.08;
        if (yMax === undefined) hi = hi + span * 0.12;
      }
      if (yMin === undefined) yMin = lo;
      if (yMax === undefined) yMax = hi;
    }
    if (yMax - yMin < 1e-9) yMax = yMin + 1;

    const mapY = (v) => padT + ph - ((v - yMin) / (yMax - yMin)) * ph;

    // Horizontal gridlines & Y ticks
    const yTicks = opts.yTicks || 4;
    ctx.strokeStyle = "rgba(45, 75, 110, 0.35)";
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#6c85a1";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= yTicks; i++) {
      const f = i / yTicks;
      const y = padT + ph * (1 - f);
      const v = yMin + (yMax - yMin) * f;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      const lbl = opts.formatY ? opts.formatY(v) : (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
      ctx.fillText(lbl, padL - 6, y);
    }

    // Zero line emphasis
    if (yMin < 0 && yMax > 0) {
      const y0 = mapY(0);
      ctx.strokeStyle = "rgba(148, 180, 212, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      ctx.lineTo(W - padR, y0);
      ctx.stroke();
    }

    // Plot area border
    ctx.strokeStyle = "rgba(45, 75, 110, 0.5)";
    ctx.strokeRect(padL, padT, pw, ph);

    // X-axis label
    if (opts.xLabel) {
      ctx.fillStyle = "#6c85a1";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(opts.xLabel, W - padR, H - 5);
    }
    if (opts.xLeftLabel) {
      ctx.fillStyle = "#6c85a1";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(opts.xLeftLabel, padL, H - 5);
    }
    if (opts.yUnit) {
      ctx.fillStyle = "#8aa5c2";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(opts.yUnit, padL + 5, padT + 3);
    }

    // Clip to plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pw, ph);
    ctx.clip();

    // Optional marker vertical line (xNorm in 0..1)
    if (opts.markerX !== undefined && Number.isFinite(opts.markerX)) {
      const mx = padL + Math.max(0, Math.min(1, opts.markerX)) * pw;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, padT);
      ctx.lineTo(mx, padT + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw series
    for (const s of opts.series) {
      const data = s.data;
      if (!data || data.length < 2) continue;
      const n = data.length;
      const xStep = opts.maxSamples ? pw / Math.max(1, opts.maxSamples - 1) : pw / Math.max(1, n - 1);

      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        const v = data[i];
        if (!Number.isFinite(v)) { started = false; continue; }
        const x = padL + i * xStep;
        const y = mapY(v);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 1.8;
      ctx.setLineDash(s.dash || []);
      ctx.stroke();
      ctx.setLineDash([]);

      if (s.fill) {
        const lastX = padL + (n - 1) * xStep;
        const baseY = mapY(Math.max(yMin, 0));
        ctx.lineTo(lastX, baseY);
        ctx.lineTo(padL, baseY);
        ctx.closePath();
        ctx.fillStyle = s.fill;
        ctx.fill();
      }

      // Highlight dot at markerX
      if (opts.markerX !== undefined && Number.isFinite(opts.markerX)) {
        const idx = Math.round(Math.max(0, Math.min(1, opts.markerX)) * (n - 1));
        const mv = data[idx];
        if (Number.isFinite(mv)) {
          const mx = padL + Math.max(0, Math.min(1, opts.markerX)) * pw;
          const my = mapY(mv);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(mx, my, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#08111e";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  /**
   * Draw a crisp histogram on a canvas.
   */
  function drawHistogram(canvas, values, opts) {
    const { ctx, width: W, height: H } = fitGraphCanvas(canvas, opts.height || 180);
    const padL = 40, padR = 12, padT = 16, padB = 24;
    const pw = Math.max(20, W - padL - padR);
    const ph = Math.max(20, H - padT - padB);
    const bins = opts.bins || 14;
    const maxVal = Math.max(opts.maxVal || 1, ...values, 1);

    const counts = new Array(bins).fill(0);
    for (let i = 0; i < values.length; i++) {
      const b = Math.min(bins - 1, Math.floor((values[i] / maxVal) * bins));
      if (b >= 0) counts[b]++;
    }
    const maxCount = Math.max(4, ...counts);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = "rgba(45, 75, 110, 0.35)";
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#6c85a1";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const y = padT + ph * (1 - i / 4);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(Math.round((maxCount * i) / 4).toString(), padL - 6, y);
    }

    // Bars
    const bw = pw / bins;
    for (let i = 0; i < bins; i++) {
      const h = (counts[i] / maxCount) * ph;
      const x = padL + i * bw + 2;
      const y = padT + ph - h;
      const grad = ctx.createLinearGradient(0, y, 0, padT + ph);
      grad.addColorStop(0, "rgba(56, 217, 232, 0.92)");
      grad.addColorStop(1, "rgba(56, 217, 232, 0.22)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, Math.max(2, bw - 4), h);
    }

    ctx.strokeStyle = "rgba(45, 75, 110, 0.5)";
    ctx.strokeRect(padL, padT, pw, ph);

    ctx.fillStyle = "#6c85a1";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("0 " + (opts.unit || ""), padL, H - 5);
    ctx.textAlign = "center";
    ctx.fillText((maxVal * 0.5).toFixed(1) + " " + (opts.unit || ""), padL + pw * 0.5, H - 5);
    ctx.textAlign = "right";
    ctx.fillText(maxVal.toFixed(1) + " " + (opts.unit || ""), W - padR, H - 5);

    if (opts.title) {
      ctx.fillStyle = "#8aa5c2";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(opts.title, padL + 6, padT + 4);
    }
  }

  /**
   * Pointer coordinate converter relative to logical canvas dimensions.
   */
  function getCanvasPointer(canvas, event, logicalW, logicalH) {
    const r = canvas.getBoundingClientRect();
    return [
      ((event.clientX - r.left) * logicalW) / Math.max(1, r.width),
      ((event.clientY - r.top) * logicalH) / Math.max(1, r.height),
    ];
  }

  /**
   * Initialize shared behaviors on DOM ready.
   */
  function initUI() {
    initSliders(document);
    initTooltips();
  }

  global.SimUI = {
    $,
    syncSliderFill,
    initSliders,
    setupHiDPICanvas,
    fitGraphCanvas,
    initTooltips,
    bindShortcuts,
    drawLineChart,
    drawHistogram,
    getCanvasPointer,
    initUI,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initUI);
  } else {
    initUI();
  }
})(window);
