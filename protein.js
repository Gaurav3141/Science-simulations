/* ==========================================================================
   Module 03 — Alpha-Helix Geometry & Folding Mechanics Lab
   3D Perspective Orbit Camera | Catmull-Rom Ribbon | Wheel & Contact Map
   ========================================================================== */
(function () {
  "use strict";

  const { $, setupHiDPICanvas, fitGraphCanvas, drawLineChart, getCanvasPointer, bindShortcuts, syncSliderFill } = window.SimUI;

  const W_PX = 900;
  const H_PX = 480;

  const HELICES = {
    alpha: {
      name: "α-Helix (3.6₁₃)",
      nPerTurn: 3.6,
      rise: 1.50,     // Å per residue
      radius: 2.30,   // Å
      hbStep: 4,      // i -> i+4
      phi: -57,
      psi: -47,
    },
    "310": {
      name: "3₁₀-Helix (3.0₁₀)",
      nPerTurn: 3.0,
      rise: 2.00,
      radius: 1.90,
      hbStep: 3,
      phi: -49,
      psi: -26,
    },
    pi: {
      name: "π-Helix (4.4₁₆)",
      nPerTurn: 4.4,
      rise: 1.15,
      radius: 2.75,
      hbStep: 5,
      phi: -57,
      psi: -70,
    },
  };

  // Canonical amphipathic repeat pattern (true = hydrophobic)
  const HYDRO_PATTERN = [1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1];

  const canvas = $("sim-canvas");
  const compactChart = $("compact-chart");
  const structChart = $("struct-chart");

  let helixType = "alpha";
  let structMode = "wheel";
  let paused = false;
  let animActive = false;
  let animT = 0;
  let animDir = 1; // 1 = fold 0->100, -1 = unfold 100->0
  let drag = null;
  let curveCache = { key: "", ree: [], rg: [] };

  function param(id) {
    return parseFloat($(id).value);
  }

  function setSlider(id, val, fmt) {
    const el = $(id);
    el.value = String(val);
    syncSliderFill(el);
    const out = $(id.replace("p-", "v-"));
    if (out && fmt) out.textContent = fmt(val);
  }

  function updateReadouts() {
    $("v-fold").textContent = Math.round(param("p-fold")) + "%";
    $("v-len").textContent = Math.round(param("p-len")) + " res";
    $("v-yaw").textContent = Math.round(param("p-yaw")) + "°";
    $("v-pitch").textContent = Math.round(param("p-pitch")) + "°";
    $("v-zoom").textContent = param("p-zoom").toFixed(2) + "×";
    $("nres-chip").textContent = "N = " + Math.round(param("p-len")) + " res";
    $("compact-f-lbl").textContent = "f = " + Math.round(param("p-fold")) + "%";
  }

  /**
   * Generate idealized 3D coordinates (in Å) for a given fraction f ∈ [0,1].
   * Smoothly interpolates between a trans-peptide extended zig-zag (3.8 Å Cα-Cα)
   * and the canonical cylindrical helix.
   */
  function generateResidues(N, f, spec) {
    const pts = new Array(N);
    const dTheta = (2 * Math.PI) / spec.nPerTurn;
    const extRise = 3.29; // axial step for 3.80 Å Cα-Cα with ±0.95 Å zig-zag
    const rise = extRise * (1 - f) + spec.rise * f;
    const mid = (N - 1) * 0.5;

    for (let i = 0; i < N; i++) {
      const x = (i - mid) * rise;
      const theta = i * dTheta;

      // Helical transverse coords
      const hy = spec.radius * Math.cos(theta);
      const hz = spec.radius * Math.sin(theta);

      // Extended zig-zag coords
      const ey = (i % 2 === 0 ? 1 : -1) * 0.95;
      const ez = 0;

      const y = ey * (1 - f) + hy * f;
      const z = ez * (1 - f) + hz * f;

      // Outward Cβ radial direction unit vector
      const rLen = Math.hypot(y, z);
      const uy = rLen > 1e-4 ? y / rLen : (i % 2 === 0 ? 1 : -1);
      const uz = rLen > 1e-4 ? z / rLen : 0;

      pts[i] = {
        i,
        x, y, z,
        cbx: x + 0.35 * f,
        cby: y + uy * 1.52,
        cbz: z + uz * 1.52,
        hydro: Boolean(HYDRO_PATTERN[i % HYDRO_PATTERN.length]),
      };
    }
    return pts;
  }

  function computeMetrics(pts, f, spec) {
    const N = pts.length;
    const p0 = pts[0];
    const pN = pts[N - 1];
    const ree = Math.hypot(pN.x - p0.x, pN.y - p0.y, pN.z - p0.z);

    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; }
    cx /= N; cy /= N; cz /= N;

    let sumSq = 0;
    for (const p of pts) {
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
      sumSq += dx * dx + dy * dy + dz * dz;
    }
    const rg = Math.sqrt(sumSq / N);

    const maxHB = Math.max(0, N - spec.hbStep);
    // Smooth formation threshold around 45-95% helix fraction
    const hbFraction = Math.max(0, Math.min(1, (f - 0.38) / 0.56));
    const formedHB = Math.round(maxHB * hbFraction);

    return {
      ree, rg, maxHB, formedHB, hbFraction,
      pitch: spec.nPerTurn * spec.rise,
      deltaDeg: 360 / spec.nPerTurn,
    };
  }

  function getCompactionCurves(N, spec) {
    const key = helixType + "_" + N;
    if (curveCache.key === key) return curveCache;
    const ree = [];
    const rg = [];
    const samples = 51;
    for (let s = 0; s < samples; s++) {
      const ff = s / (samples - 1);
      const pts = generateResidues(N, ff, spec);
      const m = computeMetrics(pts, ff, spec);
      ree.push(m.ree);
      rg.push(m.rg);
    }
    curveCache = { key, ree, rg };
    return curveCache;
  }

  function residueColor(p, N, mode) {
    if (mode === "hydro") {
      return p.hydro ? "#f59e0b" : "#38d9e8";
    }
    if (mode === "cobalt") {
      return "#38d9e8";
    }
    // Smooth N->C spectrum (cyan -> emerald -> violet -> coral)
    const t = N > 1 ? p.i / (N - 1) : 0;
    const hue = 188 + t * 145; // 188° cyan -> 260° violet -> 333° rose
    return `hsl(${hue.toFixed(0)}, 82%, 62%)`;
  }

  /**
   * Rotate 3D point by yaw (Y-axis) then pitch (X-axis) and apply perspective.
   */
  function projectPoint(x, y, z, yawRad, pitchRad, zoom, N) {
    const cy = Math.cos(yawRad), sy = Math.sin(yawRad);
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);

    // Rotate around Y (yaw)
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    // Rotate around X (pitch)
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;

    // Fit nicely inside viewport depending on chain length
    const baseScale = Math.min(20, 480 / Math.max(18, N * 0.92)) * zoom;
    const focal = 92; // virtual camera distance in Å
    const persp = focal / Math.max(16, focal + z2);

    return {
      sx: W_PX * 0.5 + x1 * baseScale * persp,
      sy: H_PX * 0.5 - y2 * baseScale * persp,
      z: z2,
      persp,
      scale: baseScale * persp,
    };
  }

  /**
   * Catmull-Rom spline interpolation for smooth protein ribbon curve.
   */
  function catmullRom(pts, segsPerSpan) {
    const out = [];
    const n = pts.length;
    if (n < 2) return out;
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(n - 1, i + 2)];
      for (let s = 0; s < segsPerSpan; s++) {
        const t = s / segsPerSpan;
        const t2 = t * t;
        const t3 = t2 * t;
        const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        const z = 0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
        out.push({ x, y, z, idx: i + t });
      }
    }
    out.push({ x: pts[n - 1].x, y: pts[n - 1].y, z: pts[n - 1].z, idx: n - 1 });
    return out;
  }

  function renderMain(pts, metrics, f, spec) {
    const { ctx } = setupHiDPICanvas(canvas, W_PX, H_PX);
    const N = pts.length;
    const yawRad = (param("p-yaw") * Math.PI) / 180;
    const pitchRad = (param("p-pitch") * Math.PI) / 180;
    const zoom = param("p-zoom");
    const colorMode = $("p-color").value;

    ctx.clearRect(0, 0, W_PX, H_PX);

    // Ambient studio backdrop
    const bg = ctx.createRadialGradient(W_PX * 0.5, H_PX * 0.45, 40, W_PX * 0.5, H_PX * 0.5, W_PX * 0.68);
    bg.addColorStop(0, "#102138");
    bg.addColorStop(1, "#060e1a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W_PX, H_PX);

    // Subtle background dot grid
    ctx.fillStyle = "rgba(100, 140, 180, 0.14)";
    for (let gx = 30; gx < W_PX; gx += 36) {
      for (let gy = 30; gy < H_PX; gy += 36) {
        ctx.fillRect(gx, gy, 1.4, 1.4);
      }
    }

    // Helical central axis
    if ($("t-axis").checked) {
      const len = Math.max(12, Math.abs(pts[N - 1].x - pts[0].x) * 0.58 + 3);
      const a0 = projectPoint(-len, 0, 0, yawRad, pitchRad, zoom, N);
      const a1 = projectPoint(len, 0, 0, yawRad, pitchRad, zoom, N);
      ctx.save();
      ctx.strokeStyle = "rgba(56, 217, 232, 0.28)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(a0.sx, a0.sy);
      ctx.lineTo(a1.sx, a1.sy);
      ctx.stroke();
      ctx.restore();
    }

    // Project all residue atoms
    const proj = pts.map((p) => ({
      ...p,
      ...projectPoint(p.x, p.y, p.z, yawRad, pitchRad, zoom, N),
      cb: projectPoint(p.cbx, p.cby, p.cbz, yawRad, pitchRad, zoom, N),
      col: residueColor(p, N, colorMode),
    }));

    // Build drawables list for painter's depth sorting
    const drawList = [];

    // 1. Smooth Catmull-Rom ribbon tube segments
    if ($("t-ribbon").checked) {
      const curve = catmullRom(pts, 7);
      for (let i = 0; i < curve.length - 1; i++) {
        const q0 = projectPoint(curve[i].x, curve[i].y, curve[i].z, yawRad, pitchRad, zoom, N);
        const q1 = projectPoint(curve[i + 1].x, curve[i + 1].y, curve[i + 1].z, yawRad, pitchRad, zoom, N);
        const zMid = 0.5 * (q0.z + q1.z);
        const col = residueColor({ i: Math.round(curve[i].idx), hydro: pts[Math.min(N - 1, Math.round(curve[i].idx))].hydro }, N, colorMode);
        drawList.push({ type: "seg", z: zMid, q0, q1, col, persp: 0.5 * (q0.persp + q1.persp) });
      }
    } else {
      for (let i = 0; i < proj.length - 1; i++) {
        const a = proj[i], b = proj[i + 1];
        drawList.push({ type: "seg", z: 0.5 * (a.z + b.z), q0: a, q1: b, col: a.col, persp: 0.5 * (a.persp + b.persp), thin: true });
      }
    }

    // 2. Hydrogen bonds (i -> i + k)
    if ($("t-hb").checked && metrics.hbFraction > 0.02) {
      const k = spec.hbStep;
      for (let i = 0; i < N - k; i++) {
        const a = proj[i];
        const b = proj[i + k];
        drawList.push({ type: "hb", z: 0.5 * (a.z + b.z), a, b, alpha: metrics.hbFraction });
      }
    }

    // 3. Side-chain Cβ stubs
    if ($("t-side").checked) {
      for (const p of proj) {
        drawList.push({ type: "side", z: 0.5 * (p.z + p.cb.z) + 0.02, p });
      }
    }

    // 4. Cα spheres
    for (const p of proj) {
      drawList.push({ type: "atom", z: p.z, p });
    }

    // Sort far-to-near (larger z2 is deeper away)
    drawList.sort((a, b) => b.z - a.z);

    // Render sorted items
    const showLabels = $("t-labels").checked;
    for (const item of drawList) {
      if (item.type === "seg") {
        const depthFade = Math.max(0.32, Math.min(1, 0.85 - item.z * 0.015));
        ctx.save();
        ctx.globalAlpha = depthFade * 0.72;
        ctx.strokeStyle = item.col;
        ctx.lineCap = "round";
        ctx.lineWidth = (item.thin ? 3.2 : 8.5) * item.persp * Math.min(1.25, zoom);
        ctx.beginPath();
        ctx.moveTo(item.q0.sx, item.q0.sy);
        ctx.lineTo(item.q1.sx, item.q1.sy);
        ctx.stroke();
        // Specular highlight ridge on ribbon
        if (!item.thin) {
          ctx.globalAlpha = depthFade * 0.25;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.2 * item.persp;
          ctx.beginPath();
          ctx.moveTo(item.q0.sx, item.q0.sy - 1.5);
          ctx.lineTo(item.q1.sx, item.q1.sy - 1.5);
          ctx.stroke();
        }
        ctx.restore();
      } else if (item.type === "hb") {
        ctx.save();
        ctx.strokeStyle = `rgba(196, 165, 255, ${(0.72 * item.alpha).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(item.a.sx, item.a.sy);
        ctx.lineTo(item.b.sx, item.b.sy);
        ctx.stroke();
        ctx.restore();
      } else if (item.type === "side") {
        const p = item.p;
        ctx.save();
        ctx.strokeStyle = "rgba(195, 214, 232, 0.45)";
        ctx.lineWidth = 2 * p.persp;
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy);
        ctx.lineTo(p.cb.sx, p.cb.sy);
        ctx.stroke();

        ctx.fillStyle = p.hydro ? "#f59e0b" : "#7dd3fc";
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(p.cb.sx, p.cb.sy, Math.max(2.5, 4.3 * p.cb.persp * Math.min(1.25, zoom)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (item.type === "atom") {
        const p = item.p;
        const r = Math.max(4.5, 8.6 * p.persp * Math.min(1.25, zoom));
        const grad = ctx.createRadialGradient(p.sx - r * 0.32, p.sy - r * 0.32, r * 0.1, p.sx, p.sy, r);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.32, p.col);
        grad.addColorStop(1, "#081424");

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();

        if (showLabels || p.i === 0 || p.i === N - 1) {
          ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = p.i === 0 ? "#38d9e8" : p.i === N - 1 ? "#f472b6" : "rgba(232,242,252,0.85)";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          const txt = p.i === 0 ? "N" : p.i === N - 1 ? "C" : String(p.i + 1);
          ctx.fillText(txt, p.sx, p.sy - r - 3);
        }
      }
    }

    // 3D Orientation Triad (bottom-right)
    const ox = W_PX - 58, oy = H_PX - 58;
    const triadAxes = [
      { v: [1, 0, 0], lbl: "x", col: "#38d9e8" },
      { v: [0, 1, 0], lbl: "y", col: "#34d399" },
      { v: [0, 0, 1], lbl: "z", col: "#a78bfa" },
    ];
    const cy = Math.cos(yawRad), sy = Math.sin(yawRad);
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    for (const ax of triadAxes) {
      const x1 = ax.v[0] * cy + ax.v[2] * sy;
      const z1 = -ax.v[0] * sy + ax.v[2] * cy;
      const y2 = ax.v[1] * cp - z1 * sp;
      const tx = ox + x1 * 28;
      const ty = oy - y2 * 28;
      ctx.strokeStyle = ax.col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.fillStyle = ax.col;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ax.lbl, ox + x1 * 38, oy - y2 * 38);
    }

    // 5 Å Scale Bar (top-left)
    const barPx = 5 * Math.min(20, 480 / Math.max(18, N * 0.92)) * zoom;
    ctx.strokeStyle = "rgba(231, 240, 250, 0.78)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 26);
    ctx.lineTo(20 + barPx, 26);
    ctx.moveTo(20, 22); ctx.lineTo(20, 30);
    ctx.moveTo(20 + barPx, 22); ctx.lineTo(20 + barPx, 30);
    ctx.stroke();
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "rgba(231, 240, 250, 0.85)";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("5.0 Å", 20, 34);

    // Frame
    ctx.strokeStyle = "rgba(56, 217, 232, 0.28)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W_PX - 2, H_PX - 2);
  }

  function renderHelicalWheel(pts, spec) {
    const { ctx, width: W, height: H } = fitGraphCanvas(structChart, 180);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.52;
    const R = Math.min(W, H) * 0.36;
    const count = Math.min(18, pts.length);
    const dTheta = (2 * Math.PI) / spec.nPerTurn;

    // Guide circle
    ctx.strokeStyle = "rgba(56, 98, 140, 0.4)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Connecting chords
    const nodes = [];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + i * dTheta;
      const rr = i >= 12 ? R * 0.72 : R;
      nodes.push({ x: cx + Math.cos(ang) * rr, y: cy + Math.sin(ang) * rr, p: pts[i] });
    }
    ctx.strokeStyle = "rgba(152, 175, 199, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    nodes.forEach((n, i) => (i ? ctx.lineTo(n.x, n.y) : ctx.moveTo(n.x, n.y)));
    ctx.stroke();

    // Residue circles
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const n of nodes) {
      ctx.fillStyle = n.p.hydro ? "#f59e0b" : "#38d9e8";
      ctx.beginPath();
      ctx.arc(n.x, n.y, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#08111e";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = "#06111e";
      ctx.fillText(String(n.p.i + 1), n.x, n.y + 0.5);
    }

    ctx.fillStyle = "#7a95b3";
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("End-on view (" + (360 / spec.nPerTurn).toFixed(1) + "°/res)", 10, 8);
  }

  function renderContactMap(pts) {
    const { ctx, width: W, height: H } = fitGraphCanvas(structChart, 180);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(0, 0, W, H);

    const N = pts.length;
    const size = Math.min(W - 60, H - 30);
    const ox = Math.round((W - size) * 0.5);
    const oy = Math.round((H - size) * 0.5);
    const cell = size / N;

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, pts[i].z - pts[j].z);
        // Close contacts (≤ 8 Å) glow cyan/amber; far contacts fade navy
        const norm = Math.max(0, Math.min(1, 1 - d / 24));
        const r = Math.round(10 + norm * norm * 220);
        const g = Math.round(22 + norm * 190);
        const b = Math.round(45 + norm * 165);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(ox + j * cell, oy + i * cell, cell + 0.5, cell + 0.5);
      }
    }

    ctx.strokeStyle = "rgba(56, 217, 232, 0.4)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, size, size);

    ctx.fillStyle = "#8aa5c2";
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("Cα–Cα distance (Å)", 8, 8);
    ctx.textAlign = "right";
    ctx.fillText("0–24 Å", W - 8, 8);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("Residue j →", W * 0.5, H - 3);
  }

  function renderCharts(pts, f, spec) {
    const N = pts.length;
    const curves = getCompactionCurves(N, spec);
    drawLineChart(compactChart, {
      height: 180,
      includeZero: true,
      yUnit: "Å",
      xLeftLabel: "0% (ext.)",
      xLabel: "100% (helix)",
      markerX: f,
      series: [
        { data: curves.ree, color: "#38d9e8", width: 2.1 },
        { data: curves.rg, color: "#f59e0b", width: 2.1 },
      ],
    });

    if (structMode === "wheel") {
      renderHelicalWheel(pts, spec);
    } else {
      renderContactMap(pts);
    }
  }

  function updateTelemetry(metrics, f, spec) {
    $("m-ree").textContent = metrics.ree.toFixed(1) + " Å";
    $("m-rg").textContent = metrics.rg.toFixed(1) + " Å";
    $("m-hb").textContent = `${metrics.formedHB} / ${metrics.maxHB}`;
    $("m-pitch").textContent = metrics.pitch.toFixed(2) + " Å";
    $("m-theta").textContent = metrics.deltaDeg.toFixed(1) + "°";

    $("helix-badge").textContent = spec.name;
    const hbBadge = $("hb-badge");
    hbBadge.innerHTML = `<span class="status-dot"></span>${metrics.formedHB} / ${metrics.maxHB} H-bonds`;
    hbBadge.className = "badge " + (metrics.hbFraction > 0.7 ? "ok" : metrics.hbFraction > 0.25 ? "warn" : "info");

    $("hud-rama").textContent = `φ = ${spec.phi}°, ψ = ${spec.psi}°`;
    $("eq-helix-live").textContent = `d = ${spec.rise.toFixed(2)} Å · R = ${spec.radius.toFixed(2)} Å · Δθ = ${metrics.deltaDeg.toFixed(1)}° · P = ${metrics.pitch.toFixed(2)} Å`;
    $("eq-rg-live").textContent = `R_ee = ${metrics.ree.toFixed(1)} Å · R_g = ${metrics.rg.toFixed(1)} Å · f = ${Math.round(f * 100)}%`;
  }

  // Direct 3D orbit dragging
  canvas.addEventListener("pointerdown", (e) => {
    const [x, y] = getCanvasPointer(canvas, e, W_PX, H_PX);
    drag = { x, y };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const [x, y] = getCanvasPointer(canvas, e, W_PX, H_PX);
    const dx = x - drag.x;
    const dy = y - drag.y;
    const yaw = (param("p-yaw") + dx * 0.45 + 360) % 360;
    const pitch = Math.max(-85, Math.min(85, param("p-pitch") + dy * 0.4));
    setSlider("p-yaw", yaw, (v) => Math.round(v) + "°");
    setSlider("p-pitch", pitch, (v) => Math.round(v) + "°");
    drag = { x, y };
  });
  canvas.addEventListener("pointerup", () => { drag = null; });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("dblclick", () => {
    setSlider("p-yaw", 24, (v) => Math.round(v) + "°");
    setSlider("p-pitch", 18, (v) => Math.round(v) + "°");
    setSlider("p-zoom", 1.05, (v) => v.toFixed(2) + "×");
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const z = Math.max(0.6, Math.min(1.8, param("p-zoom") - e.deltaY * 0.0012));
    setSlider("p-zoom", z, (v) => v.toFixed(2) + "×");
  }, { passive: false });

  // UI Wiring
  function startFoldAnimation() {
    const current = param("p-fold");
    animDir = current > 50 ? -1 : 1;
    animT = 0;
    animActive = true;
    paused = false;
    $("btn-pause").textContent = "Pause";
  }

  $("btn-animate").addEventListener("click", startFoldAnimation);
  $("btn-pause").addEventListener("click", () => {
    paused = !paused;
    $("btn-pause").textContent = paused ? "Resume" : "Pause";
  });
  $("btn-reset").addEventListener("click", () => {
    animActive = false;
    paused = false;
    $("btn-pause").textContent = "Pause";
    helixType = "alpha";
    document.querySelectorAll("#helix-grid .chip").forEach((c) => c.classList.toggle("active", c.dataset.helix === "alpha"));
    setSlider("p-fold", 100, (v) => Math.round(v) + "%");
    setSlider("p-len", 24, (v) => Math.round(v) + " res");
    setSlider("p-yaw", 24, (v) => Math.round(v) + "°");
    setSlider("p-pitch", 18, (v) => Math.round(v) + "°");
    setSlider("p-zoom", 1.05, (v) => v.toFixed(2) + "×");
    updateReadouts();
  });

  document.querySelectorAll("#helix-grid .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      helixType = chip.dataset.helix;
      document.querySelectorAll("#helix-grid .chip").forEach((c) => c.classList.toggle("active", c === chip));
    });
  });

  document.querySelectorAll("[data-struct-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      structMode = btn.dataset.structTab;
      document.querySelectorAll("[data-struct-tab]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      $("struct-legend").innerHTML = structMode === "wheel"
        ? '<span class="legend-item"><span class="legend-swatch" style="background:#f59e0b"></span>Hydrophobic</span><span class="legend-item"><span class="legend-swatch" style="background:#38d9e8"></span>Polar / Charged</span>'
        : '<span class="legend-item"><span class="legend-swatch" style="background:#38d9e8"></span>Close contact (≤ 8 Å)</span><span class="legend-item"><span class="legend-swatch" style="background:#1c314b"></span>Distant (&gt; 20 Å)</span>';
    });
  });

  ["p-fold", "p-len", "p-yaw", "p-pitch", "p-zoom"].forEach((id) => {
    $(id).addEventListener("input", () => {
      if (id === "p-fold") animActive = false;
      updateReadouts();
    });
  });

  bindShortcuts({
    togglePause: () => {
      paused = !paused;
      $("btn-pause").textContent = paused ? "Resume" : "Pause";
    },
    reset: () => $("btn-reset").click(),
    custom: (e) => {
      if (e.key === "f" || e.key === "F") startFoldAnimation();
    },
  });

  // Main Animation Loop
  let lastT = null;
  let graphTick = 0;

  function frame(t) {
    if (lastT === null) lastT = t;
    const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000));
    lastT = t;

    if (!paused) {
      if ($("t-rot").checked && !drag) {
        const yaw = (param("p-yaw") + dt * 16) % 360;
        setSlider("p-yaw", yaw, (v) => Math.round(v) + "°");
      }
      if (animActive) {
        animT += dt / 3.4; // 3.4 s smooth cooperative transition
        const s = Math.min(1, animT);
        // Sigmoid cooperativity curve normalized to [0, 1]
        const sig = (x) => 1 / (1 + Math.exp(-8 * (x - 0.5)));
        const lo = sig(0), hi = sig(1);
        const norm = (sig(s) - lo) / (hi - lo);
        const val = animDir === 1 ? norm * 100 : (1 - norm) * 100;
        setSlider("p-fold", val, (v) => Math.round(v) + "%");
        updateReadouts();
        if (s >= 1) {
          animActive = false;
          $("btn-animate").textContent = param("p-fold") > 50 ? "Unfold" : "Fold";
        }
      }
    }

    if (!animActive) {
      $("btn-animate").textContent = param("p-fold") > 50 ? "Unfold" : "Fold";
    }

    const spec = HELICES[helixType];
    const N = Math.round(param("p-len"));
    const f = param("p-fold") / 100;
    const pts = generateResidues(N, f, spec);
    const metrics = computeMetrics(pts, f, spec);

    updateTelemetry(metrics, f, spec);
    renderMain(pts, metrics, f, spec);
    graphTick++;
    if (graphTick % 2 === 0 || paused || drag) renderCharts(pts, f, spec);

    requestAnimationFrame(frame);
  }

  updateReadouts();
  requestAnimationFrame(frame);
})();
