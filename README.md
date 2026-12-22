# Interactive Science Lab — Computational Mechanics Portfolio

A collection of three browser-based scientific simulations built with **vanilla HTML, CSS, and JavaScript** — zero external libraries, zero build step, and ready for instant **GitHub Pages** deployment.

Designed as a technical portfolio project for mechanical engineering, emphasizing physical unit calibration, numerical stability, real-time diagnostics, and clean engineering UI/UX.

---

## Live Modules

| Module | File | Physical Model | Key Numerical Features |
| :--- | :--- | :--- | :--- |
| **Landing Page** | `index.html` | Portfolio overview | Live animated mini-canvas previews, module specifications table, responsive navigation |
| **01 · Rigid-Body Dynamics** | `physics.html` | 2D circular rigid bodies (`m = ρπr²`, `I = ½mr²`) | SI units (`9.0 × 4.8 m`), fixed `240 Hz` Velocity Verlet, 6-iteration sequential impulse solver, Coulomb friction & spin, exact elastic wall compensation, real-time `E(t)` & speed histogram |
| **02 · 2D Scalar Wave PDE** | `waves.html` | Damped wave equation `u_tt + 2γu_t = c²∇²u` | Centered damping `(1+γΔt)⁻¹`, 5-pt (`C ≤ 0.707`) & isotropic 9-pt (`C ≤ 0.866`) stencils, Mur 1st-order ABC, Dirichlet/Neumann BCs, auto-substepping CFL monitor, double-slit obstacles, live 1D slice & `E(t)` |
| **03 · Alpha-Helix Geometry** | `protein.html` | Idealized Pauling–Corey helix kinematics | `α (3.6₁₃)`, `3₁₀`, and `π (4.4₁₆)` conformations, perspective 3D orbit camera (`R_x·R_y`), Catmull-Rom ribbon, `i → i+k` H-bonds, `R_ee(f)` & `R_g(f)` curves, helical wheel & `Cα` contact map |

---

## Key Improvements Over Original Prototypes

1. **Physical Units & Accuracy**
   - Replaced arbitrary pixel speeds in `physics.html` with calibrated SI units (`m`, `m/s`, `kg`, `J`, `N·s`), rotational inertia, and Coulomb friction.
   - Replaced uncentered damping in `waves.html` with unconditionally dissipative centered damping, calibrated grid spacing (`h = 0.01 m`), and real-time wavelength / grid-resolution checks.
   - Upgraded `protein.html` from a single-axis shear projection to a true perspective dual-axis 3D orbit camera with canonical helix geometry (`α`, `3₁₀`, `π`), extended trans-peptide `Cα` spacing, and outward `Cβ` side-chain vectors.

2. **Numerical Stability & Verification**
   - `physics.html`: Positional slop (`2 mm`) + multi-iteration solver eliminate jitter; *Elastic Gas* preset verifies mechanical energy drift stays near `0.00%`.
   - `waves.html`: Live Courant number `C = c·Δt/h` badge with stability warning and optional automatic substepping; *Mode (3,2)* preset verifies exact eigenmode oscillation.
   - `protein.html`: Analytical compaction curves `R_ee(f)` and `R_g(f)` and off-diagonal `|i − j| = k` contact bands.

3. **Real-Time Graphs, Equations & Tooltips**
   - Custom HiDPI Canvas charting engine (`js/ui.js`) rendering multi-series energy traces, histograms, 1D PDE slices, helical wheel projections, and contact maps.
   - Accessible `?` tooltips for every parameter (desktop hover, keyboard focus, and mobile tap).
   - Keyboard shortcuts: `Space` (Pause/Resume), `R` (Reset), plus module-specific quick actions (`N` spawn, `P` pulse, `F` fold).

---

## Project Structure

```text
science-simulations/
├── index.html          # Portfolio landing page with live canvas previews
├── physics.html        # Module 01: Rigid-Body Dynamics & Collision Lab
├── waves.html          # Module 02: 2D Scalar Wave Equation Lab (FDM)
├── protein.html        # Module 03: Alpha-Helix Geometry & Folding Lab
├── css/
│   └── styles.css      # Shared dark precision design system & responsive layout
├── js/
│   ├── ui.js           # Shared HiDPI canvas, tooltips, strip charts & shortcuts
│   ├── landing.js      # Lightweight live previews for index.html
│   ├── physics.js      # Rigid-body physics solver & charts
│   ├── waves.js        # 2D finite-difference wave PDE solver & charts
│   └── protein.js      # 3D helix geometry, perspective projection & plots
├── .nojekyll           # Disable Jekyll on GitHub Pages
├── .gitignore
└── README.md
```

---

## Running Locally

No server or build tool is required — open `index.html` directly in any modern browser.  
Optionally, serve locally via Python:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

---

## Deploying to GitHub Pages

1. Create a new public GitHub repository (e.g., `science-simulations`).
2. Push this entire folder to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial portfolio release: Interactive Science Lab"
   git branch -M main
   git remote add origin https://github.com/<your-username>/science-simulations.git
   git push -u origin main
   ```
3. In GitHub, open **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, choose **`main`** and **`/ (root)`**, then click **Save**.
5. Your portfolio will be live at:
   `https://<your-username>.github.io/science-simulations/`

All links and asset paths are relative, so the site works cleanly under both custom domains and GitHub Pages project subpaths. The included `.nojekyll` file ensures static assets serve directly.

---

## Educational Scope Disclaimer

These simulations are educational approximations written from first principles to demonstrate computational modeling, stability monitoring, conservation diagnostics, and scientific UI design. They are **not** certified FEA, CFD, Navier–Stokes, or molecular dynamics solvers.
