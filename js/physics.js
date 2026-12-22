/* ==========================================================================
   Module 01 — 2D Rigid-Body Dynamics & Collision Lab
   SI Units | Sequential Impulse Solver | Coulomb Friction | Energy Tracking
   ========================================================================== */
(function () {
  "use strict";

  const { $, setupHiDPICanvas, drawLineChart, drawHistogram, getCanvasPointer, bindShortcuts, syncSliderFill } = window.SimUI;

  // World & rendering dimensions
  const W_PX = 900;
  const H_PX = 480;
  const SCALE = 100;           // 100 px = 1.00 m
  const WORLD_W = W_PX / SCALE; // 9.0 m
  const WORLD_H = H_PX / SCALE; // 4.8 m
  const SUB_DT = 1 / 240;      // Fixed physics substep (s)
  const SOLVER_ITERS = 6;      // Sequential impulse iterations
  const MAX_BALLS = 64;
  const SLOP = 0.002;          // 2 mm penetration allowance
  const POS_PCT = 0.45;        // Positional correction gain
  const MAX_HIST = 220;        // Chart samples (~10 s)

  const canvas = $("sim-canvas");
  const energyChart = $("energy-chart");
  const kinChart = $("kin-chart");

  const PALETTE = [
    "#38d9e8", "#5eead4", "#60a5fa", "#818cf8", "#a78bfa",
    "#34d399", "#fbbf24", "#fb923c", "#f472b6", "#22d3ee"
  ];

  // State
  let balls = [];
  let rings = [];
  let paused = false;
  let simTime = 0;
  let activePreset = "bounce";
  let kinMode = "hist";
  let lastImpulsePeak = 0;
  let held = null;
  let dragHistory = [];
  let refEnergy = null;
  let chartAccum = 0;
  let nextColorIdx = 0;

  // History buffers
  const hist = { E: [], Kt: [], Kr: [], U: [], vrms: [] };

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
    $("v-g").textContent = param("p-g").toFixed(2) + " m/s²";
    $("v-e").textContent = param("p-e").toFixed(2);
    $("v-mu").textContent = param("p-mu").toFixed(2);
    $("v-drag").textContent = param("p-drag").toFixed(2) + " s⁻¹";
    $("v-rho").textContent = param("p-rho").toFixed(0) + " kg/m²";
  }

  function makeBall(opts) {
    const rho = param("p-rho");
    const r = opts.r ?? (0.14 + Math.random() * 0.14);
    const m = rho * Math.PI * r * r;
    const I = 0.5 * m * r * r;
    return {
      x: opts.x ?? (0.6 + Math.random() * (WORLD_W - 1.2)),
      y: opts.y ?? (0.5 + Math.random() * 1.4),
      r,
      m,
      invM: 1 / m,
      I,
      invI: 1 / I,
      vx: opts.vx ?? (Math.random() * 3.0 - 1.5),
      vy: opts.vy ?? 0,
      angle: opts.angle ?? Math.random() * Math.PI * 2,
      omega: opts.omega ?? 0,
      color: opts.color ?? PALETTE[nextColorIdx++ % PALETTE.length],
      trail: [],
    };
  }

  function recomputeMasses() {
    const rho = param("p-rho");
    for (const b of balls) {
      b.m = rho * Math.PI * b.r * b.r;
      b.invM = 1 / b.m;
      b.I = 0.5 * b.m * b.r * b.r;
      b.invI = 1 / b.I;
    }
    const en = computeStats();
    refEnergy = en.E;
  }

  function clearHistory() {
    hist.E.length = 0;
    hist.Kt.length = 0;
    hist.Kr.length = 0;
    hist.U.length = 0;
    hist.vrms.length = 0;
    chartAccum = 0;
  }

  function loadPreset(name) {
    activePreset = name;
    document.querySelectorAll("#preset-grid .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.preset === name);
    });

    balls = [];
    rings = [];
    held = null;
    simTime = 0;
    lastImpulsePeak = 0;
    nextColorIdx = 0;
    clearHistory();

    if (name === "bounce") {
      setSlider("p-g", 9.81, (v) => v.toFixed(2) + " m/s²");
      setSlider("p-e", 0.85, (v) => v.toFixed(2));
      setSlider("p-mu", 0.30, (v) => v.toFixed(2));
      setSlider("p-drag", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-rho", 50, (v) => v.toFixed(0) + " kg/m²");
      for (let i = 0; i < 12; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        balls.push(makeBall({
          x: 1.6 + col * 1.9 + (Math.random() - 0.5) * 0.45,
          y: 0.7 + row * 0.78 + (Math.random() - 0.5) * 0.15,
          r: 0.16 + Math.random() * 0.12,
          vx: (Math.random() - 0.5) * 3.8,
          vy: (Math.random() - 0.5) * 0.6,
          omega: (Math.random() - 0.5) * 6,
        }));
      }
    } else if (name === "gas") {
      setSlider("p-g", 0, (v) => v.toFixed(2) + " m/s²");
      setSlider("p-e", 1.0, (v) => v.toFixed(2));
      setSlider("p-mu", 0.0, (v) => v.toFixed(2));
      setSlider("p-drag", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-rho", 50, (v) => v.toFixed(0) + " kg/m²");
      for (let i = 0; i < 24; i++) {
        const col = i % 6;
        const row = Math.floor(i / 6);
        const speed = 2.6 + Math.random() * 2.2;
        const ang = Math.random() * Math.PI * 2;
        balls.push(makeBall({
          x: 1.0 + col * 1.35 + (Math.random() - 0.5) * 0.2,
          y: 0.75 + row * 1.05 + (Math.random() - 0.5) * 0.2,
          r: 0.14 + (i % 3) * 0.04,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          omega: 0,
        }));
      }
    } else if (name === "cradle") {
      setSlider("p-g", 0, (v) => v.toFixed(2) + " m/s²");
      setSlider("p-e", 1.0, (v) => v.toFixed(2));
      setSlider("p-mu", 0.0, (v) => v.toFixed(2));
      setSlider("p-drag", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-rho", 80, (v) => v.toFixed(0) + " kg/m²");
      const r = 0.28;
      const cy = WORLD_H * 0.5;
      // Incoming striker
      balls.push(makeBall({ x: 1.4, y: cy, r, vx: 5.2, vy: 0, color: "#f59e0b" }));
      // Target stationary chain
      for (let i = 0; i < 5; i++) {
        balls.push(makeBall({
          x: 3.9 + i * (r * 2 + 0.004),
          y: cy,
          r,
          vx: 0,
          vy: 0,
          color: "#38d9e8",
        }));
      }
    } else if (name === "spin") {
      setSlider("p-g", 9.81, (v) => v.toFixed(2) + " m/s²");
      setSlider("p-e", 0.62, (v) => v.toFixed(2));
      setSlider("p-mu", 0.72, (v) => v.toFixed(2));
      setSlider("p-drag", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-rho", 60, (v) => v.toFixed(0) + " kg/m²");
      balls.push(makeBall({ x: 1.1, y: 1.3, r: 0.30, vx: 4.8, vy: 0, omega: -14, color: "#f59e0b" }));
      balls.push(makeBall({ x: 2.2, y: 0.9, r: 0.26, vx: 3.2, vy: 0, omega: 16, color: "#38d9e8" }));
      balls.push(makeBall({ x: 6.5, y: 1.6, r: 0.34, vx: -4.2, vy: 0, omega: 12, color: "#a78bfa" }));
      balls.push(makeBall({ x: 7.4, y: 0.85, r: 0.24, vx: -2.4, vy: 0, omega: -18, color: "#34d399" }));
    } else if (name === "mass") {
      setSlider("p-g", 4.0, (v) => v.toFixed(2) + " m/s²");
      setSlider("p-e", 0.98, (v) => v.toFixed(2));
      setSlider("p-mu", 0.15, (v) => v.toFixed(2));
      setSlider("p-drag", 0.0, (v) => v.toFixed(2) + " s⁻¹");
      setSlider("p-rho", 60, (v) => v.toFixed(0) + " kg/m²");
      // One large heavy disk + cluster of light disks
      balls.push(makeBall({ x: 1.5, y: 2.4, r: 0.56, vx: 3.6, vy: -0.4, color: "#f59e0b" }));
      for (let i = 0; i < 14; i++) {
        balls.push(makeBall({
          x: 4.5 + (i % 4) * 0.72 + Math.random() * 0.2,
          y: 0.9 + Math.floor(i / 4) * 0.82,
          r: 0.13 + Math.random() * 0.05,
          vx: (Math.random() - 0.5) * 1.4,
          vy: (Math.random() - 0.5) * 1.4,
          color: "#38d9e8",
        }));
      }
    }

    const st = computeStats();
    refEnergy = st.E;
    sampleHistory(st);
    updateTelemetry(st);
  }

  function addRing(x, y, strength) {
    if (strength < 3) return;
    if (rings.length > 24) rings.shift();
    rings.push({ x, y, r: 0.05, maxR: Math.min(0.75, 0.16 + strength * 0.008), life: 1 });
  }

  function resolveContactImpulse(a, b, nx, ny, e, mu, restThresh, isWall) {
    const rAx = nx * a.r;
    const rAy = ny * a.r;
    const rBx = isWall ? 0 : -nx * b.r;
    const rBy = isWall ? 0 : -ny * b.r;

    const vAx = a.vx - a.omega * rAy;
    const vAy = a.vy + a.omega * rAx;
    const vBx = isWall ? 0 : (b.vx - b.omega * rBy);
    const vBy = isWall ? 0 : (b.vy + b.omega * rBx);

    const rvx = vBx - vAx;
    const rvy = vBy - vAy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;

    const ia = a === held ? 0 : a.invM;
    const ib = (isWall || b === held) ? 0 : b.invM;
    const iIA = a === held ? 0 : a.invI;
    const iIB = (isWall || b === held) ? 0 : b.invI;
    const invMassN = ia + ib;
    if (invMassN === 0) return;

    const effE = (e >= 0.999 || Math.abs(vn) > restThresh) ? e : 0;
    const Jn = -(1 + effE) * vn / invMassN;

    const jnx = Jn * nx;
    const jny = Jn * ny;

    a.vx -= jnx * ia;
    a.vy -= jny * ia;
    if (!isWall) {
      b.vx += jnx * ib;
      b.vy += jny * ib;
    }

    if (Jn > lastImpulsePeak * 0.7) {
      lastImpulsePeak = Math.max(lastImpulsePeak, Jn);
    }

    // Tangential Coulomb friction with angular coupling
    if (mu > 0) {
      const tx = -ny;
      const ty = nx;
      const vAx2 = a.vx - a.omega * rAy;
      const vAy2 = a.vy + a.omega * rAx;
      const vBx2 = isWall ? 0 : (b.vx - b.omega * rBy);
      const vBy2 = isWall ? 0 : (b.vy + b.omega * rBx);
      const vt = (vBx2 - vAx2) * tx + (vBy2 - vAy2) * ty;

      const rACrossT = rAx * ty - rAy * tx;
      const rBCrossT = isWall ? 0 : (rBx * ty - rBy * tx);
      const invMassT = ia + ib + rACrossT * rACrossT * iIA + rBCrossT * rBCrossT * iIB;
      if (invMassT > 0) {
        let Jt = -vt / invMassT;
        const maxJt = mu * Jn;
        Jt = Math.max(-maxJt, Math.min(maxJt, Jt));
        const jtx = Jt * tx;
        const jty = Jt * ty;

        a.vx -= jtx * ia;
        a.vy -= jty * ia;
        a.omega -= (rAx * jty - rAy * jtx) * iIA;
        if (!isWall) {
          b.vx += jtx * ib;
          b.vy += jty * ib;
          b.omega += (rBx * jty - rBy * jtx) * iIB;
        }
      }
    }

    return Jn;
  }

  function stepPhysics(dt) {
    const g = param("p-g");
    const e = param("p-e");
    const mu = param("p-mu");
    const drag = param("p-drag");
    const damping = drag > 0 ? Math.exp(-drag * dt) : 1;
    const conservativeWalls = (e >= 0.999 && mu === 0 && drag === 0);
    const restThresh = 0.25;

    // 1. Integrate forces & velocities (Velocity Verlet — exact for constant g!)
    for (const b of balls) {
      if (b === held) continue;
      if (drag > 0) {
        b.vy += g * dt;
        b.vx *= damping;
        b.vy *= damping;
        b.omega *= damping;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      } else {
        b.x += b.vx * dt;
        b.y += b.vy * dt + 0.5 * g * dt * dt;
        b.vy += g * dt;
      }
      b.angle += b.omega * dt;

      // Exact wall contact check for energy conservation when conservative
      if (b.x < b.r) {
        b.x = b.r;
        const Jn = resolveContactImpulse(b, null, -1, 0, e, mu, restThresh, true);
        if (Jn) addRing(0, b.y, Jn);
      } else if (b.x > WORLD_W - b.r) {
        b.x = WORLD_W - b.r;
        const Jn = resolveContactImpulse(b, null, 1, 0, e, mu, restThresh, true);
        if (Jn) addRing(WORLD_W, b.y, Jn);
      }

      if (b.y < b.r) {
        if (conservativeWalls) {
          const dy = b.r - b.y;
          const vSq = b.vy * b.vy + 2 * g * dy;
          b.y = b.r;
          b.vy = Math.sqrt(Math.max(0, vSq));
        } else {
          b.y = b.r;
          const Jn = resolveContactImpulse(b, null, 0, -1, e, mu, restThresh, true);
          if (Jn) addRing(b.x, 0, Jn);
        }
      } else if (b.y > WORLD_H - b.r) {
        if (conservativeWalls) {
          // Exact kinetic+potential energy match at floor bounce (moving up raises U by m·g·over)
          const over = b.y - (WORLD_H - b.r);
          const vSq = Math.max(0, b.vy * b.vy - 2 * g * over);
          b.y = WORLD_H - b.r;
          b.vy = -Math.sqrt(vSq);
        } else {
          b.y = WORLD_H - b.r;
          const Jn = resolveContactImpulse(b, null, 0, 1, e, mu, restThresh, true);
          if (Jn) addRing(b.x, WORLD_H, Jn);
        }
      }
    }

    // 2. Detect ball-ball contacts
    const contacts = [];
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.r + b.r;
        const dSq = dx * dx + dy * dy;
        if (dSq >= minDist * minDist) continue;
        const d = Math.sqrt(dSq);
        const nx = d > 1e-6 ? dx / d : 1;
        const ny = d > 1e-6 ? dy / d : 0;
        const pen = minDist - d;
        contacts.push({ a, b, nx, ny, pen });
      }
    }

    // 3. Multi-iteration sequential velocity solver
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      for (let k = 0; k < contacts.length; k++) {
        const c = contacts[k];
        const Jn = resolveContactImpulse(c.a, c.b, c.nx, c.ny, e, mu, restThresh, false);
        if (iter === 0 && Jn) {
          addRing(c.a.x + c.nx * c.a.r, c.a.y + c.ny * c.a.r, Jn);
        }
      }
      // Keep walls solid across iterations
      for (const b of balls) {
        if (b === held) continue;
        if (b.x <= b.r + 1e-5 && b.vx < 0) resolveContactImpulse(b, null, -1, 0, e, mu, restThresh, true);
        if (b.x >= WORLD_W - b.r - 1e-5 && b.vx > 0) resolveContactImpulse(b, null, 1, 0, e, mu, restThresh, true);
        if (b.y <= b.r + 1e-5 && b.vy < 0) resolveContactImpulse(b, null, 0, -1, e, mu, restThresh, true);
        if (b.y >= WORLD_H - b.r - 1e-5 && b.vy > 0) resolveContactImpulse(b, null, 0, 1, e, mu, restThresh, true);
      }
    }

    // 4. Positional correction with slop (prevents jitter in resting stacks)
    for (const c of contacts) {
      const ia = c.a === held ? 0 : c.a.invM;
      const ib = c.b === held ? 0 : c.b.invM;
      const s = ia + ib;
      if (s === 0) continue;
      const corr = Math.max(0, c.pen - SLOP) * POS_PCT / s;
      c.a.x -= c.nx * corr * ia;
      c.a.y -= c.ny * corr * ia;
      c.b.x += c.nx * corr * ib;
      c.b.y += c.ny * corr * ib;
    }

    // Clamp strictly inside bounds
    for (const b of balls) {
      b.x = Math.max(b.r, Math.min(WORLD_W - b.r, b.x));
      b.y = Math.max(b.r, Math.min(WORLD_H - b.r, b.y));
    }

    // Decay contact rings & slowly decay peak readout
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= dt * 3.0;
      rings[i].r += dt * 1.1;
      if (rings[i].life <= 0) rings.splice(i, 1);
    }

    simTime += dt;
    chartAccum += dt;
  }

  function computeStats() {
    const g = param("p-g");
    let Kt = 0, Kr = 0, U = 0, px = 0, py = 0, sumM = 0, sumV = 0, sumV2 = 0;
    let comX = 0, comY = 0;
    for (const b of balls) {
      const v2 = b.vx * b.vx + b.vy * b.vy;
      Kt += 0.5 * b.m * v2;
      Kr += 0.5 * b.I * b.omega * b.omega;
      U += b.m * g * (WORLD_H - b.r - b.y);
      px += b.m * b.vx;
      py += b.m * b.vy;
      sumM += b.m;
      sumV += Math.sqrt(v2);
      sumV2 += v2;
      comX += b.m * b.x;
      comY += b.m * b.y;
    }
    const n = balls.length;
    const E = Kt + Kr + U;
    return {
      E, Kt, Kr, U,
      P: Math.hypot(px, py),
      vMean: n ? sumV / n : 0,
      vRms: n ? Math.sqrt(sumV2 / n) : 0,
      comX: sumM ? comX / sumM : WORLD_W / 2,
      comY: sumM ? comY / sumM : WORLD_H / 2,
    };
  }

  function sampleHistory(st) {
    hist.E.push(st.E);
    hist.Kt.push(st.Kt);
    hist.Kr.push(st.Kr);
    hist.U.push(st.U);
    hist.vrms.push(st.vRms);
    if (hist.E.length > MAX_HIST) {
      hist.E.shift(); hist.Kt.shift(); hist.Kr.shift(); hist.U.shift(); hist.vrms.shift();
    }
  }

  function updateTelemetry(st) {
    $("hud-time").textContent = "t = " + simTime.toFixed(2) + " s";
    $("hud-bodies").textContent = balls.length + (balls.length === 1 ? " body" : " bodies");
    $("m-total").textContent = st.E.toFixed(1) + " J";
    $("m-ke").textContent = (st.Kt + st.Kr).toFixed(1) + " J";
    $("m-pe").textContent = st.U.toFixed(1) + " J";
    $("m-mom").textContent = st.P.toFixed(1) + " N·s";

    const driftPct = (refEnergy && refEnergy > 1e-4) ? ((st.E - refEnergy) / refEnergy) * 100 : 0;
    const driftEl = $("m-drift");
    driftEl.textContent = (driftPct >= 0 ? "+" : "") + driftPct.toFixed(2) + "%";
    driftEl.className = "metric-value " + (Math.abs(driftPct) < 1.0 ? "emerald" : Math.abs(driftPct) < 5 ? "amber" : "rose");

    $("eq-impulse-live").textContent = "Last peak collision impulse: " + lastImpulsePeak.toFixed(2) + " N·s";
    $("eq-energy-live").textContent = "E = " + st.E.toFixed(2) + " J · ΔE/E₀ = " + (driftPct >= 0 ? "+" : "") + driftPct.toFixed(2) + "%";
    $("mean-speed-lbl").innerHTML = "v<sub>mean</sub> = " + st.vMean.toFixed(2) + " m/s · v<sub>rms</sub> = " + st.vRms.toFixed(2) + " m/s";
  }

  function renderMain(st) {
    const { ctx } = setupHiDPICanvas(canvas, W_PX, H_PX);
    ctx.clearRect(0, 0, W_PX, H_PX);

    // Subtle radial backdrop
    const bgGrad = ctx.createRadialGradient(W_PX * 0.5, H_PX * 0.35, 30, W_PX * 0.5, H_PX * 0.5, W_PX * 0.72);
    bgGrad.addColorStop(0, "#0e1d33");
    bgGrad.addColorStop(1, "#07101c");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W_PX, H_PX);

    // Meter drafting grid
    if ($("t-grid").checked) {
      ctx.strokeStyle = "rgba(56, 98, 140, 0.14)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= WORLD_W; x += 0.5) {
        ctx.beginPath();
        ctx.moveTo(x * SCALE, 0);
        ctx.lineTo(x * SCALE, H_PX);
        ctx.stroke();
      }
      for (let y = 0; y <= WORLD_H; y += 0.5) {
        ctx.beginPath();
        ctx.moveTo(0, y * SCALE);
        ctx.lineTo(W_PX, y * SCALE);
        ctx.stroke();
      }

      // Major 1m lines + ruler labels
      ctx.strokeStyle = "rgba(56, 217, 232, 0.08)";
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = "rgba(152, 175, 199, 0.48)";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      for (let x = 1; x < WORLD_W; x++) {
        ctx.beginPath();
        ctx.moveTo(x * SCALE, 0);
        ctx.lineTo(x * SCALE, H_PX);
        ctx.stroke();
        ctx.fillText(x + " m", x * SCALE + 4, H_PX - 4);
      }
      ctx.textBaseline = "top";
      for (let y = 1; y < WORLD_H; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * SCALE);
        ctx.lineTo(W_PX, y * SCALE);
        ctx.stroke();
        ctx.fillText((WORLD_H - y).toFixed(1) + "m", 4, y * SCALE + 3);
      }
    }

    // Contact rings
    for (const ring of rings) {
      ctx.strokeStyle = `rgba(56, 217, 232, ${Math.max(0, ring.life * 0.65).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ring.x * SCALE, ring.y * SCALE, ring.r * SCALE, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Motion trails
    if ($("t-trails").checked) {
      for (const b of balls) {
        if (b.trail.length < 2) continue;
        for (let i = 1; i < b.trail.length; i++) {
          const alpha = (i / b.trail.length) * 0.32;
          ctx.strokeStyle = b.color + Math.round(alpha * 255).toString(16).padStart(2, "0");
          ctx.lineWidth = Math.max(1.5, b.r * SCALE * 0.25 * (i / b.trail.length));
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(b.trail[i - 1][0] * SCALE, b.trail[i - 1][1] * SCALE);
          ctx.lineTo(b.trail[i][0] * SCALE, b.trail[i][1] * SCALE);
          ctx.stroke();
        }
      }
    }

    // Rigid-body disks
    const showVel = $("t-vel").checked;
    for (const b of balls) {
      const cx = b.x * SCALE;
      const cy = b.y * SCALE;
      const rp = b.r * SCALE;

      // Soft ambient drop shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
      ctx.beginPath();
      ctx.arc(cx + 2, cy + 4, rp, 0, Math.PI * 2);
      ctx.fill();

      // Metallic shaded sphere fill
      const grad = ctx.createRadialGradient(cx - rp * 0.3, cy - rp * 0.32, rp * 0.1, cx, cy, rp);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.28, b.color);
      grad.addColorStop(1, "#0b1a2d");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rp, 0, Math.PI * 2);
      ctx.fill();

      // Outer rim highlight
      ctx.strokeStyle = b === held ? "#ffffff" : b.color;
      ctx.lineWidth = b === held ? 2.5 : 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, rp, 0, Math.PI * 2);
      ctx.stroke();

      // Rotation indicator spoke + dot
      const sx = cx + Math.cos(b.angle) * rp * 0.78;
      const sy = cy + Math.sin(b.angle) * rp * 0.78;
      ctx.strokeStyle = "rgba(6, 16, 28, 0.72)";
      ctx.lineWidth = Math.max(1.8, rp * 0.1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, rp * 0.11), 0, Math.PI * 2);
      ctx.fill();

      // Velocity vector arrow
      if (showVel) {
        const spd = Math.hypot(b.vx, b.vy);
        if (spd > 0.25) {
          const len = Math.min(72, spd * 11);
          const ux = b.vx / spd;
          const uy = b.vy / spd;
          const ex = cx + ux * (rp + len);
          const ey = cy + uy * (rp + len);
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + ux * rp, cy + uy * rp);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          // Arrowhead
          const ah = 6;
          ctx.fillStyle = "rgba(245, 158, 11, 0.95)";
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - ux * ah - uy * 3.5, ey - uy * ah + ux * 3.5);
          ctx.lineTo(ex - ux * ah + uy * 3.5, ey - uy * ah - ux * 3.5);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Center of Mass crosshair
    if ($("t-com").checked && balls.length > 0) {
      const mx = st.comX * SCALE;
      const my = st.comY * SCALE;
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(mx - 12, my); ctx.lineTo(mx + 12, my);
      ctx.moveTo(mx, my - 12); ctx.lineTo(mx, my + 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = "#34d399";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText("COM", mx + 9, my - 4);
    }

    // Drag velocity badge
    if (held) {
      const spd = Math.hypot(held.vx, held.vy);
      ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = "#f2f7fd";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText("v = " + spd.toFixed(1) + " m/s", held.x * SCALE, held.y * SCALE - held.r * SCALE - 8);
    }

    // Arena boundary frame
    ctx.strokeStyle = "rgba(56, 217, 232, 0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W_PX - 2, H_PX - 2);
  }

  function renderCharts() {
    drawLineChart(energyChart, {
      height: 180,
      includeZero: true,
      yUnit: "J",
      xLeftLabel: "older",
      xLabel: "now",
      maxSamples: MAX_HIST,
      series: [
        { data: hist.Kt, color: "#34d399", width: 1.5 },
        { data: hist.Kr, color: "#a78bfa", width: 1.5 },
        { data: hist.U, color: "#f59e0b", width: 1.5 },
        { data: hist.E, color: "#38d9e8", width: 2.2 },
      ],
    });

    if (kinMode === "hist") {
      const speeds = balls.map((b) => Math.hypot(b.vx, b.vy));
      const maxS = Math.max(4, Math.ceil(Math.max(0, ...speeds) / 2) * 2);
      drawHistogram(kinChart, speeds, {
        height: 180,
        bins: 12,
        maxVal: maxS,
        unit: "m/s",
        title: "Count vs speed",
      });
    } else {
      drawLineChart(kinChart, {
        height: 180,
        includeZero: true,
        yUnit: "m/s",
        xLeftLabel: "older",
        xLabel: "now",
        maxSamples: MAX_HIST,
        series: [
          { data: hist.vrms, color: "#38d9e8", width: 2, fill: "rgba(56, 217, 232, 0.14)" },
        ],
      });
    }
  }

  // Pointer Interaction (Throw / Double-click spawn / Right-click remove)
  function worldPoint(e) {
    const [px, py] = getCanvasPointer(canvas, e, W_PX, H_PX);
    return [px / SCALE, py / SCALE];
  }

  canvas.addEventListener("pointerdown", (e) => {
    const [x, y] = worldPoint(e);
    if (e.button === 2) {
      const idx = balls.findIndex((b) => Math.hypot(x - b.x, y - b.y) < b.r + 0.08);
      if (idx >= 0) {
        balls.splice(idx, 1);
        refEnergy = computeStats().E;
      }
      return;
    }
    const target = balls.find((b) => Math.hypot(x - b.x, y - b.y) < b.r + 0.10);
    if (target) {
      held = target;
      held.vx = 0;
      held.vy = 0;
      held.omega *= 0.2;
      dragHistory = [[x, y, performance.now()]];
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!held) return;
    const [x, y] = worldPoint(e);
    const t = performance.now();
    held.x = Math.max(held.r, Math.min(WORLD_W - held.r, x));
    held.y = Math.max(held.r, Math.min(WORLD_H - held.r, y));
    dragHistory.push([held.x, held.y, t]);
    while (dragHistory.length > 6 || (dragHistory.length > 2 && t - dragHistory[0][2] > 90)) {
      dragHistory.shift();
    }
    const first = dragHistory[0];
    const dt = Math.max(0.012, (t - first[2]) / 1000);
    held.vx = Math.max(-14, Math.min(14, (held.x - first[0]) / dt));
    held.vy = Math.max(-14, Math.min(14, (held.y - first[1]) / dt));
  });

  function releaseHeld() {
    if (held) {
      refEnergy = computeStats().E;
      held = null;
      dragHistory = [];
    }
  }
  canvas.addEventListener("pointerup", releaseHeld);
  canvas.addEventListener("pointercancel", releaseHeld);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("dblclick", (e) => {
    if (balls.length >= MAX_BALLS) return;
    const [x, y] = worldPoint(e);
    balls.push(makeBall({
      x: Math.max(0.3, Math.min(WORLD_W - 0.3, x)),
      y: Math.max(0.3, Math.min(WORLD_H - 0.3, y)),
    }));
    refEnergy = computeStats().E;
  });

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
    for (let i = 0; i < 4; i++) stepPhysics(SUB_DT);
    const st = computeStats();
    sampleHistory(st);
    updateTelemetry(st);
    renderMain(st);
    renderCharts();
  });
  $("btn-reset").addEventListener("click", () => {
    loadPreset(activePreset);
    setPaused(false);
  });
  $("btn-add").addEventListener("click", () => {
    if (balls.length >= MAX_BALLS) return;
    balls.push(makeBall({}));
    refEnergy = computeStats().E;
  });
  $("btn-clear").addEventListener("click", () => {
    if (balls.length > 0) {
      balls.pop();
      refEnergy = computeStats().E;
    }
  });

  document.querySelectorAll("#preset-grid .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      loadPreset(chip.dataset.preset);
      setPaused(false);
    });
  });

  document.querySelectorAll("[data-kin-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      kinMode = btn.dataset.kinTab;
      document.querySelectorAll("[data-kin-tab]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      renderCharts();
    });
  });

  ["p-g", "p-e", "p-mu", "p-drag", "p-rho"].forEach((id) => {
    $(id).addEventListener("input", () => {
      updateReadouts();
      if (id === "p-rho") recomputeMasses();
      if (id === "p-g" || id === "p-e") refEnergy = computeStats().E;
    });
  });

  bindShortcuts({
    togglePause: () => setPaused(!paused),
    reset: () => { loadPreset(activePreset); setPaused(false); },
    custom: (e) => {
      if ((e.key === "n" || e.key === "N") && balls.length < MAX_BALLS) {
        balls.push(makeBall({}));
        refEnergy = computeStats().E;
      }
    },
  });

  // Main Animation Loop
  let lastT = null;
  let acc = 0;
  let trailTick = 0;
  let graphTick = 0;

  function frame(t) {
    if (lastT === null) lastT = t;
    const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000));
    lastT = t;

    if (!paused) {
      acc += dt;
      while (acc >= SUB_DT) {
        stepPhysics(SUB_DT);
        acc -= SUB_DT;
      }
      trailTick++;
      if (trailTick % 2 === 0) {
        for (const b of balls) {
          b.trail.push([b.x, b.y]);
          if (b.trail.length > 14) b.trail.shift();
        }
      }
    }

    const st = computeStats();
    if (!paused && chartAccum >= 0.045) {
      chartAccum = 0;
      sampleHistory(st);
    }

    updateTelemetry(st);
    renderMain(st);
    graphTick++;
    if (graphTick % 2 === 0 || paused) renderCharts();

    requestAnimationFrame(frame);
  }

  updateReadouts();
  loadPreset("bounce");
  requestAnimationFrame(frame);
})();
