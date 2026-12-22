/* ==========================================================================
   Module 02 — 2D Scalar Wave Equation Lab (Finite-Difference Method)
   Centered Damping | 5-pt & 9-pt Stencils | Mur ABC | Obstacles & Slice
   ========================================================================== */
(function () {
  "use strict";

  const { $, setupHiDPICanvas, drawLineChart, getCanvasPointer, bindShortcuts, syncSliderFill } = window.SimUI;

  const W_PX = 900;
  const H_PX = 480;
  const NX = 150;
  const NY = 80;
  const H = 0.01;          // Grid spacing: 10 mm (domain 1.50 m × 0.80 m)
  const BASE_DT = 1 / 120; // Base physical timestep (s)
  const MAX_HIST = 220;

  const canvas = $("sim-canvas");
  const sliceChart = $("slice-chart");
  const diagChart = $("diag-chart");

  // Offscreen pixel buffer for crisp bilinear-upscaled heatmap
  const off = document.createElement("canvas");
  off.width = NX;
  off.height = NY;
  const oc = off.getContext("2d");
  const imgData = oc.createImageData(NX, NY);

  // Simulation fields
  let u = new Float32Array(NX * NY);     // u^n
  let v = new Float32Array(NX * NY);     // u^(n-1)
  let w = new Float32Array(NX * NY);     // u^(n+1)
  let walls = new Uint8Array(NX * NY);   // 1 = rigid obstacle cell
  let emitters = [];                     // [{gx, gy, amp, phase}]
  let probeX = Math.round(NX * 0.65);
  let sliceY = Math.round(NY * 0.5);

  let paused = false;
  let simTime = 0;
  let activePreset = "pulse";
  let tool = "ripple";
  let diagMode = "energy";
  let pointerDown = false;
  let lastSubsteps = 1;
  let lastEffC = 0.45;
  let chartAccum = 0;

  const hist = { E: [], K: [], U: [], probe: [] };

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
    $("v-speed").textContent = param("p-speed").toFixed(2) + " m/s";
    $("v-damp").textContent = param("p-damp").toFixed(2) + " s⁻¹";
    $("v-freq").textContent = param("p-freq").toFixed(1) + " Hz";
  }

  function clearFields() {
    u.fill(0);
    v.fill(0);
    w.fill(0);
    simTime = 0;
    hist.E.length = 0;
    hist.K.length = 0;
    hist.U.length = 0;
    hist.probe.length = 0;
    chartAccum = 0;
  }

  function addGaussianPulse(gx, gy, amp, sigma) {
    const sig2 = 2 * sigma * sigma;
    const rad = Math.ceil(sigma * 3);
    for (let j = -rad; j <= rad; j++) {
      for (let i = -rad; i <= rad; i++) {
        const x = gx + i;
        const y = gy + j;
        if (x > 1 && x < NX - 2 && y > 1 && y < NY - 2) {
          const idx = y * NX + x;
          if (!walls[idx]) {
            const val = amp * Math.exp(-(i * i + j * j) / sig2);
            u[idx] += val;
            v[idx] += val; // zero initial velocity
          }
        }
      }
    }
  }

  function paintWall(gx, gy, radius, state) {
    for (let j = -radius; j <= radius; j++) {
      for (let i = -radius; i <= radius; i++) {
        if (i * i + j * j > radius * radius) continue;
        const x = gx + i;
        const y = gy + j;
        if (x > 0 && x < NX - 1 && y > 0 && y < NY - 1) {
          const idx = y * NX + x;
          walls[idx] = state;
          if (state === 1) {
            u[idx] = 0; v[idx] = 0; w[idx] = 0;
          }
        }
      }
    }
  }

  function loadPreset(name) {
    activePreset = name;
    document.querySelectorAll("#preset-grid .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.preset === name);
    });

    clearFields();
    walls.fill(0);
    emitters = [];
    sliceY = Math.round(NY * 0.5);
    probeX = Math.round(NX * 0.65);

    if (name === "pulse") {
      setSlider("p-speed", 0.54, (v) => v.toFixed(2) + " m/s");
      setSlider("p-damp", 0.35, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-freq", 6.0, (v) => v.toFixed(1) + " Hz");
      $("p-bc").value = "absorbing";
      addGaussianPulse(Math.round(NX * 0.5), Math.round(NY * 0.5), 1.0, 2.6);
    } else if (name === "two-source") {
      setSlider("p-speed", 0.52, (v) => v.toFixed(2) + " m/s");
      setSlider("p-damp", 0.25, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-freq", 7.0, (v) => v.toFixed(1) + " Hz");
      $("p-bc").value = "absorbing";
      emitters = [
        { gx: Math.round(NX * 0.34), gy: Math.round(NY * 0.34), amp: 0.72, phase: 0 },
        { gx: Math.round(NX * 0.34), gy: Math.round(NY * 0.66), amp: 0.72, phase: 0 },
      ];
      probeX = Math.round(NX * 0.72);
    } else if (name === "slit") {
      setSlider("p-speed", 0.54, (v) => v.toFixed(2) + " m/s");
      setSlider("p-damp", 0.20, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-freq", 7.8, (v) => v.toFixed(1) + " Hz");
      $("p-bc").value = "absorbing";
      const bx = Math.round(NX * 0.40);
      for (let y = 1; y < NY - 1; y++) {
        const inSlit1 = Math.abs(y - Math.round(NY * 0.35)) <= 2;
        const inSlit2 = Math.abs(y - Math.round(NY * 0.65)) <= 2;
        if (!inSlit1 && !inSlit2) {
          walls[y * NX + bx] = 1;
          walls[y * NX + bx + 1] = 1;
          walls[y * NX + bx + 2] = 1;
        }
      }
      emitters = [{ gx: Math.round(NX * 0.14), gy: Math.round(NY * 0.5), amp: 1.05, phase: 0 }];
      probeX = Math.round(NX * 0.76);
    } else if (name === "standing") {
      setSlider("p-speed", 0.54, (v) => v.toFixed(2) + " m/s");
      setSlider("p-damp", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-freq", 5.0, (v) => v.toFixed(1) + " Hz");
      $("p-bc").value = "dirichlet";
      // Exact (m=3, n=2) rectangular membrane eigenmode
      for (let y = 1; y < NY - 1; y++) {
        const sy = Math.sin((2 * Math.PI * y) / (NY - 1));
        for (let x = 1; x < NX - 1; x++) {
          const sx = Math.sin((3 * Math.PI * x) / (NX - 1));
          const val = 0.85 * sx * sy;
          u[y * NX + x] = val;
          v[y * NX + x] = val;
        }
      }
      sliceY = Math.round(NY * 0.25);
      probeX = Math.round(NX * 0.17);
    } else if (name === "waveguide") {
      setSlider("p-speed", 0.56, (v) => v.toFixed(2) + " m/s");
      setSlider("p-damp", 0.15, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-freq", 6.5, (v) => v.toFixed(1) + " Hz");
      $("p-bc").value = "absorbing";
      const yTop = Math.round(NY * 0.30);
      const yBot = Math.round(NY * 0.70);
      for (let x = 4; x < Math.round(NX * 0.68); x++) {
        walls[yTop * NX + x] = 1;
        walls[(yTop - 1) * NX + x] = 1;
        walls[yBot * NX + x] = 1;
        walls[(yBot + 1) * NX + x] = 1;
      }
      emitters = [{ gx: 10, gy: Math.round(NY * 0.5), amp: 0.9, phase: 0 }];
      probeX = Math.round(NX * 0.80);
    }

    const st = computeDiagnostics();
    sampleHistory(st);
    updateTelemetry(st);
  }

  function cflLimit() {
    return $("p-stencil").value === "9pt" ? Math.SQRT1_2 * Math.sqrt(1.5) : Math.SQRT1_2;
  }

  function stepWave(dt) {
    const c = param("p-speed");
    const gamma = param("p-damp");
    const freq = param("p-freq");
    const bc = $("p-bc").value;
    const use9pt = $("p-stencil").value === "9pt";
    const C = (c * dt) / H;
    const C2 = C * C;
    const gdt = gamma * dt;
    const invDen = 1 / (1 + gdt);
    const c2 = 1 - gdt;

    lastEffC = C;

    // Update interior nodes
    if (use9pt) {
      const inv6 = 1 / 6;
      for (let y = 1; y < NY - 1; y++) {
        const row = y * NX;
        for (let x = 1; x < NX - 1; x++) {
          const i = row + x;
          if (walls[i]) { w[i] = 0; continue; }
          const lap = (
            4 * (u[i - 1] + u[i + 1] + u[i - NX] + u[i + NX]) +
            (u[i - NX - 1] + u[i - NX + 1] + u[i + NX - 1] + u[i + NX + 1]) -
            20 * u[i]
          ) * inv6;
          w[i] = (2 * u[i] - c2 * v[i] + C2 * lap) * invDen;
        }
      }
    } else {
      for (let y = 1; y < NY - 1; y++) {
        const row = y * NX;
        for (let x = 1; x < NX - 1; x++) {
          const i = row + x;
          if (walls[i]) { w[i] = 0; continue; }
          const lap = u[i - 1] + u[i + 1] + u[i - NX] + u[i + NX] - 4 * u[i];
          w[i] = (2 * u[i] - c2 * v[i] + C2 * lap) * invDen;
        }
      }
    }

    // Apply boundary conditions
    if (bc === "dirichlet") {
      for (let x = 0; x < NX; x++) {
        w[x] = 0;
        w[(NY - 1) * NX + x] = 0;
      }
      for (let y = 0; y < NY; y++) {
        w[y * NX] = 0;
        w[y * NX + (NX - 1)] = 0;
      }
    } else if (bc === "neumann") {
      for (let x = 1; x < NX - 1; x++) {
        w[x] = w[NX + x];
        w[(NY - 1) * NX + x] = w[(NY - 2) * NX + x];
      }
      for (let y = 1; y < NY - 1; y++) {
        w[y * NX] = w[y * NX + 1];
        w[y * NX + (NX - 1)] = w[y * NX + (NX - 2)];
      }
      w[0] = w[NX + 1];
      w[NX - 1] = w[NX + NX - 2];
      w[(NY - 1) * NX] = w[(NY - 2) * NX + 1];
      w[NY * NX - 1] = w[(NY - 2) * NX + NX - 2];
    } else {
      // Mur 1st-order absorbing boundary condition
      const k = (C - 1) / (C + 1);
      for (let x = 1; x < NX - 1; x++) {
        w[x] = u[NX + x] + k * (w[NX + x] - u[x]);
        const bot = (NY - 1) * NX + x;
        const botIn = (NY - 2) * NX + x;
        w[bot] = u[botIn] + k * (w[botIn] - u[bot]);
      }
      for (let y = 1; y < NY - 1; y++) {
        const left = y * NX;
        w[left] = u[left + 1] + k * (w[left + 1] - u[left]);
        const right = y * NX + (NX - 1);
        w[right] = u[right - 1] + k * (w[right - 1] - u[right]);
      }
      w[0] = 0.5 * (w[1] + w[NX]);
      w[NX - 1] = 0.5 * (w[NX - 2] + w[2 * NX - 1]);
      w[(NY - 1) * NX] = 0.5 * (w[(NY - 1) * NX + 1] + w[(NY - 2) * NX]);
      w[NY * NX - 1] = 0.5 * (w[NY * NX - 2] + w[(NY - 1) * NX - 1]);
    }

    // Clamp extreme blow-ups gracefully if user disables auto-substep
    for (let i = 0; i < w.length; i++) {
      if (!Number.isFinite(w[i])) w[i] = 0;
      else if (w[i] > 12) w[i] = 12;
      else if (w[i] < -12) w[i] = -12;
    }

    // Rotate buffers
    const tmp = v;
    v = u;
    u = w;
    w = tmp;

    simTime += dt;

    // Harmonic emitters
    if (emitters.length > 0) {
      const omega = 2 * Math.PI * freq;
      for (const em of emitters) {
        const val = em.amp * Math.sin(omega * simTime + em.phase);
        const idx = em.gy * NX + em.gx;
        if (!walls[idx]) u[idx] = val;
      }
    }

    chartAccum += dt;
  }

  function advanceFrame() {
    const c = param("p-speed");
    const limit = cflLimit();
    const auto = $("t-auto-cfl").checked;
    const rawC = (c * BASE_DT) / H;

    let substeps = 1;
    if (auto && rawC > limit * 0.88) {
      substeps = Math.ceil(rawC / (limit * 0.72));
    }
    lastSubsteps = substeps;
    const subDt = BASE_DT / substeps;
    for (let s = 0; s < substeps; s++) stepWave(subDt);
  }

  function computeDiagnostics() {
    const c = param("p-speed");
    const freq = param("p-freq");
    const dt = BASE_DT / Math.max(1, lastSubsteps);
    const invDt2 = 1 / (dt * dt);
    const h2 = H * H;
    const c2 = c * c;

    let peak = 0;
    let K = 0;
    let U = 0;
    for (let y = 1; y < NY - 1; y++) {
      const row = y * NX;
      for (let x = 1; x < NX - 1; x++) {
        const i = row + x;
        if (walls[i]) continue;
        const a = Math.abs(u[i]);
        if (a > peak) peak = a;
        const du = u[i] - v[i];
        K += 0.5 * du * du * invDt2 * h2;
        const gx = u[i + 1] - u[i];
        const gy = u[i + NX] - u[i];
        U += 0.5 * c2 * (gx * gx + gy * gy);
      }
    }
    const lambda = c / freq;
    return {
      peak,
      K,
      U,
      E: K + U,
      lambda,
      ppw: lambda / H,
      probeVal: u[sliceY * NX + probeX],
    };
  }

  function sampleHistory(st) {
    hist.E.push(st.E);
    hist.K.push(st.K);
    hist.U.push(st.U);
    hist.probe.push(st.probeVal);
    if (hist.E.length > MAX_HIST) {
      hist.E.shift(); hist.K.shift(); hist.U.shift(); hist.probe.shift();
    }
  }

  function updateTelemetry(st) {
    const limit = cflLimit();
    const ratio = lastEffC / limit;

    $("hud-time").textContent = "t = " + simTime.toFixed(2) + " s";
    $("m-cfl").textContent = lastEffC.toFixed(3);
    $("m-cfl").className = "metric-value " + (ratio < 0.85 ? "emerald" : ratio <= 1.0 ? "amber" : "rose");
    $("m-peak").textContent = st.peak.toFixed(3);
    $("m-energy").textContent = st.E.toFixed(4);
    $("m-lambda").textContent = st.lambda.toFixed(3) + " m";
    $("m-ppw").textContent = st.ppw.toFixed(1);
    $("m-ppw").className = "metric-value " + (st.ppw >= 8 ? "emerald" : st.ppw >= 5 ? "amber" : "rose");

    const badge = $("cfl-badge");
    const warnBox = $("cfl-warning");
    if (ratio <= 0.88) {
      badge.className = "badge ok";
      badge.innerHTML = `<span class="status-dot"></span>C = ${lastEffC.toFixed(2)} / ${limit.toFixed(2)} (Stable)`;
      warnBox.hidden = true;
    } else if (ratio <= 1.0) {
      badge.className = "badge warn";
      badge.innerHTML = `<span class="status-dot"></span>C = ${lastEffC.toFixed(2)} / ${limit.toFixed(2)} (Marginal)`;
      warnBox.hidden = false;
    } else {
      badge.className = "badge danger";
      badge.innerHTML = `<span class="status-dot"></span>C = ${lastEffC.toFixed(2)} > ${limit.toFixed(2)} (Unstable!)`;
      warnBox.hidden = false;
    }

    $("eq-cfl-live").textContent = `C = c·Δt/h = ${lastEffC.toFixed(3)} ${lastEffC <= limit ? "≤" : ">"} ${limit.toFixed(3)} (${lastSubsteps}× substep)`;
    $("eq-disp-live").textContent = `λ = ${st.lambda.toFixed(3)} m · ${st.ppw.toFixed(1)} cells/λ (${st.ppw >= 8 ? "well resolved" : "mild dispersion"})`;
    $("slice-label").textContent = "y₀ = " + (sliceY * H).toFixed(2) + " m";
  }

  function renderMain() {
    const cmap = $("p-cmap").value;
    const data = imgData.data;

    for (let y = 0; y < NY; y++) {
      const row = y * NX;
      for (let x = 0; x < NX; x++) {
        const i = row + x;
        const p = i * 4;
        if (walls[i]) {
          data[p] = 52;
          data[p + 1] = 74;
          data[p + 2] = 98;
          data[p + 3] = 255;
          continue;
        }

        const val = u[i];
        const a = Math.tanh(val * 2.2); // smooth compression in [-1, 1]

        if (cmap === "diverging") {
          // Deep indigo-blue (trough) -> dark slate-navy (0) -> cyan -> warm amber (crest)
          if (a >= 0) {
            const t = a;
            data[p] = Math.round(10 + t * 238 * t);
            data[p + 1] = Math.round(22 + t * 190);
            data[p + 2] = Math.round(42 + Math.sin(t * Math.PI * 0.85) * 195);
          } else {
            const t = -a;
            data[p] = Math.round(10 + t * 68);
            data[p + 1] = Math.round(22 + t * 72);
            data[p + 2] = Math.round(42 + t * 195);
          }
        } else if (cmap === "relief") {
          const xm = x > 0 ? u[i - 1] : val;
          const xp = x < NX - 1 ? u[i + 1] : val;
          const ym = y > 0 ? u[i - NX] : val;
          const yp = y < NY - 1 ? u[i + NX] : val;
          const dx = (xp - xm) * 3.8;
          const dy = (yp - ym) * 3.8;
          // Directional lighting
          const ndotl = Math.max(-0.5, Math.min(1, (-dx * 0.55 - dy * 0.65 + 0.52) / Math.hypot(dx, dy, 1)));
          const shade = 0.52 + ndotl * 0.62;
          data[p] = Math.max(0, Math.min(255, Math.round((22 + Math.max(0, a) * 120) * shade)));
          data[p + 1] = Math.max(0, Math.min(255, Math.round((78 + a * 75) * shade)));
          data[p + 2] = Math.max(0, Math.min(255, Math.round((128 + Math.abs(a) * 110) * shade)));
        } else {
          // Iso-contours + glow
          const band = Math.abs(Math.sin(val * 14));
          const line = band < 0.14 ? 1 : 0;
          const b = Math.abs(a);
          data[p] = Math.round(8 + (a > 0 ? b * 175 : b * 40) + line * 95);
          data[p + 1] = Math.round(19 + b * 175 + line * 115);
          data[p + 2] = Math.round(36 + b * 205 + line * 110);
        }
        data[p + 3] = 255;
      }
    }

    oc.putImageData(imgData, 0, 0);

    const { ctx } = setupHiDPICanvas(canvas, W_PX, H_PX);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, W_PX, H_PX);

    // Draw emitters
    for (const em of emitters) {
      const ex = (em.gx + 0.5) * (W_PX / NX);
      const ey = (em.gy + 0.5) * (H_PX / NY);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(ex, ey, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw 1D cross-section probe line & point
    if ($("t-slice").checked) {
      const py = (sliceY + 0.5) * (H_PX / NY);
      const px = (probeX + 0.5) * (W_PX / NX);
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(W_PX, py);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#08111e";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Subtle crisp frame
    ctx.strokeStyle = "rgba(56, 217, 232, 0.3)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W_PX - 2, H_PX - 2);
  }

  function renderCharts() {
    // 1D Slice along sliceY
    const slice = new Array(NX);
    const row = sliceY * NX;
    for (let x = 0; x < NX; x++) slice[x] = u[row + x];

    drawLineChart(sliceChart, {
      height: 180,
      symmetric: true,
      minSpan: 0.25,
      yUnit: "u",
      xLeftLabel: "0.0 m",
      xLabel: "1.50 m",
      markerX: probeX / (NX - 1),
      series: [
        { data: slice, color: "#38d9e8", width: 2, fill: "rgba(56, 217, 232, 0.10)" },
      ],
    });

    if (diagMode === "energy") {
      drawLineChart(diagChart, {
        height: 180,
        includeZero: true,
        yUnit: "E",
        xLeftLabel: "older",
        xLabel: "now",
        maxSamples: MAX_HIST,
        formatY: (v) => v.toFixed(3),
        series: [
          { data: hist.K, color: "#38d9e8", width: 1.5 },
          { data: hist.U, color: "#a78bfa", width: 1.5 },
          { data: hist.E, color: "#f59e0b", width: 2.1 },
        ],
      });
    } else {
      drawLineChart(diagChart, {
        height: 180,
        symmetric: true,
        minSpan: 0.2,
        yUnit: "u(xp)",
        xLeftLabel: "older",
        xLabel: "now",
        maxSamples: MAX_HIST,
        series: [
          { data: hist.probe, color: "#f59e0b", width: 2 },
        ],
      });
    }
  }

  // Pointer interaction
  function handlePointer(e) {
    const [px, py] = getCanvasPointer(canvas, e, W_PX, H_PX);
    const gx = Math.max(1, Math.min(NX - 2, Math.round((px / W_PX) * NX)));
    const gy = Math.max(1, Math.min(NY - 2, Math.round((py / H_PX) * NY)));
    if (tool === "ripple") {
      addGaussianPulse(gx, gy, 0.65, 2.3);
    } else if (tool === "wall") {
      paintWall(gx, gy, 2, 1);
    } else if (tool === "erase") {
      paintWall(gx, gy, 3, 0);
    }
  }

  canvas.addEventListener("pointerdown", (e) => {
    pointerDown = true;
    canvas.setPointerCapture(e.pointerId);
    handlePointer(e);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!pointerDown) return;
    handlePointer(e);
  });
  canvas.addEventListener("pointerup", () => { pointerDown = false; });
  canvas.addEventListener("pointercancel", () => { pointerDown = false; });

  // UI Wiring
  function setPaused(val) {
    paused = val;
    $("btn-pause").textContent = paused ? "Resume" : "Pause";
    const mb = $("mode-badge");
    mb.textContent = paused ? "Paused" : "Running";
    mb.className = "badge " + (paused ? "warn" : "info");
  }

  $("btn-pause").addEventListener("click", () => setPaused(!paused));
  $("btn-step").addEventListener("click", () => {
    setPaused(true);
    advanceFrame();
    const st = computeDiagnostics();
    sampleHistory(st);
    updateTelemetry(st);
    renderMain();
    renderCharts();
  });
  $("btn-reset").addEventListener("click", () => {
    loadPreset(activePreset);
    setPaused(false);
  });
  $("btn-pulse").addEventListener("click", () => {
    addGaussianPulse(Math.round(NX * 0.5), Math.round(NY * 0.5), 1.0, 2.6);
  });
  $("btn-clear-walls").addEventListener("click", () => walls.fill(0));

  document.querySelectorAll("#preset-grid .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      loadPreset(chip.dataset.preset);
      setPaused(false);
    });
  });

  document.querySelectorAll("[data-tool]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tool = btn.dataset.tool;
      document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("active", b === btn));
      const hints = {
        ripple: "Tap or drag to emit Gaussian ripples · Dashed line = cross-section probe",
        wall: "Drag to draw rigid reflecting obstacles inside the domain",
        erase: "Drag to erase internal obstacle walls",
      };
      $("canvas-hint").textContent = hints[tool];
    });
  });

  document.querySelectorAll("[data-diag-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      diagMode = btn.dataset.diagTab;
      document.querySelectorAll("[data-diag-tab]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      $("diag-legend").innerHTML = diagMode === "energy"
        ? '<span class="legend-item"><span class="legend-swatch" style="background:#f59e0b"></span>Total E</span><span class="legend-item"><span class="legend-swatch" style="background:#38d9e8"></span>Kinetic K</span><span class="legend-item"><span class="legend-swatch" style="background:#a78bfa"></span>Potential U</span>'
        : '<span class="legend-item"><span class="legend-swatch" style="background:#f59e0b"></span>Probe displacement u(xₚ, y₀, t)</span>';
      renderCharts();
    });
  });

  ["p-speed", "p-damp", "p-freq"].forEach((id) => {
    $(id).addEventListener("input", updateReadouts);
  });

  bindShortcuts({
    togglePause: () => setPaused(!paused),
    reset: () => { loadPreset(activePreset); setPaused(false); },
    custom: (e) => {
      if (e.key === "p" || e.key === "P") {
        addGaussianPulse(Math.round(NX * 0.5), Math.round(NY * 0.5), 1.0, 2.6);
      }
    },
  });

  // Main Animation Loop
  let lastT = null;
  let acc = 0;
  let graphTick = 0;

  function frame(t) {
    if (lastT === null) lastT = t;
    const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000));
    lastT = t;

    if (!paused) {
      acc += dt;
      while (acc >= BASE_DT) {
        advanceFrame();
        acc -= BASE_DT;
      }
    }

    const st = computeDiagnostics();
    if (!paused && chartAccum >= 0.04) {
      chartAccum = 0;
      sampleHistory(st);
    }

    updateTelemetry(st);
    renderMain();
    graphTick++;
    if (graphTick % 2 === 0 || paused) renderCharts();

    requestAnimationFrame(frame);
  }

  updateReadouts();
  loadPreset("pulse");
  requestAnimationFrame(frame);
})();
