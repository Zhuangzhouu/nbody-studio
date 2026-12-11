# N-Body Studio v4.1.0 — English Outreach Kit

> Every claim below is taken from the project's documented feature set. The one line that must never be dropped: the **2,147,483,647-body figure is a sampled/approximate rendering input, not full per-body exact computation**.

---

## 1. Show HN

### 1.1 Title options

1. Show HN: N-Body Studio — a zero-dependency browser N-body simulator with four gravity solvers
2. Show HN: Watch a star go from main sequence to black hole in your browser (N-Body Studio v4)
3. Show HN: TypeScript + WebGL2 gravity sandbox with Barnes-Hut, Particle-Mesh and TreePM

### 1.2 Submission body (180 words)

```
Hi HN,

I built N-Body Studio, a browser-based 2D/3D N-body gravity simulator (TypeScript + Vite + WebGL2 + Web Worker, zero runtime dependencies). MIT licensed: https://github.com/Zhuangzhouu/nbody-studio

Live demo: https://zhuangzhouu.github.io/nbody-studio/
77s promo (usage + audio): https://zhuangzhouu.github.io/nbody-studio/showcase/canvas.html

Core idea: one UI, four switchable engines — direct O(N²), Barnes-Hut quad/octree, Particle-Mesh, and TreePM — plus a Yoshida4 symplectic integrator with adaptive timestepping. There are 18 presets (figure-8, Lagrange, Pythagorean, Butterfly I, Euler collinear, binary circular/elliptic/collision, 3D pyramid), plus stellar evolution: OBAFGKM spectral bands, HR diagram, blue loop, an 8-phase low-mass sequence, six hypothetical stars, and a metallicity Z slider. Procedural Web Audio effects, a 7-step tutorial, JSON import/export, URL sharing, and native MP4 recording (no transcode) round it out. 620 unit tests.

Important limitation: the maximum input of 2,147,483,647 bodies is sampled/approximate rendering behind a 512 MB memory gate with weighted representative particles — NOT full per-body exact computation. Exact results mean small N with direct summation. Developer login and local WebSocket multiplayer are disabled on GitHub Pages because of Mixed Content.

Happy to answer questions about the integrator or the engine tradeoffs.
```

### 1.3 Common comment replies

**Q: Why not WebGPU?**

> WebGL2 was the pragmatic target: it is broadly supported and more than enough for point-sprite rendering. The expensive part is force evaluation, which runs in plain TypeScript on Web Workers, so the graphics API choice mostly affects drawing rather than physics throughput. There is no WebGPU backend today; I did not want to ship a WebGPU-only experience. If someone wants to prototype one, the rendering layer is isolated under `src/render/`.

**Q: How accurate is it at 2 billion bodies?**

> It is not a 2-billion-body exact integration. `resolveStrategy` enforces a 512 MB budget (roughly 4.16 million bodies' worth of array space), and even `sampling: 'never'` refuses to allocate past that. Above the threshold, `auto` generates about two million representative particles and weights each by N/N_sim to approximate the density field and the rendering in a statistical sense. If you need actual per-body accuracy, use direct summation with a small N — that mode is deliberately kept as a one-click switch.

**Q: What about browsers without MP4 MediaRecorder?**

> Recording uses the browser's native H.264 MP4 support and does not transcode, so on a browser that cannot produce MP4 the record button simply is not available. The simulation, JSON config import/export, URL sharing and everything else still work. I would rather be honest about that than quietly produce a file with the wrong extension.

**Q: Is Yoshida4 symplectic when the timestep is adaptive?**

> Yoshida4 is the fourth-order symplectic integrator in the project. Adaptive stepping is offered separately for cases where accelerations spike (close encounters, collisions). I would not claim strict symplecticity for the adaptive path — the fixed-step Yoshida4 mode is the one where that property is meaningful.

**Q: You say zero runtime dependencies — what about the desktop and mobile builds?**

> The core application has zero runtime npm dependencies: it is TypeScript + Vite + WebGL2 and Web Workers. The Windows/Linux installers and the Android/iOS/HarmonyOS projects are packaging wrappers around that same core, not additional simulation libraries.

---

## 2. Reddit

### 2.1 r/webdev — engineering/production angle

**Title:** I put a four-engine N-body gravity simulator in the browser (TypeScript + Vite + WebGL2 + Web Workers, zero runtime deps, 620 tests)

**Body:**

```
I've been building N-Body Studio as a pure front-end project and just shipped v4.1.0. No runtime npm dependencies: TypeScript + Vite, WebGL2 for rendering, and Web Workers for the force evaluation so the UI stays responsive.

The interesting engineering bit is engine selection. `auto` picks direct summation up to 2048 bodies, Barnes-Hut (quadtree in 2D, octree in 3D) up to 20000, Particle-Mesh below 20000, and TreePM at 20000 and above; there is also a Yoshida4 symplectic integrator with adaptive timestep. The hard part was memory: `resolveStrategy` enforces a 512 MB budget, and `sampling: 'never'` is still not allowed to allocate past it. Large inputs are handled as weighted representative particles, i.e. a statistical approximation for display, never as an exact per-body solve.

Also in there: native MP4 recording via MediaRecorder with no transcode, JSON config import/export, URL sharing, procedural Web Audio cues, and a 7-step tutorial. 620 unit tests. Local dev login and local WebSocket multiplayer exist but are disabled on GitHub Pages because Mixed Content blocks them.

Demo: https://zhuangzhouu.github.io/nbody-studio/
Repo: https://github.com/Zhuangzhouu/nbody-studio
Happy to go into details on the worker/render split or the memory gate.
```

**Comment replies:**

1. **"Why a Web Worker instead of a compute shader?"** — Force evaluation is written in portable TypeScript and runs on workers; WebGL2 handles drawing. That keeps the physics testable in Node (620 unit tests) and avoids making the whole simulator depend on GPU compute support. It is a deliberate tradeoff, not a claim that GPU compute would not be faster.

2. **"What actually happens at the 2,147,483,647-body setting?"** — It is a sampled rendering input. A 512 MB hard gate caps real allocations at roughly 4.16 million bodies' worth of arrays; `auto` then uses about two million representative particles scaled by N/N_sim. It gives you a statistical picture and a smooth demo, not a 2-billion-body integration.

3. **"Is there a backend for the multiplayer?"** — No backend ships with the app. Each browser runs its own worker; collaboration uses a local WebSocket server you start yourself. On the GitHub Pages build both the dev login and the multiplayer entry are disabled because an HTTPS page cannot open a local HTTP socket (Mixed Content).

### 2.2 r/Physics — correctness/numerical-methods angle

**Title:** Browser-based N-body gravity lab with Yoshida4 symplectic integration, Barnes-Hut/TreePM and spectral-track stellar evolution — looking for numerical feedback

**Body:**

```
I'm the author of N-Body Studio, a browser-based 2D/3D N-body simulator (MIT, v4.1.0), and I'd value a physics-minded critique of the numerical choices.

Integrators: Verlet, RK4 and a fourth-order Yoshida symplectic integrator, with adaptive timestep available. Forces can be evaluated by direct O(N²) summation, Barnes-Hut with a quadtree/octree, Particle-Mesh, or TreePM, which splits near and far fields at a configurable grid distance and applies a Plummer short-range correction. Plummer softening is used consistently across engines. The Barnes-Hut path uses a monopole (centre of mass plus total mass), so I treat it as the fast/approximate option rather than a high-accuracy one.

Classic configurations are included as presets: figure-8, Lagrange equilateral, Pythagorean 3:4:5, Butterfly I (Moore numerical solution), Euler collinear, circular/elliptic/colliding binaries, and a 3D pyramid. The stellar-evolution side maps phases onto OBAFGKM spectral colours and plots HR tracks with the red-supergiant → blue-loop turnaround, plus an 8-phase low-mass sequence, six explicitly hypothetical stars and a metallicity Z slider.

Scope caveat: the 2,147,483,647-body figure is statistical sampling under a 512 MB memory gate, not an exact integration.

Repo: https://github.com/Zhuangzhouu/nbody-studio
Demo: https://zhuangzhouu.github.io/nbody-studio/
```

**Comment replies:**

1. **"Is the adaptive-timestep mode still symplectic?"** — Strictly, no. The Yoshida4 path is symplectic at fixed step; adaptive stepping breaks that property, so I treat it as a separate accuracy/stability tradeoff rather than claiming both at once. For close encounters the adaptive mode is usually more useful in practice.

2. **"How do you handle close encounters and singularities?"** — Plummer softening is applied uniformly, and for small N you can use direct summation with Verlet to get a clean, well-understood reference result. The tree and mesh solvers are the approximate, large-N end of the spectrum.

3. **"Are the HR tracks real stellar-structure calculations?"** — No. They are phase-based evolutionary sequences with spectral colours taken from a spectral table, and the HR diagram is a plotted track rather than a stellar-structure solve. The six hypothetical stars are labelled as hypothetical. This is a teaching/visualisation tool, not a quantitative stellar evolution code.

---

## 3. One-line elevator pitches

- **30 words:** N-Body Studio is browser-based 2D/3D gravity lab: four N-body engines, Yoshida4 symplectic integration, 18 presets, and stellar evolution from main sequence to black holes — MIT licensed, zero runtime dependencies.

- **15 words:** MIT-licensed 2D/3D browser gravity lab with four engines, symplectic integration, 18 presets and stellar evolution.

- **8 words:** Browser gravity: four engines, symplectic orbits, evolving stars.
