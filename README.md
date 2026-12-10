# N-Body Studio v4 · 2D/3D 多星引力模拟 + 恒星演化 + 开发者模式

[![Pages](https://github.com/Zhuangzhouu/nbody-studio/actions/workflows/pages.yml/badge.svg)](https://github.com/Zhuangzhouu/nbody-studio/actions/workflows/pages.yml)
[![Release](https://img.shields.io/badge/release-v4.1.0-brightgreen.svg)](https://github.com/Zhuangzhouu/nbody-studio/releases/tag/v4.1.0)
[![Tests](https://img.shields.io/badge/tests-531%20passed-brightgreen.svg)](tests/)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**在线演示**：https://zhuangzhouu.github.io/nbody-studio/ · **宣传片**：https://zhuangzhouu.github.io/nbody-studio/showcase/canvas.html

浏览器内运行的 N 体引力模拟器。**TypeScript + Vite + WebGL2 + Web Worker**，零运行时依赖。
物理计算在 Worker 中完成，主线程只负责渲染与交互。
一个数百万天体的重力沙盒：直接在浏览器里跑 2D/3D 引力模拟、看恒星从主序走到黑洞，零安装、零依赖。

**v4.1.0 新增**：第五期三定律深空实验室（开普勒实验室、拉格朗日点探索、引力透镜）
与第六期体验增强（按钮波纹、HUD 变化箭头、暂停呼吸灯、动效速度/减少动效开关），模块页 23 张卡。

**v4.0.0 新增**：程序化音效、7 步新手教程、含使用方法和音效的宣传片、开发者登录与更多控制权、
恒星完整阶段谱系（含蓝回圈）与假想星演化、OBAFGKM 光谱色带与 HR 轨迹、18 个二三体预设。

v2 新增：**2D/3D 切换**、**每个天体的 x/y/z、vx/vy/vz、质量、引力参数（μ/G）、碰撞半径完整可配**、
**完整模拟设置的 JSON 导入导出（含 gzip 与流式解析）**。

![N-Body Studio 功能演示](shots2/nbody-demo.gif)

<details>
<summary>更多截图（3D 场景 / 二体轨道 / 自定义三体 / 2D 模式）</summary>

| 3D 默认 | 二体轨道 | 自定义三体 | 2D 模式 |
|---|---|---|---|
| ![3D](shots2/01-3d-default.png) | ![二体](shots2/03-two-body.png) | ![三体](shots2/04-custom-3body.png) | ![2D](shots2/05-2d.png) |

</details>

---

## 在线体验（GitHub Pages）

**https://zhuangzhouu.github.io/nbody-studio/** —— 打开浏览器即可用，无需安装。

- 宣传片（含使用方法与音效）：`https://zhuangzhouu.github.io/nbody-studio/showcase/canvas.html`
- 移动端：窄屏参数面板变底部抽屉、顶栏自动换行、在线提示条避让抽屉，触屏长按可创建天体
- 自动部署：推送到 `main` 后由 `.github/workflows/pages.yml` 构建并发布；也可在 Actions 手动触发
- **在线版限制**：开发者登录与多人协作依赖本机服务（`127.0.0.1:3101` / `:3001`）。
  HTTPS 页面无法访问本地 HTTP（Mixed Content），因此这两个入口在线上被禁用并给出提示；
  模拟、演化、预设、教程、音效、宣传片全部可用。需要完整功能请下载桌面版或本地运行
  `npm run dev` + `npm run auth` + `npm run collab`。

---

## 新增功能（v3.3 · 可见改动）

![恒星演化时间轴](shots4/06-full-with-timeline.png)

- **恒星演化时间轴**（面板顶部，默认展开）：完整阶段谱系，按质量分岔——
  - <0.8 M☉：永驻主序
  - 0.8–8 M☉：**原恒星 → 主序 → 次巨星 → 红巨星 RGB → 水平分支 HB → 渐近巨星 AGB → 行星状星云 PNe → 白矮星**（8 段）
  - 8–20 M☉：原恒星 → 主序 → 红超巨星 RSG → **蓝回圈 Blue Loop** → II 型超新星 → 中子星
  - ≥20 M☉：… → 蓝回圈 → 沃尔夫-拉叶 WR → 超新星 → 黑洞
- **OBAFGKM 光谱色带**：七格按 `SPECTRAL_TABLE` 真源着色，当前相位光谱型高亮，附表面温度（K）。
- **赫罗图（HR）轨迹**：横轴温度（热蓝←→红冷）、纵轴光度，折线画出真实演化轨迹；
  红超巨星 → 蓝回圈是明显的**折返段**（蓝色虚线加粗），这就是造父变星所在的阶段。
- **光谱型一键选择**：色带 **O/B/A/F/G/K/M 七个格子全部可点击**，跳到该型代表质量
  （O=20、B=6、A=1.75、**F=1.2**、G=0.9、K=0.6、**M=0.3** M☉）；质量滑块范围 0.1–60、步长 0.01。
  修复了旧版步长 0.5 跳过 F 型整个区间（1.04–1.4 M☉）、且 M 型无法选中的 bug。
  **M 型红矮星走显式指定通道**（`star.type='M'`），因为 auto 规则把 0.013–0.45 M☉ 归为褐矮星；
  M 型寿命远超宇宙年龄，标记为永驻主序。
- **金属丰度 Z（元素比例）滑块**：0.0001–0.05，默认太阳 Z☉=0.014。
  Z 越高 → 不透明度增大使寿命略短、金属线冷却使表面更冷、金属线驱动星风更强（已接入物理层 `world.ts`）。
  低 Z 恒星更蓝更亮、寿命更长。
- **开发者登录与更多控制权**：顶栏「开发者登录」→ 初始账户 `admin` / `adminpassword`。
  需先启动 `npm run auth`（本地服务 `127.0.0.1:3101`，scrypt 哈希 + HMAC token，只绑本机）。
  登录后解锁「开发者控制台」，可解除采样上限（`sampling=never`，内存风险自负）。
  密码可用 `ADMIN_PASSWORD_HASH` / `AUTH_SECRET` 环境变量覆盖；服务仅用于本地开发，不是公网认证。
- **假想星按自身相位着色**：紫矮星在画布上显示紫色（#c084fc），随相位切到紫巨星/白矮星色；
  通过渲染 LUT 颜色覆盖实现，不改 STAR_TYPE_CODES 与物理状态机。
- **特殊 / 假想天体（也会演化）**：紫矮星、蓝矮星、黑矮星、磁星、夸克星、镜物质星共 6 颗，
  按**矮星 / 简并星 / 致密星 / 奇异星**四类筛选。每颗有独立的多相位生命线（如紫矮星：紫色主序→紫巨星→白矮星→冷矮星），
  点击即以**代理质量**（如紫矮星 0.9 M☉、磁星 18 M☉）载入模拟真正演化，并产生事件打点。
  通过代理质量进入 auto 状态机，不污染 STAR_TYPE_CODES 与 G/H/J 口径。
- **新增 6 个二体/三体预设**：双星圆轨道、双星椭圆(e=0.7)、双星正碰并合、欧拉共线三体、
  Butterfly I 周期三体（Moore 数值解）、3D 倾斜拉格朗日三体；预设总数 18 个。
- **光谱型显示修正**：色带高亮的是**出生光谱**（由质量唯一决定，不随相位跳变）；当前相位的临时光谱在徽标里标注「相位」，
  遗骸用 WD/NS/BH 标签（不再错误标成 M 型）。60 M☉ 正确显示为 O 型 30000 K。
- 白色指针随物理时间推进，演化事件在生命线上打点；滑质量滑块即时预览不同恒星的一生。
- **单体演化模式**：选质量（0.5–60 M☉）→ 点「▶ 开始单体演化」，载入一颗恒星并用
  `dt ≈ t_MS/400` 让整条生命线约 400 步走完，肉眼可见超新星与遗骸。
- **两个新三体预设**：毕达哥拉斯三体（3:4:5 静止释放的经典混沌解，质心已归零）、层级三体（内双星 + 远处第三星，长期稳定）。
- 浏览器验收：`verify-evolution-ui.mjs`（40/40）、`verify-onboarding.mjs`（12/12）、
  `verify-auth.mjs`（9/9），均控制台零报错。

---

## 多平台适配

| 平台 | 工程 | 交付形态 | 构建环境 |
|---|---|---|---|
| Windows | `electron/` | setup.exe + 便携 ZIP（已交付） | Windows |
| Android | `android/` | Capacitor 原生工程 | Android Studio |
| iOS / iPadOS | `ios/App/` | Capacitor 原生工程，Info.plist 已配 iPad 横竖屏/分屏 | macOS + Xcode |
| HarmonyOS | `harmony/` | ArkTS WebView 壳工程（phone/tablet/2in1） | DevEco Studio API 11+ |
| Linux | Electron | 绿色版 tar.gz（已交付）；AppImage/deb 需 Linux | Windows 生成绿色版 |

移动平台因缺少 macOS/Xcode 与 HarmonyOS SDK，本环境只能生成完整原生工程，
按 [`docs/PLATFORM-BUILD.md`](docs/PLATFORM-BUILD.md) 在对应环境构建安装包。

同步资源：`npm run build` → `npx cap sync` / `node tools/sync-harmony.mjs`。

> 认证（开发者登录）与恒星/假想星着色方案的完整说明见
> [`docs/AUTH-AND-COLOR.md`](docs/AUTH-AND-COLOR.md)；故障排查见
> [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md)。

> 推广素材：中文文案 [`docs/PROMO-COPY.md`](docs/PROMO-COPY.md)、
> 英文投稿 [`docs/OUTREACH-EN.md`](docs/OUTREACH-EN.md)、
> Awesome 列表 PR 模板 [`docs/AWESOME-PR.md`](docs/AWESOME-PR.md)、
> 视频投稿信息 [`docs/VIDEO-POST.md`](docs/VIDEO-POST.md)。GIF 生成脚本：`tools/make-gif.mjs`。

---

## 发行与安装包

### GitHub 仓库

- 地址：`https://github.com/Zhuangzhouu/nbody-studio`（Public，可直接下载）
- 克隆：`git clone https://github.com/Zhuangzhouu/nbody-studio.git`

### Windows 桌面版（.exe）

预构建安装包在 GitHub Releases：

| 文件 | 说明 |
|---|---|
| `NBodyStudio-4.1.0-setup.exe`（**推荐**） | NSIS 安装版，含第五期三定律实验室 + 第六期体验增强（20 张模块卡） |
| `NBodyStudio-4.0.0-setup.exe`（74 MB） | v4 大版本历史安装版（音效/教程/登录/完整演化） |
| `NBodyStudio-3.3.0-setup.exe`（74 MB） | v3.3 历史安装版 |
| `NBodyStudio-2.8.0-setup.exe`（73 MB） | 历史安装版，可选安装目录、创建桌面/开始菜单快捷方式 |
| `NBodyStudio-2.8.0-win-x64-portable.zip`（103 MB） | 便携绿色版，解压即用、无需安装 |
| `NBodyStudio-3.3.0-linux-x64.tar.gz` | Linux x64 绿色版，解压运行 |

校验和见 `dist-packages/checksums.txt`。

> **首次运行提示**：安装包未做代码签名，Windows SmartScreen 可能显示「未知发布者」。
> 在提示框点「更多信息」→「仍要运行」即可。绿色版同理。

本地重建：

```bash
npm install
npm run dist:win
```

产物位于 `release-linux2/`（或 electron-builder 输出目录）。主进程代码在 `electron/main.cjs`，渲染进程直接加载 Vite 构建产物。

### Android 版（.apk）

Capacitor 5 原生工程已生成在 `android/`。本环境无 JDK / Android SDK，
请在装有 Android Studio 的机器上按 [`docs/APK-BUILD.md`](docs/APK-BUILD.md) 构建：

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

产物：`android/app/build/outputs/apk/debug/app-debug.apk`

### 宣传片

`showcase/nbody-studio-v4-promo.mp4`（H.264 **含音轨**，77 秒，12.5 MB，含使用方法与音效演示）可直接发群；
`showcase/nbody-studio-promo.mp4` 是 v3 旧版（无音轨）。
`showcase/index.html` 为可交互版本。详见 [`showcase/README.md`](showcase/README.md)。

---

## 快速开始

```bash
cd nbody-studio
npm install
npm run dev          # http://localhost:5173
```

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 类型检查 + 生产构建 |
| `npm test` | 531 项单元测试（70 个文件，含恒星演化、3D 物理、多极/PM、JSON、快捷键解析、边界回归） |
| `npm run bench` | 2D 规模基准 |
| `npm run bench3` | 3D 规模基准 |
| `node tools/verify2.mjs` / `verify3.mjs` / `verify-editor.mjs` / `verify-shortcuts.mjs` / `verify-stellar.mjs` | 真实浏览器端到端验证（需先 `npm run dev`） |

---

## JSON 配置（v2 核心）

配置结构 `nbody-studio/v2`，完整示例：

```json
{
  "schema": "nbody-studio/v2",
  "version": 2,
  "dimensions": 3,
  "physics": {
    "G": 1, "dt": 0.02, "softening": 0.6, "theta": 0.6,
    "integrator": "verlet", "collision": "none",
    "restitution": 0.7, "bodyRadius": 0.08,
    "engine": "auto", "sampling": "auto",
    "maxSimulated": 2000000, "pmGrid": 0
  },
  "init": {
    "count": 2, "distribution": "disc", "radius": 32,
    "massMin": 0.6, "massMax": 1.8, "totalMass": 2000,
    "normalizeMass": true, "spin": 1, "jitter": 0.02,
    "thickness": 0.08, "seed": 20261125
  },
  "view": {
    "trails": true, "trailLength": 1, "trailBodies": 400,
    "trailPoints": 48, "maxRenderPoints": 250000,
    "colorMode": "speed", "pointSize": 2.6,
    "glow": true, "showGrid": true
  },
  "run": { "playing": true, "speed": 1 },
  "bodies": [
    { "id": 0, "x": -1, "y": 0, "z": 0, "vx": 0, "vy": -0.5, "vz": 0, "mass": 1 },
    { "id": 1, "x": 1, "y": 0, "z": 0, "vx": 0, "vy": 0.5, "vz": 0, "mass": 1, "grav": 2 }
  ]
}
```

关键语义：

- `bodies` 存在且非空时**完全替代生成器**：每一颗星的全部字段都来自配置，不做质量归一、不做随机化。
- `grav` 是**引力质量（μ/G）**，可与惯性质量 `mass` 不同（上例第二颗星质量为 1，引力质量为 2）。省略时等于 `mass`。
- `radius` 是显式碰撞半径；省略时由 `mass` 与 `physics.bodyRadius` 换算。
- `2D` 模式下 `z/vz` 会被强制归零；`3D` 下完整参与引力、积分与渲染。
- 省略的字段自动回退到默认值；非法字段给出精确路径（如 `bodies[3].vy 必须是有限数字`）。

**界面操作**：左侧最下方「JSON 配置 / 导入导出」分区：
- 「填入参数模板」给出可直接编辑的双体示例；
- 「从文本应用」校验并重建模拟；
- 文件输入支持 `.json` 与 `.json.gz`；
- 「导出完整 JSON / gzip」导出**当前运行时**逐体状态（包括当前位置与速度，可作为新的初始条件）；
- 「仅参数」导出不含 bodies 的模板。

超大配置的 bodies 数组使用**流式解析**：逐对象回调、不构造完整的临时对象数组后再处理，
因此导入内存占用不随天体数线性增长。gzip 使用浏览器原生 `CompressionStream` / `DecompressionStream`，
无第三方依赖。

---

## 快捷键（63 项）

顶栏「⌘ 快捷键」按钮或 `?` / `F1` 打开完整帮助面板，按 6 组列出全部动作。`Esc` 关闭帮助或取消编辑。
输入框聚焦时单键快捷键自动让位（例如在数量框里打 `?` 不会弹帮助），`Ctrl / ⌘` 组合键始终可用。

| 分组 | 代表按键 |
| --- | --- |
| 模拟控制 | `Space` 播放/暂停 · `R` 重置 · `→` 单步 · `Shift+→` 快进 10 步 · `+/-` 调速 · `0` 恢复 1× · `Ctrl+Enter` 应用 |
| 相机 | `F` 自适应 · `Shift+F` 复位旋转 · `WASD` 平移 · `Q/E` 旋转 · `Z/C` 俯仰 · `[ / ]` 缩放 · `1/2/3` 视角预设 · `Home` 全景 |
| 显示 | `H` 辉光 · `G` 网格 · `T` 轨迹 · `V` 配色 · `N` HUD · `B` 逐条编辑器 · `J` JSON 配置 · `Shift+E` 演化日志 |
| 物理 | `U` 2D/3D · `Y` 引擎 · `I` 积分器 · `M` 碰撞 · `O` 采样 · `,` / `.` 调整 θ |
| 配置与编辑 | `Ctrl+S` 完整 JSON · `Ctrl+Shift+S` gzip · `Ctrl+Alt+S` 仅参数 · `Ctrl+O` 导入 · `Ctrl+K` 数量框 · `Ctrl+B` 逐条编辑器 · `Ctrl+L` 载入逐体数据 |
| 帮助 | `?` / `F1` 帮助 · `Esc` 关闭 |

实现分为三层：`shortcut-keys.ts`（组合键解析/匹配/焦点判定，纯函数可单测）、
`shortcuts.ts`（集中注册、派发、冲突检测、帮助数据）、`help.ts`（帮助面板）。
所有快捷键在 `app.ts` 一处注册；面板侧提供同步方法，保证快捷键修改后控件状态不脱节。

![快捷键帮助](shots4/01-help.png)

---

## 自主提示词第五批（1–100，v3.3 收尾）

`PROMPTS-AUTO-5.md` 记录第五批 100 条提示词。本批**不再造凑数工具函数**，
全部指向真实短板：边界与异常路径、文档一致性、打包交付、协作协议、安全闸与 UI 空数据。

| 批次 | 内容 | 状态 |
|---|---|---|
| 1–5 | 数值/字符串/数组/物理/配置边界 | 已验收；多数行为既有测试已覆盖 |
| 修复 | `chunk(NaN)` / `formatSigned(digits<0)` / `truncateMiddle(负数)` / `groupBy("__proto__")` | 4 处真实缺陷已修，新增 16 项回归测试 |
| 6 | 文档与交付一致性 | 安装包归档、一致性检查脚本、故障排查、贡献指南 |
| 7–10 | 协作 / 安全 / UI / 最终验证 | 按下方说明推进 |

---

## 自主提示词第四批（U1–Y50，v3.3）

`PROMPTS-AUTO-4.md` 记录第四批 50 条自主增强，已全部完成：

| 批次 | 内容 |
|---|---|
| 1–10 | 字符串：截断/SI 前缀/时钟/HTML 转义/驼峰标签 |
| 11–20 | 数组：分组/分区/固定种子洗牌与抽样/频次映射 |
| 21–30 | 配置：校验补测、快捷键章节修正为 63 项 |
| 31–40 | UI：HUD 倍速、事件计数、曲线图例当前值、预设体数 |
| 41–50 | 验证、版本升级与发布 |

---

## 自主提示词第三批（T1–T50，v3.2）

`PROMPTS-AUTO-3.md` 记录第三批 50 条自主增强，已全部完成：

| 批次 | 内容 |
|---|---|
| 1–10 | 数值补全：极差/RMS/连乘/去重/分块/反插值 |
| 11–20 | 物理补全：活力公式/束缚能/洛希瓣/自由落体/Kepler 迭代 |
| 21–30 | 数据完整性：范围校验与导出上限 |
| 31–40 | UI：信息卡 Ek+h、少体汇总、诊断 CSV、事件过滤 |
| 41–50 | 验证、版本升级与发布 |

---

## 自主提示词第二批（R1–R50，v3.1）

`PROMPTS-AUTO-2.md` 记录第二批 50 条自主增强，已全部完成并分批发布：

| 批次 | 内容 |
|---|---|
| 1–10 | 统计工具：均值/方差/标准差/中位数/分位数/直方图 |
| 11–20 | 向量几何：距离/点积/叉积/单位化/旋转/插值 |
| 21–30 | 诊断数值：转动惯量/维里系数/比角动量/轨道要素 |
| 31–40 | UI：信息卡权重、HUD 维里与逃逸、三个清空按钮、快捷键搜索 |
| 41–50 | 验证、版本升级与发布 |

---

## 自主提示词 50 轮（v3.0）

`PROMPTS-AUTO.md` 记录 50 条自主生成的增强提示词，已全部完成：

| 批次 | 内容 |
|---|---|
| 1–10 | 数值工具（时长/角度/平滑/颜色/正模/插值） |
| 11–20 | 物理公式（轨道周期/逃逸速度/史瓦西半径/维里/希尔球等） |
| 21–30 | 配置校验收紧（theta/pointSize/pmGrid 2 的幂/深度） |
| 31–40 | 5 个新快捷键（63 项）、HUD 步长与积分器、帮助分组折叠 |
| 41–50 | Worker 异常捕获、NaN 渲染保护、zip bomb/深递归防护 |

---

## 多人使用与安全防护

### 能多人使用吗？

**当前架构：可以多人同时访问，但各自独立运行，不共享状态。**

| 场景 | 支持 | 说明 |
|---|---|---|
| 多人各自打开网址做模拟 | ✓ | 纯静态前端，每个浏览器独立跑 Web Worker，互不干扰 |
| 分享配置给他人 | ✓ | 通过 URL 分享链接（gzip + base64 编码在 hash 里） |
| 多人实时协作同一星系 | ✓ | 可选协作服务 `server/collab.mjs`（零依赖 WebSocket 房间，角色分级/主控审批/快照/聊天） |
| 服务端统一算力 | ✗ | 算力全在本地浏览器；服务端只中继消息，不算物理 |

部署方式：把 `dist/` 目录放到任意静态托管（GitHub Pages、Nginx、对象存储）即可，
**静态站点本身无需服务器程序或数据库**。多人访问只是下载同一份静态文件。
若需要实时协作，另起 `node server/collab.mjs`（默认 3001 端口），页面用 `?relay=wss://你的域名` 指定中继地址。
服务端只做消息中继，不承担算力，也不存储物理状态以外的业务数据。

### 防 DDoS / 客户端资源防护

纯静态部署无后端，不存在传统 DDoS 面。若启用了可选协作服务（`server/collab.mjs`），
服务端自带消息限流（40 条/秒/客户端）、单帧 ≤2MB、房间数/人数上限与心跳剔除。
真实风险是「恶意配置让客户端自己卡死」，已实现三道闸（`src/ui/guard.ts`）：

1. **输入体积**：分享链接 hash ≤16K 字符、配置文本 ≤12MB、导入文件 ≤24MB；
2. **调用频率**：重建间隔 ≥250ms，防止连续点击/脚本高频触发堆积 Worker 任务；
3. **计算超时**：Worker 30 秒无响应给出提示，建议降低规模或增大软化；
4. **内存硬闸**：`resolveStrategy` 强制 512MB 预算（约 416 万体），
   即使 `sampling:'never'` 也拒绝分配超限数组（见上一节）。

部署到公网时，**托管平台层面**的防护（CDN 限流、WAF、带宽封顶）由平台提供，
静态站点本身无需额外代码。

---

## 性能优化（v2.9）

| 优化项 | 效果 |
|---|---|
| 直接求和预热 `gravMass`/`gravRatio` 到局部数组 | 1000 体 6.2→3.0 ms/步（2.0×）；2000 体 26.9→11.8 ms/步（2.3×） |
| FFT 预计算位反转置换对 | PM 1 万体 20.5→7.6 ms/步（2.7×）；5 万体 11.0 ms/步 |
| 多极祖先检查改为 O(1) 标记数组 | 多极 5000 体 215→183 ms/步（15%） |

基准命令：`npx tsx tools/bench-solver.ts`（固定引擎，排除自动采样干扰）。
物理口径未变，相关测试全部通过。

---

## 自适应四极多极引擎

新增可选引擎 `multipole`（引擎下拉里的「自适应四极多极」）：

- **为什么不用均匀网格（桶排）**：网格间距固定，天体分布跨多个数量级时，
  要么格数爆炸、要么近场分辨率不足。多极引擎用**自适应八叉树按密度细分**，
  开角判据 `块尺寸/距离 < θ` 是**尺度无关的**，天然覆盖大动态范围。
- **比 Barnes-Hut 更准（但更慢）**：BH 只保留单极（质心+质量），误差 O(s/d)；
  多极额外保留四极矩张量 Q，误差 O((s/d)³)。远场测试中多极与直接求和精确到
  10 位有效数字，而单极有 0.02% 偏差。代价更严的开角判据使遍历节点增加，
  实测约比 BH 慢 3 倍——这是精度换速度的明确权衡。
- **精度控制**：`physics.theta` 减小可提高精度；实测 θ=0.6 折半判据下误差 <2%。
- **适用**：对精度敏感的中等规模引力场（≤1 万体），尤其是分布不均匀的星系/星团。
  追求速度用 BH；更大规模用 PM / TreePM。

实现：`src/core/forces/multipole.ts`，二阶矩按平行轴定理增量维护，
排除自身祖先节点避免自作用，四极展开在近距自动退化。

---

## 恒星演化（G 组）

### 单位换算链（唯一口径）

| 量 | 公式 | 默认值 |
|---|---|---|
| 物理质量 | M☉ = mass / massUnit | massUnit = 1 |
| 物理时间 | Myr = world.time / timeUnit | timeUnit = 1 |
| 物理长度 | AU = 模拟长度 / lengthUnit | lengthUnit = 1 |
| 光速 | c = 6.324×10¹⁰ AU/Myr | 由 299792.458 km/s × 3.15576e13 s/Myr ÷ 1.496e8 km/AU |
| 太阳半径 | R☉ = 0.00465 AU | 695700 km ÷ 1.496e8 km/AU |
| 史瓦西半径 | r_s = 2GM/c²，1 M☉ → 2953 m = 1.974e-8 AU | G_AU 由此反标定 |

**主序寿命** t_MS = 10000·M^-2.5 Myr：M=1 → 10000 Myr；M=20 → 5.59 Myr；M=0.3 → 2.03e5 Myr。
（提示词原文中的 56.6/3.4e6 是笔误，实现以指定公式为准，已在变更报告说明。）

### 光谱型—质量—颜色—寿命

| 型 | 质量 M☉ | 色 | 色值 | t_MS |
|---|---|---|---|---|
| O | ≥16 | 蓝 | #9bb0ff | ≤12 Myr |
| B | 2.1–16 | 蓝白 | #aabfff | 12–800 Myr |
| A | 1.4–2.1 | 白 | #cad7ff | 0.8–2.6 Gyr |
| F | 1.04–1.4 | 黄白 | #f8f7ff | 2.6–5.7 Gyr |
| G | 0.8–1.04 | 黄 | #fff4ea | 5.7–10 Gyr |
| K | 0.45–0.8 | 橙 | #ffd2a1 | 永驻 |
| 褐矮星（H1） | 0.013–0.45 | 暗红棕 | #9b6a5a | 永驻（不点火） |
| 行星（auto） | <0.013 | 灰 | #8a8f98 | — |

> H1：auto 推导不再产生 M 型（0.013–0.45 归褐矮星，<0.013 归行星）；M 仍可显式指定。

演化相位（H2/H3，仅运行时，不进配置层）：红巨星 #ff9a6f、红超巨星 #ff8f5f、沃尔夫-拉叶 #7a9cff。
遗骸：白矮星 #cfe0ff、中子星 #ccddff、黑洞黑核亮环 #ffaa33、行星 #8a8f98。

### 演化规则

`auto` 体按质量推导光谱型并进状态机；显式 `star.type` 不推导、不演化（允许 0.1 M☉ 黑洞等刻意的非物理组合）。
主序耗尽先经**巨星相**（H2）：0.8–8 M☉ → 红巨星（0.1×t_MS）→ 白矮星（遗骸质量 min(0.6M,1.4)）；
8–20 M☉ → 红超巨星（0.05×t_MS）→ II 型超新星 → 中子星（1.4 M☉）；
≥20 M☉ → 红超巨星 → **沃尔夫-拉叶相**（0.05×t_MS，星风流失 dM/dt=0.4·M Myr⁻¹，H3）→ 超新星 → 黑洞（3 M☉）。
光谱配色下相位体点大小 ×6/×14/×3，褐矮星 ×0.8。M<0.8（含褐矮星）永驻主序。并合时黑洞可开启吸积（`stellar.accretion`）。

### 恒星交互（J 组，`stellar` 配置节）

| 开关 | 语义 |
| --- | --- |
| `wind: true` | J1：M > 8 M☉ 主序星持续星风流失 dM/dt = 1e-4·M Myr⁻¹；遗骸锚点按**耗尽时刻质量** |
| `transfer: true` | J2：近距双星洛希瓣溢出（间距 < 3×(r1+r2) 且 M_donor > 1.2×M_acc），速率 0.05·M_d Myr⁻¹，80% 落到伴星 / 20% 抛失出系统 |
| `tidalFactor > 0` + `accretion` | J4：黑洞潮汐瓦解半径 r_td = tidalFactor × r_s；行星/褐矮星/白矮星进入即整体并入（动量加权），恒星持续剥离（1%/Myr） |
| 超新星（恒开） | J3：kickRadius > 0 时，半径内的行星/褐矮星/白矮星被冲击波直接汽化（事件「被冲击波汽化」） |

**简化模型说明**（J 组）：星风/剥离不改速度（质量缩放不带动量交换）；J2 转移不产生推力、
抛失质量直接离系统（系统动量不严格守恒）；流失/剥离量在事件流中按 ΔM 记账。
已知限制：常规 JSON 导出时相位退化为 `auto` + age 0。**fun(500) 新增物理状态检查点**：
JSON 配置区点「导出状态」可保存含演化相位、物理时刻与步数的 `.json` 检查点；
把检查点文本粘贴回配置框点「从文本应用」即可恢复（相位类型已纳入校验白名单）。
精确的物理时刻续算可调用 `src/core/checkpoint.ts` 的 `restoreCheckpoint()` API。

### fun(500) 新增功能

| 功能 | 入口 | 说明 |
|---|---|---|
| 物理状态检查点 | JSON 配置区「导出状态」 | 保留演化相位/年龄/物理时刻/步数，可恢复续算 |
| 本地场景库 | JSON 配置区「保存 / 选择 / 加载 / 删除」 | localStorage 保存常用配置，上限 50 个、单个 ≤1 MB |
| 诊断数据导出 | 分析区「导出 CSV」 | 能量/动量/角动量曲线一键导出 |
| PWA 离线 | 浏览器菜单「安装应用」 | manifest + Service Worker 预缓存，断网可打开已访问页面 |
| 交互式物理实验 | `src/core/experiments.ts` | 开普勒第三定律与能量守恒判据的纯函数生成器 |

### 演示步骤

1. 选「太阳系（光谱标定）」→ 配色切「恒星光谱」，观察 G 型太阳与灰色行星；
2. 选「大质量星团（超新星雨）」→ 加快速度，HUD 事件流按质量从大到小出现「II 型超新星 → BH/NS」；
3. 选「白矮星双星」→ 两颗 0.8 M☉ 星因预置 age 很快变 WD，继续绕转。

![恒星演化演示](shots-all/stellar.png)

**已知限制**：超新星抛射包层不生成粒子（瞬时离开系统），冲量为对称近似；WD/NS 碰撞半径取物理值，
显示半径另设下限以保证可拾取；并合后年龄取质量加权近似。

---

## ★ 1–10 体工作台（主功能分区）

面板顶部的独立分区，把少体精确模拟从通用控件中抽离，一屏完成配置与诊断：

- **数量**：1–10 快捷按钮，一点即生成对应数量的圆轨道系统；
- **经典构型**：单星、双星圆轨道、figure-8 三体、拉格朗日等边三角、恒星+行星、双星+环星；
- **精确模式**：一键切换为「直接求和 + Verlet + 零软化 + 无采样 + 无碰撞 + 轨迹全开」；
- **实时状态表**：逐体显示 id / 距心距离 r / 实时速度 |v| / 惯性质量 m / 引力参数 μ；
- **双体轨道要素**：选中恰好 2 体时显示半长轴 a、偏心率 e、周期 T、|L| 与能量漂移。

实现要点：少体快照额外携带 `[vx,vy,vz]×count`（大规模为 null，不浪费带宽）；
取景对 ≤10 体改用真实包围盒而非分位数包络；渲染对 ≤10 体放大点尺寸与亮度；
上限刻意保持在 10 体，更多天体请用下方的通用分区。

![1–10 体工作台](shots-all/fewbody.png)

---

## v2.1 增强功能一览

本版本把 `PROMPTS.md` 中的 23 条功能全部落地：

| 组 | 功能 | 入口 |
| --- | --- | --- |
| A | 拖放创建（`Ctrl`/右键拖拽弹弓）、点击拾取+悬停卡、跟随镜头 | 画布 / `Delete` / `X` |
| B | 12 个预设场景（figure-8、拉格朗日、毕达哥拉斯三体、层级三体、恒星行星、双星环星、星系对撞、正负混合、太阳系、超新星雨、白矮星双星、单体演化）、圆轨道助手 | 「预设场景」/「逐条设置」 |
| C | 能量与角动量曲线、双体轨道要素、质心工具与维里比率、逃逸计数 | 「分析诊断与性能」 |
| D | Yoshida4 四阶辛积分、自适应步长、TreePM 混合引擎、负 grav、Plummer 软化统一 | 「物理与引擎」 |
| E | URL 分享（`Ctrl+Shift+C`）、MP4 录制（浏览器原生 H.264，不转码）、配置撤销重做、性能分段条 | 「分析诊断与性能」/ 快捷键 |
| F | PNG 导出（`Ctrl+P`）、轨迹 CSV、触屏手势、势场热力图（`L`）、视图回放 | 「分析诊断与性能」 |

**物理口径变更（D4）**：`grav` 现在可为 0 / 负数。加速度按 `a_i = (grav_i/m_i)·Σ G·grav_j·r/r³`
计算，使 `F_ij = -F_ji` 在 `grav ≠ mass` 时依然成立（动量守恒）。`grav=0` 的天体不施力也不受力。

**引擎分级（D3）**：`auto` 现在为 direct ≤2048 → BH ≤20000（3D >6000 转 PM）→ PM <20000 → TreePM ≥20000。
TreePM 以网格距 `rSplitGrids` 倍划远近场，近场用 Plummer 短距修正。

![完整功能](shots-all/final.png)

---

## 逐条设置天体数据（GUI）

左侧「**逐条设置天体数据**」分区提供不依赖 JSON 的逐条录入界面：

1. 在表单中填写 `x / y / z / vx / vy / vz / 质量 / 引力参数 / 碰撞半径`，按回车或点「提交新增」；
2. 提交后立刻在「已设置 N 条」列表中显示该条数据（含位置、速度、引力参数与半径）；
3. 列表每条都有「修改 / 删除」：修改会把该条回填到表单，按钮变为「保存修改」，可取消；
4. 「应用到模拟」把当前列表作为逐体配置重建世界；「从模拟载入」可把当前运行中的天体取回列表继续逐条改；
5. 校验与反馈：非数字、空值、质量 ≤ 0、引力参数 ≤ 0、负半径、非法/重复 id 会**定位到具体字段**显示红字，
   状态栏按 信息 / 成功 / 警告 / 错误 四种级别给出明确文案；2D 模式下 `z / vz` 自动置零并禁用。

该编辑器与 JSON 配置互通：导入含 `bodies` 的配置会自动同步到列表；编辑器修改后导出也会带上最新列表。

![逐条编辑与校验](shots3/03-two-rows.png)

---

## 不设人为上限

v2 移除了旧版对碰撞、轨迹与积分规模的强制限制：

| 项目 | 配置 | 行为 |
| --- | --- | --- |
| 引擎 | `physics.engine` | `auto` / `direct` / `barnes-hut` / `particle-mesh`，可强制 |
| 采样 | `physics.sampling` | `auto`（超上限才采样）/ `never`（绝不采样）/ `always` |
| 积分上限 | `physics.maxSimulated` | `0` = 不限；默认 200 万只在 auto 模式生效 |
| PM 网格 | `physics.pmGrid` | `0` = 自动；可设到 512（代价 ∝ 格数³） |
| 积分器 | `physics.integrator` | RK4 可用于**任意引擎与规模**（代价自负） |
| 碰撞 | `physics.collision` | 大 N 也不自动关闭，只提示成本 |
| 轨迹 | `view.trailBodies` / `trailPoints` | 可设为全部天体与任意历史长度 |
| 渲染 | `view.maxRenderPoints` | `0` = 全部绘制 |

`INT_MAX` 输入仍可用：auto 默认采样为 200 万代表粒子，权重按 `N/N_sim` 缩放，
弹窗明确标注这是蒙特卡洛估计；选择 `never` 则真的尝试逐一积分（可能耗尽内存，用户自担）。

---

## 2D / 3D 物理

| 组件 | 2D | 3D |
| --- | --- | --- |
| 直接求和 | 平面距离，O(N²) | 三维距离，O(N²) |
| Barnes-Hut | 四叉树 | 八叉树（各向异性节点，自动扩容） |
| 粒子网格 | 三维网格 + 薄层沉积 | 完整三维 CIC + 三轴 FFT 场 |
| 碰撞 | 圆形 | 球形（体积相加的并合） |
| 积分 | Verlet / RK4 | Verlet / RK4（含 z 分量） |
| 渲染 | 正交相机 | 轨道相机（拖拽旋转、滚轮缩放）+ 透视 |

3D auto 引擎对八叉树代价做了启发式：6000 体以上自动改用 PM；用户可强制选择 BH。

### 操作

- 拖拽：2D 平移 / 3D 旋转（按住 Shift 平移）
- 滚轮：缩放；双击或 `F`：自适应取景
- `Space`：暂停/继续；`→`：单步；`R`：重置

---

## 工程结构

```
src/core/
  bodies.ts             SoA 天体集合（mass/grav/x/y/z/vx/vy/vz/ax/ay/az/radius）
  types.ts              完整数据契约（含 BodyConfig / SimulationConfig）
  params.ts             默认值
  generator.ts          2D/3D 六种初始分布
  integrator.ts         Verlet / RK4（2D/3D 通用）
  collision.ts          sweep-and-prune 球形碰撞
  energy.ts             动能 + 势能（使用 grav）
  scale-policy.ts       用户可控的引擎/采样/渲染/轨迹策略
  config/validate.ts    JSON 严格校验与默认值补齐
  config/serialize.ts   导出、gzip、下载
  config/stream.ts      流式 bodies 解析（含 File 分块）
  forces/               direct / barnes-hut(2D/3D) / particle-mesh(3D) / fft(3D)
  world.ts              编排 + 逐体配置世界 + 5 分量快照
src/render/             WebGL2：投影着色器、点精灵、轨迹、HDR 色调映射
src/worker/             物理 Worker + 背压客户端（含逐体导出协议）
src/ui/                 参数面板（含 JSON 区）、HUD、应用编排
tests/                  531 项测试（70 个文件）
tools/                  基准 + 浏览器验证脚本
```

---

## 验证结果

- **531 项单元测试全部通过**（70 个测试文件）：2D/3D 二体轨道能量与动量守恒、逐体引力参数、2D 四叉树与
  3D 八叉树误差收敛、3D PM 与直接求和整体吻合、gzip/流式/校验、逐体配置驱动 World。
- **浏览器端到端**（Edge headless）：默认 3D → 3D 拖拽旋转 → JSON 模板双体 →
  完整 JSON 导出（逐体字段核对）→ gzip 导出 → 自定义三体 3D → 2D 切换 → INT_MAX 策略 →
  3000 体大文件流式导入 → 非法配置错误提示，控制台零报错。
- **3D 基准**（Node）：1 万体 PM 8.5ms/步，5 万体 12ms，20 万体 25ms，100 万体 185ms。

已知限制：PM 对少数点质量会因频谱截断产生伪力，适用于平滑的大 N 密度场；
3D BH 代价高，auto 模式超过 6000 体转 PM；gzip 依赖浏览器 CompressionStream（现代浏览器均支持）。

### fun(500) 第二轮：多人管理

协作房间新增完整的多人管理体系：

| 功能 | 说明 |
|---|---|
| 角色分级 | 主持人（host）/ 编辑（editor）/ 观察者（observer）三级；观察者只读，不能改配置、播放或申请主控 |
| 主控审批 | `claim` 不再抢占，改为向当前主控发申请；主控在成员列表点「批准主控」后转让 |
| 房间快照 | 主控广播配置/播放/相机时服务端缓存，晚加入者立即恢复，不依赖主控在线 |
| 聊天 | 协作面板内文字消息，服务端限长 500 字，成员列表用颜色区分 |
| 成员标识 | 成员列表显示角色徽标（主持/编辑/观众）与主控徽标 |

加入房间时可在角色下拉框选择身份。首位加入者自动成为主持人兼主控。

### fun(500) 第三轮：实验工作台与连续配色

| 功能 | 说明 |
|---|---|
| 实验工作台 | 分析诊断区新增「开普勒第三定律 / 能量守恒」实验，点击即用真实公式计算并展示判据 |
| 黑体色温连续配色 | `kelvinToRgb()` / `kelvinToRgbUnit()` 纯函数，把恒星相位温度连续映射到渲染色（1000–40000 K，钳制非法输入） |
| Git 网络提示 | 代理 TLS 故障时可用 `git -c http.sslBackend=openssl push origin main` 绕过 schannel |

### fun(250) 第四轮：公式速查与物理张量

| 功能 | 说明 |
|---|---|
| 公式速查面板 | 分析诊断区新增 20 个物理公式，可搜索、输入参数实时计算，全部复用 `physics-formulas.ts` 纯函数 |
| 角动量张量 | `principalAxes()` 用惯量张量求主轴/扁平率/三轴性，实验台提供薄盘演示 |
| 拉格朗日点 | `lagrangePoints()` 数值求解 L1/L2/L3 + 解析 L4/L5，实验台可交互计算 |

### 线上源码保护

生产构建**不生成 sourcemap**，避免 DevTools 直接还原完整 TypeScript 源码：
- `npm run build`：默认关闭 sourcemap，并移除 `debugger` 语句。
- `npm run build:dev-map`：仅在需要排查生产问题时显式生成 sourcemap。
- Pages 工作流构建前清理 `dist/`，若产物出现 `.map` 文件则直接失败，防止误发布。

说明：仓库本身是 Public / MIT，源码可通过 Git 获取；此处保护的是**部署产物**不被反向还原，
不改变开源许可，也不影响本地开发调试。

### 本地启动器与账号系统

```bash
npm run launcher        # 打开 http://localhost:4777，点按钮启停 dev / collab / auth
```

网页端首次打开会弹出入口页，三选一：

- **访客进入**：模拟、预设、实验、公式、导出等全部单机功能可用；多人协作按钮禁用并提示登录。
- **登录**：使用已注册账号或开发者账户 `admin / adminpassword`。
- **注册**：新用户写入 `server/users.json`（scrypt 哈希，已 gitignore），默认开放。

认证服务新增 `POST /api/register`；`AUTH_ALLOW_REGISTER=0` 可关闭注册，
`AUTH_USERS_FILE` 可指定用户库路径。公网部署务必覆盖 `AUTH_SECRET` 与 `ADMIN_PASSWORD_HASH`。

### fun(250) 第五轮：部署落地与个性化

| 功能 | 说明 |
|---|---|
| 公网部署指南 | `docs/PUBLIC-DEPLOY.md`：systemd + Caddy + Cloudflare Tunnel 完整步骤与安全清单 |
| 配置生成器 | `node tools/gen-deploy.mjs <协作域名> <认证域名>` 一键生成 service 单元、Caddyfile、分享链接 |
| 分享链接保留参数 | `?relay=` / `?auth=` / `?room=` 随场景链接一起复制，公网协作不再失效 |
| 场景库按用户隔离 | 登录用户各用独立 localStorage 命名空间，访客用全局库 |
| 协作身份 | 登录后自动用真实用户名作协作昵称，聊天按成员昵称与颜色署名 |

### fun(300) 第六轮：看得见的功能

本轮只做用户能直接看到/点到的变化：

| 功能 | 怎么看到 |
|---|---|
| 场景快捷卡片 | 预设区新增 6 张带缩略图的卡片，点一下直接载入 |
| 演示模式 | 顶栏「▣ 演示」按钮或 F10，一键隐藏编辑控件，只留画布与 HUD |
| 天体标签层 | 显示区「天体标签」开关，给天体常驻编号/光谱型，带避让 |
| 亮星十字星芒 | 开辉光时亮星呈十字衍射尖峰，关辉光即消失 |

### fun(250) 第七轮：用户体验增强

- **撤销启动入口页**：网页打开直接进入主界面，不再弹访客/登录/注册三选一。
  账号 API、启动器与顶栏开发者登录保留；协作仍需开发者登录解锁。
- **指标曲线悬停读数**：鼠标悬停能量/角动量曲线显示十字线与四条曲线采样值，
  离开后自动清除；读数显示在曲线下方。
- **物理参数一键恢复默认**：物理与引擎区底部新增「↺ 恢复默认物理参数」，
  点击后重置所有物理参数并同步控件显示。

### fun(250) 三项核心功能增强

- **假想星种类 6 → 14**：新增沃尔夫-拉叶星、脉冲星、TZ 天体、戴森球恒星、
  反物质星、褐矮星、红超巨星、奇异星，各有完整相位序列与代理质量。
- **初始排布 6 → 10**：新增环带、螺旋双旋臂、特洛伊群（L4/L5）、薄球壳，
  均支持 2D/3D 与同种子复现。
- **演化时间轴多星对比**：时间轴头「◫ 多星对比」按钮，叠加最多 8 颗恒星的
  生命线与 HR 轨迹，每行独立游标，再次点击返回单星。

### 启动模块选择页

打开网页先看到模块选择页，12 张卡片覆盖预设场景、少体工作台、恒星演化、
假想星库、分析诊断、物理引擎、显示轨迹、初始条件、配置导入导出、多人协作、
自由模拟与演示模式。选择后展开对应面板并记忆到 sessionStorage，刷新不再询问；
顶栏「⊞ 模块」可随时重开。

验收脚本通过 `welcome-helper.mjs` 的统一辅助关闭模块页；`verify-auth.mjs`
与 `verify-collab.mjs` 在页面加载前注入 `nbody.module.selected=simulate`。

### 背景音乐（PhET 风格）

- 打开网页后首次交互自动播放舒缓循环音乐（C 大调 C–Am–F–G 进行，低音 + 和弦垫 + 琶音）。
- 顶栏 `🎵 音乐` 按钮开关，旁边滑杆调音量；设置存 localStorage，刷新保持。
- 音乐与音效音量独立；页面切到后台自动暂停调度，回到前台继续。
- 纯 Web Audio 合成，零音频文件、无版权问题。

### 录制与宣传片配乐

- 主应用「录制 MP4」导出的视频**自带 PhET 风格背景音乐**：录制时用独立
  AudioContext 生成音轨混入画布流，与页面正在播放的音乐互不干扰；失败则静默降级为无声。
- 宣传片 `showcase/nbody-studio-v4-promo.mp4` 同样含背景音乐（和弦层压低音量，
  不盖过分镜音效）。
- 音乐为纯 Web Audio 合成，零音频文件、无版权问题。


### 原创趣味功能（期 2 宇宙尺度尺 + 期 1 引力弹弓挑战）

按 `docs/FUN-GAMES-PLAN.md` 落地前两期，均为原创、匹配深空物理风格：

- **⊕ 宇宙尺度尺**：对数刻度 10⁻³⁵ → 10²⁶ m，拖动/滚轮缩放，
  22 个尺度锚点（普朗克长度 → 可观测宇宙），点击锚点跳转，与当前模拟尺度联动标注。
- **🎯 引力弹弓挑战**：3 关（近距掠过 / 双星接力 / 避开深渊），
  调发射角度与速度借引力抵达目标；独立测试粒子物理，命中判定、重试、
  最佳成绩存 localStorage。三关均经参数扫描验证有可通关解。

**独立可回滚**：代码在 `src/features/scale-ruler/` 与 `src/features/slingshot/`，
`src/features/flags.ts` 的 `FEATURES.scaleRuler` / `FEATURES.slingshot` 单独开关，
关闭后模块卡与面板完全消失，不碰物理内核、渲染器或存档。

### 原创趣味功能（期 3 星座连线 + 期 4 黑洞吞噬 + 期 5 三定律 + 期 6 体验增强 + 期 7 小游戏）

按 `docs/FUN-GAMES-PLAN.md` 七期规划全部落地，均为原创、匹配深空物理风格：

- **✧ 星座连线**：6 星座（猎户/大熊/天鹅/仙后/天蝎/南十字），点击两星连线，
  提示、计时评分、完成后显示科普知识卡；光谱色复用 SPECTRAL_TABLE 口径。
- **● 黑洞吞噬**：可调黑洞质量与恒星粒子数，粒子受引力运动、进入视界被吞噬，
  吸积盘旋转、潮汐撕裂闪光与吞噬计数；全景/近观视角、暂停/重置。
- **◉ 开普勒实验室**：椭圆轨道动画，等面积扇形演示等时扫过等面积，
  实时显示 T=2π√(a³/μ)、a³/T²、近/远日点与当前速度；半长轴/偏心率/流速可调。
- **⌖ 拉格朗日点探索**：共转系双星 + 5 个平衡点，RK4 积分测试粒子轨迹，
  质量比滑杆 + 真实系统预设；Routh 判据标注 L4/L5 稳定性，L1/L2 逃逸演示。
- **◎ 引力透镜**：点质量薄透镜，爱因斯坦环、光线偏折与双像；
  质量/源距离滑杆，展示 θ_E∝√M、透镜方程 β=θ−θ_E²/θ 与微透镜。
- **✦ 体验增强**：对应「增强用户体验」提示词——按钮点击波纹、HUD 数值增减 ▲▼ 箭头与高亮、
  暂停呼吸灯、动效速度调节与「减少动效」无障碍开关；纯 CSS/DOM 层，设置持久化。

### 原创小游戏（第七期，真正可玩、有关卡/计分/胜负）

- **🚀 月面着陆器**：推力大小 + 倾角双控制，按"剩余高度能否刹停"决定下降速度；
  垂直/横速双阈值软着陆判定、燃料消耗、自动演示（比例控制器）、剩余燃料越多得分越高。
- **☄️ 陨石拦截**：点击画布发射拦截脉冲（带冷却），保护中心行星；陨石波次递增、连击计分、
  生命/撞击反馈、game over 与最高分持久化；seeded 波次生成确定性可测试。
- **🌈 光谱速配**：60 秒限时，按表面温度/颜色/特征线索从 OBAFGKM 七型速选；
  连击加成、难度随连击递增（温度向区间中部收敛）、正确率结算与最高分持久化。

十一个功能统一由 `src/features/flags.ts` 的 `FEATURES` 开关控制，
全部惰性加载、独立可回滚；模块页现为 23 张卡。
