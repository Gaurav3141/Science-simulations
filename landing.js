/* ==========================================================================
   Landing Page — Lightweight Live Canvas Previews for All Three Modules
   Zero dependencies | Respects prefers-reduced-motion
   ========================================================================== */
(function () {
  "use strict";

  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- Preview 01: Elastic Rigid-Body Collisions ---- */
  function initPhysicsPreview() {
    const c = document.getElementById("prev-physics");
    if (!c) return;
    const ctx = c.getContext("2d");
    const W = c.width, H = c.height;
    const colors = ["#38d9e8", "#5eead4", "#a78bfa", "#f59e0b", "#60a5fa", "#34d399"];
    const balls = Array.from({ length: 10 }, (_, i) => {
      const r = 13 + (i % 3) * 6;
      return {
        x: 50 + (i % 5) * 90 + Math.random() * 20,
        y: 70 + Math.floor(i / 5) * 140 + Math.random() * 20,
        r,
        m: r * r,
        vx: (Math.random() - 0.5) * 140,
        vy: (Math.random() - 0.5) * 110,
        ang: Math.random() * 6.28,
        w: (Math.random() - 0.5) * 3,
        col: colors[i % colors.length],
      };
    });

    return function tick(dt) {
      for (const b of balls) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.ang += b.w * dt;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
        if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy); }
      }
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          const a = balls[i], b = balls[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy), ov = a.r + b.r - d;
          if (ov <= 0 || d === 0) continue;
          const nx = dx / d, ny = dy / d;
          const ia = 1 / a.m, ib = 1 / b.m, s = ia + ib;
          a.x -= nx * ov * ia / s; a.y -= ny * ov * ia / s;
          b.x += nx * ov * ib / s; b.y += ny * ov * ib / s;
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vn < 0) {
            const J = -2 * vn / s;
            a.vx -= J * nx * ia; a.vy -= J * ny * ia;
            b.vx += J * nx * ib; b.vy += J * ny * ib;
            a.w += (Math.random() - 0.5) * 1.2;
            b.w += (Math.random() - 0.5) * 1.2;
          }
        }
      }

      ctx.fillStyle = "#081220";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(56, 98, 140, 0.16)";
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

      for (const b of balls) {
        const g = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.3, b.col);
        g.addColorStop(1, "#0a192c");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(6,16,28,0.65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x + Math.cos(b.ang) * b.r * 0.72, b.y + Math.sin(b.ang) * b.r * 0.72);
        ctx.stroke();
      }
    };
  }

  /* ---- Preview 02: Two-Source Wave Interference ---- */
  function initWavesPreview() {
    const c = document.getElementById("prev-waves");
    if (!c) return;
    const ctx = c.getContext("2d");
    const W = c.width, H = c.height;
    const nx = 96, ny = 60;
    const off = document.createElement("canvas");
    off.width = nx; off.height = ny;
    const oc = off.getContext("2d");
    const img = oc.createImageData(nx, ny);
    let t = 0;

    return function tick(dt) {
      t += dt * 3.8;
      const d = img.data;
      const s1x = nx * 0.34, s1y = ny * 0.33;
      const s2x = nx * 0.34, s2y = ny * 0.67;

      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const r1 = Math.hypot(x - s1x, y - s1y);
          const r2 = Math.hypot(x - s2x, y - s2y);
          const w1 = Math.sin(r1 * 0.58 - t) / Math.sqrt(1 + r1 * 0.08);
          const w2 = Math.sin(r2 * 0.58 - t) / Math.sqrt(1 + r2 * 0.08);
          const a = Math.tanh((w1 + w2) * 0.9);
          const p = (y * nx + x) * 4;
          if (a >= 0) {
            d[p] = Math.round(10 + a * a * 230);
            d[p + 1] = Math.round(22 + a * 188);
            d[p + 2] = Math.round(44 + Math.sin(a * Math.PI * 0.85) * 188);
          } else {
            const k = -a;
            d[p] = Math.round(10 + k * 62);
            d[p + 1] = Math.round(22 + k * 72);
            d[p + 2] = Math.round(44 + k * 190);
          }
          d[p + 3] = 255;
        }
      }
      oc.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0, W, H);
    };
  }

  /* ---- Preview 03: Rotating 3D Alpha-Helix ---- */
  function initProteinPreview() {
    const c = document.getElementById("prev-protein");
    if (!c) return;
    const ctx = c.getContext("2d");
    const W = c.width, H = c.height;
    let yaw = 0.4;
    const N = 22;

    return function tick(dt) {
      yaw += dt * 0.55;
      ctx.fillStyle = "#081220";
      ctx.fillRect(0, 0, W, H);

      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const cp = Math.cos(0.28), sp = Math.sin(0.28);
      const pts = [];
      for (let i = 0; i < N; i++) {
        const th = (i * 2 * Math.PI) / 3.6;
        const x = (i - (N - 1) * 0.5) * 1.5;
        const y = 2.6 * Math.cos(th);
        const z = 2.6 * Math.sin(th);
        const x1 = x * cy + z * sy;
        const z1 = -x * sy + z * cy;
        const y2 = y * cp - z1 * sp;
        const z2 = y * sp + z1 * cp;
        const persp = 65 / (65 + z2);
        pts.push({
          i,
          sx: W * 0.5 + x1 * 14.5 * persp,
          sy: H * 0.5 - y2 * 14.5 * persp,
          z: z2,
          persp,
          col: `hsl(${(188 + (i / (N - 1)) * 135).toFixed(0)}, 82%, 62%)`,
        });
      }

      // H-bonds
      ctx.save();
      ctx.strokeStyle = "rgba(196, 165, 255, 0.52)";
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      for (let i = 0; i < N - 4; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i].sx, pts[i].sy);
        ctx.lineTo(pts[i + 4].sx, pts[i + 4].sy);
        ctx.stroke();
      }
      ctx.restore();

      // Backbone
      for (let i = 0; i < N - 1; i++) {
        ctx.strokeStyle = pts[i].col;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 6 * pts[i].persp;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pts[i].sx, pts[i].sy);
        ctx.lineTo(pts[i + 1].sx, pts[i + 1].sy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Atoms sorted back-to-front
      for (const p of [...pts].sort((a, b) => b.z - a.z)) {
        const r = 7.5 * p.persp;
        const g = ctx.createRadialGradient(p.sx - r * 0.3, p.sy - r * 0.3, r * 0.1, p.sx, p.sy, r);
        g.addColorStop(0, "#fff");
        g.addColorStop(0.32, p.col);
        g.addColorStop(1, "#081424");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
  }

  const ticks = [initPhysicsPreview(), initWavesPreview(), initProteinPreview()].filter(Boolean);
  // Render first static frame immediately
  ticks.forEach((fn) => fn(0.016));
  if (!reduced) {
    let last = performance.now();
    function loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      for (const fn of ticks) fn(dt);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }
})();
