# Awesome-list PR kit — N-Body Studio v4.1.0

> Anchors below were checked against each repository's README on the default branch. Re-check them immediately before submitting: awesome lists change often.

---

## PR 1 — sjfricke/awesome-webgl

- **Target repo:** https://github.com/sjfricke/awesome-webgl (about 1,548 stars)
- **File to change after forking:** `README.md` (repository root)
- **Exact insertion anchor:** `## WebGL 2` → `### Tutorials`. Insert this line **after**:

  ```
  * [WebGL 2 Examples](https://github.com/tsherif/webgl2examples) - Rendering algorithms implemented in raw WebGL 2.
  ```

  and **before** the `### Videos` heading.

  Why this subsection: within `## WebGL 2` the existing subsections are `### WebGL 2 sub-categories` (a table of contents), `### Articles`, `### References`, `### Tutorials` and `### Videos`. `### Tutorials` is the only one that already collects runnable WebGL 2 sample projects with source code (`WebGL 2 Samples`, `WebGL 2 Examples`), so a working WebGL 2 application belongs there without inventing a new heading. Note the list style here is `*` with a single hyphen `-` separator and a trailing period.

- **Markdown line to add:**

  ```
  * [N-Body Studio](https://github.com/Zhuangzhouu/nbody-studio) - Browser-based 2D/3D N-body gravity simulator built with TypeScript, WebGL2 and Web Workers, with four switchable gravity engines and zero runtime dependencies.
  ```

- **PR title:** `Add N-Body Studio to WebGL 2 Tutorials/Examples`

- **PR body:**

  ```
  This adds N-Body Studio, an open-source browser-based 2D/3D N-body gravity simulator, to the WebGL 2 section. It is a real WebGL 2 application (TypeScript + Vite + WebGL2 + Web Workers, zero runtime dependencies, MIT licensed) that demonstrates point-sprite rendering and large-scale simulation in the browser, so it sits naturally alongside the existing WebGL 2 Samples and WebGL 2 Examples entries. I placed it under Tutorials because that subsection already collects runnable WebGL 2 projects with source code, while Articles, References and Videos are documentation-only. No new heading or table-of-contents change is needed.
  ```

---

## PR 2 — Housz/awesome-simulation

- **Target repo:** https://github.com/Housz/awesome-simulation (about 398 stars)
- **File to change after forking:** `README.md` (repository root)
- **Exact insertion anchor:** `## 6 代码与工具`, inside the `**开源引擎/代码库：**` block. Insert **after**:

  ```
  IPC：https://github.com/ipc-sim/IPC  Incremental Potential Contact
  ```

  and **before** the numerical-library entries that follow (`Intel MKL：Intel® oneAPI Math Kernel Library ...`). This keeps the entry inside the open-source engine/code block rather than in the solver list below it. The section uses plain Chinese text with a full-width colon `：`, not Markdown link syntax.

- **Markdown line to add:**

  ```
  N-Body Studio：https://github.com/Zhuangzhouu/nbody-studio 浏览器内运行的 2D/3D 引力模拟器，TypeScript + WebGL2 + Web Worker，零运行时依赖；提供直接求和、Barnes-Hut、Particle-Mesh、TreePM 四种引擎与 Yoshida4 辛积分，MIT 开源。
  ```

- **PR title:** `添加 N-Body Studio 到「代码与工具」`

- **PR body:**

  ```
  This adds N-Body Studio to section 6 (代码与工具) under the open-source engines/code block. It is an MIT-licensed, browser-based 2D/3D N-body gravity simulator written in TypeScript with WebGL2 and Web Workers, with zero runtime dependencies and four selectable force solvers (direct summation, Barnes-Hut, Particle-Mesh and TreePM). It fits next to the other simulation engines and codebases already listed there, and I followed the existing Chinese plain-text entry style of this section.
  ```

---

## PR 3 — pmocz/awesome-astrophysical-simulation-codes

- **Target repo:** https://github.com/pmocz/awesome-astrophysical-simulation-codes (about 127 stars)
- **File to change after forking:** `README.md` (repository root)
- **Exact insertion anchor:** the `## Code List` table, whose header is:

  ```
  | Code      | Description | Lang. | Repo | Paper |
  | --------- | ----------- | ----- |----- | ----- |
  ```

  Insert between these two existing rows (alphabetical order: `MAESTROeX` → `N-Body Studio` → `Nyx`):

  ```
  | MAESTROeX | Massively parallel low Mach number stellar hydrodynamics code. |  | ![](https://github.com/AMReX-Astro/MAESTROeX) | <img src="https://ui.adsabs.harvard.edu/styles/img/transparent_logo.svg" width="45" height="40"> |
  | Nyx |  Adaptive mesh, cosmological hydrodynamics simulation code. |  | ![](https://github.com/AMReX-Astro/Nyx) | <img src="https://ui.adsabs.harvard.edu/styles/img/transparent_logo.svg" width="45" height="40"> |
  ```

  Match the repository's convention of wrapping the repo URL as `![](url)` in the Repo column. There is no publication for this project, so leave the Paper cell empty.

- **Markdown line to add:**

  ```
  | N-Body Studio | Browser-based 2D/3D N-body gravity simulator with direct, Barnes-Hut, Particle-Mesh and TreePM solvers and a Yoshida4 symplectic integrator. | TypeScript | ![](https://github.com/Zhuangzhouu/nbody-studio) |  |
  ```

- **PR title:** `Add N-Body Studio to Code List`

- **PR body:**

  ```
  This adds N-Body Studio to the Code List table. It is an MIT-licensed, browser-based N-body gravity code written in TypeScript with WebGL2 and Web Workers, offering direct summation, Barnes-Hut, Particle-Mesh and TreePM solvers plus a Yoshida4 symplectic integrator. It belongs beside REBOUND and the other N-body entries and serves the same educational and small-scale simulation audience. There is no associated paper, so the Paper column is left empty, matching the rows for other entries without publications.
  ```

  Maintainer note (not part of the PR body): this README also contains `Numerical Method`, `Physics` and `High-Performance Features` matrices keyed by the same Code names. This PR only touches `Code List`; if the maintainer asks for consistency, offer to add matching rows to those tables as a follow-up.

---

## PR 4 — awelist/awesome-game-physics

- **Target repo:** https://github.com/awelist/awesome-game-physics (about 4 stars)
- **File to change after forking:** `README.md` (repository root)
- **Exact insertion anchor:** `## Fluid & Particle Simulation`. Insert **after** the section's last entry:

  ```
  - [OpenFOAM](https://www.openfoam.com/) — Computational fluid dynamics platform.
  ```

  and **before** the `## Game Engine Physics Systems` heading. The section format is `- [Name](url) — description.` using an em dash `—`, not a hyphen.

- **Markdown line to add:**

  ```
  - [N-Body Studio](https://github.com/Zhuangzhouu/nbody-studio) — Browser-based 2D/3D N-body gravity simulator with direct, Barnes-Hut, Particle-Mesh and TreePM particle solvers, written in TypeScript with WebGL2 and Web Workers.
  ```

- **PR title:** `Add N-Body Studio to Fluid & Particle Simulation`

- **PR body:**

  ```
  I'd like to add N-Body Studio, an MIT-licensed browser-based 2D/3D N-body gravity simulator. It is a particle simulation at heart: bodies are advanced with direct summation, Barnes-Hut, Particle-Mesh or TreePM solvers, all running in the browser with TypeScript, WebGL2 and Web Workers. That makes it a fit for the Fluid & Particle Simulation section alongside the other particle-based tools. I appended it at the end of the section to avoid disturbing the existing ordering.
  ```

---

## 提交前检查清单

- [ ] 列表仍在维护：查看目标仓库最近一次 commit 时间、未关闭 issue/PR，并阅读 `CONTRIBUTING.md`（若有），确认允许自荐条目以及对 PR 格式、署名、分类的要求。
- [ ] 无重复条目：在四个仓库内搜索 `nbody-studio`、`N-Body Studio`、`Zhuangzhouu`，确认尚未被收录；若已存在，改为补充信息或直接放弃。
- [ ] 链接可访问：确认 https://github.com/Zhuangzhouu/nbody-studio 为公开仓库且可正常打开；按需确认 demo（`/nbody-studio/`）与 promo（`/showcase/canvas.html`）链接可用。
- [ ] 锚点仍有效：重新打开各仓库默认分支的 README，逐字核对上文引用的相邻条目与章节标题；若条目已被移动或改名，按当前内容调整插入位置。
- [ ] 描述与事实一致：条目只写 v4.1.0、MIT、TypeScript + WebGL2 + Web Worker、零运行时依赖、四种引擎；**不要**写成"精确计算 21 亿体"，该规模是采样近似渲染，且受 512MB 内存硬闸约束。
- [ ] awesome-webgl：确认 `### Tutorials` 仍存在；若维护者认为应放到新增的 Demos/Applications 子章节，需同步更新 `### WebGL 2 sub-categories` 目录，并严格沿用 `* [Name](url) - description.` 格式。
- [ ] Housz/awesome-simulation：确认中文条目沿用纯文本 + 全角冒号风格，且插入位置在 `**开源引擎/代码库：**` 块内。
- [ ] pmocz/awesome-astrophysical-simulation-codes：确认表格列数（5 列）与 `![](url)` 写法一致；准备好维护者要求补齐 `Numerical Method` / `Physics` / `High-Performance Features` 矩阵行时的答复。
- [ ] awelist/awesome-game-physics：确认使用 em dash `—`，并确认该仓库的范围规则允许 N-body 这类粒子模拟工具。
- [ ] 提交流程：fork → 新建主题分支 → 仅修改 `README.md` → 提交 → 按上文 PR 正文发起 PR → 及时回复维护者反馈。
