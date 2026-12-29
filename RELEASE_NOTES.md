# N-Body Studio v4.2.0（科研平台增量）

> 在 v4.1.0 基础上增量实现 7 大平台功能，保持 27 张模块卡与既有测试不变；主物理 Worker 保持既有协议兼容并新增可选 `plugin-kernel` 受控桥接，总数 716 项。
> 新增模块入口：科研工作区、批量实验、分析工作室、多人协作 2.0、社区画廊、插件 SDK、桌面版工作台。

| 功能 | 实现要点 |
|---|---|
| 科研工作区与可复现运行 | `.nbs-project` ZIP、版本历史与差异、不可变 Run Manifest、结果哈希复现、版本/env 不兼容明确报错 |
| 批量实验引擎 | 单/多参数扫描、蒙特卡洛、独立 `batch.worker.ts` Worker Pool、并发/暂停/取消/重试/超时/断点、停止条件、敏感性与报告导出 |
| 分析工作室 | 时间序列/统计/降采样、原生 SVG 图表、事件时间轴、画布联动、CSV/JSON/SVG/PNG/PDF/可复现脚本导出 |
| 多人协作 2.0 | 5 角色权限、操作日志哈希链、权威检查点、状态哈希校验与冲突重同步、端口 3002 独立服务 |
| 场景发布与社区画廊 | 发布/审核/Fork/收藏点赞/评论举报、本地 REST 服务（3201）、iframe `nbody-embed/v1` 协议与来源白名单 |
| 插件 SDK | CSP 兼容 Blob Worker 沙箱、显式权限授权、生命周期与受控上下文、`.nbs-plugin` ZIP 校验、4 个示例插件；受控物理内核桥接（声明式力核 / 积分器覆盖，白名单表达式解析、256 体规模上限、非有限值回退） |
| 本地项目数据库与桌面工作台 | 共用 `server/db-engine.mjs`、SQLite（3301）/ IndexedDB、迁移/事务/崩溃恢复/备份/一致性检查、Electron 原生文件接口 |
| 同源网关与插件物理内核桥接 | `server/gateway.mjs`（3400）单端口聚合主应用与全部后端并支持 WebSocket 升级，客户端经 meta 标记自动切同源 `/api/*`；插件可受控声明力核与积分器覆盖并注入主物理 Worker |

文档：`docs/PLATFORM-V4.2.md`、`docs/PLUGIN_SDK.md`、`docs/DATABASE.md`。

---

# N-Body Studio v4.1.0

浏览器内的 2D/3D N 体引力模拟器。**TypeScript + Vite + WebGL2 + Web Worker，零运行时依赖**。
物理计算在 Worker 中完成，主线程只负责渲染与交互。

> 当前版本 **v4.1.0**（2026-12-10）。本文件与 `package.json`、`README.md` 保持同步。
> v4.1.0 是功能增量版：新增第五期三定律深空实验室与第六期体验增强，模块页 27 张卡。
> Windows 安装包与源码版本一致，见下方下载表。

## v4.1.0 更新亮点（2026-12-10）

| 功能 | 说明 |
|---|---|
| **开普勒实验室** | 椭圆轨道动画、等面积扇形（等时扫等面积），实时显示 T=2π√(a³/μ) 与 a³/T²；半长轴/偏心率/流速可调 |
| **拉格朗日点探索** | 复用 `core/lagrange.ts` 求五平衡点，RK4 积分测试粒子轨迹，Routh 判据标注 L4/L5 稳定性，质量比滑杆 + 真实系统预设 |
| **引力透镜** | 点质量薄透镜，爱因斯坦环、光线偏折与双像；展示 θ_E∝√M、透镜方程 β=θ−θ_E²/θ 与微透镜 |
| **体验增强** | 按钮点击波纹、HUD 数值变化箭头/高亮、暂停呼吸灯、动效速度与「减少动效」无障碍开关，设置本地持久化 |
| **统一入口** | 三个新 lab + 体验增强接入模块页，16 → 27 张卡；各功能 `FEATURES` 开关独立可回滚、惰性加载 |

> v4.1.0 共 716 项自动化测试通过，TypeScript 零错误，浏览器验收全部通过。
> 2026-12-27 增量：移动端布局重做（单行顶栏 + 常驻下拉控制台 + 抽屉三档高度 + 画布自适应取景）、
> 统一 z-index 图层层级、50 关小游戏扩充、本地访问 IP 记录与 WinSW 系统服务自启、
> 宣传片 v5（新增「50 关小游戏与手机端」分镜，约 83.5 秒）。

**在线版（GitHub Pages）**：`https://zhuangzhouu.github.io/nbody-studio/`，
由 `.github/workflows/pages.yml` 在每次推送 `main` 后自动构建部署。
在线版禁用依赖本机服务的开发者登录与多人协作（HTTPS 不能访问 localhost），其余功能完整可用。

## v4.0.0 大版本亮点

| 功能 | 说明 |
|---|---|
| **程序化音效** | Web Audio 合成：按钮点击、创建天体、并合、超新星、相位推进、成功/错误；顶栏 🔊 开关，设置持久化 |
| **新手教程** | 首次打开自动弹出的 7 步引导，高亮真实 UI 元素；可跳过、可从顶栏重开 |
| **开发者登录** | `admin / adminpassword`，本地 scrypt+HMAC 服务（`npm run auth`），解锁控制台与采样上限 |
| **恒星演化时间轴** | 完整阶段谱系（原恒星→MS→RGB/HB/AGB→遗骸 / RSG→蓝回圈→WR→SN），OBAFGKM 色带 + HR 轨迹 |
| **假想星演化** | 6 颗特殊天体按自身相位着色演化（紫矮星显紫色）+ 四类筛选 |
| **移动端适配** | 窄屏参数面板改底部抽屉、顶栏换行、在线提示条避让抽屉、教程触控目标加大 |
| **MP4 录制** | 应用内 `MediaRecorder` 直接写 H.264 MP4，无 WebM 中间文件/转码；不支持时回退 WebM |
| **元素比例** | 金属丰度 Z 滑块，贯穿主序寿命/温度/星风物理 |
| **二三体预设** | 从 10 个增至 18 个，含 Butterfly I、欧拉共线、双星椭圆等 |
| **宣传片** | 含使用方法与音效的 MP4，可直接发群 |

## 下载

| 文件 | 位置 | 说明 |
|---|---|---|
| `NBodyStudio-4.1.0-setup.exe`（**推荐**） | Releases / `dist-packages/` | Windows NSIS 安装版，含三定律实验室 + 体验增强（27 张卡） |
| `NBodyStudio-4.0.0-setup.exe`（74 MB） | Releases / `dist-packages/` | v4.0.0 历史安装版（音效/教程/登录/完整演化） |
| `nbody-studio-v5-promo.mp4`（14.6 MB，**发群首选**） | `showcase/` / Releases | 约 83.5 秒 H.264 **含音轨**，含 50 关小游戏、手机端适配、使用方法与音效演示 |
| `NBodyStudio-3.3.0-setup.exe`（74 MB） | `dist-packages/` | v3.3 历史安装版 |
| `NBodyStudio-2.8.0-setup.exe`（73 MB） | Releases / `dist-packages/` | 历史安装版，可选安装目录、创建桌面与开始菜单快捷方式 |
| `NBodyStudio-2.8.0-win-x64-portable.zip`（103 MB） | Releases / `dist-packages/` | Windows 便携绿色版，解压即用、无需安装 |
| `NBodyStudio-3.3.0-linux-x64.tar.gz` | `dist-packages/` | Linux x64 绿色版，解压运行 |
| `nbody-studio-promo.mp4`（约 11 MB） | `showcase/` | v3 旧版宣传片（无音轨），归档保留 |
| `使用说明.txt` | `dist-packages/` | 便携版启动与常见问题 |

公开仓库：`https://github.com/Zhuangzhouu/nbody-studio`（Public，可直接下载）。

> **首次运行提示**：安装包未做代码签名，Windows SmartScreen 可能显示「未知发布者」，
> 点「更多信息」→「仍要运行」即可；绿色版同理。

## 多平台

| 平台 | 工程 | 交付形态 | 构建环境 |
|---|---|---|---|
| Windows | `electron/` | setup.exe + 便携 ZIP（已交付） | Windows |
| Android | `android/` | Capacitor 5 原生工程 | Android Studio / JDK |
| iOS / iPadOS | `ios/App/` | Capacitor 5 原生工程，Info.plist 已配 iPad 横竖屏与多场景分屏 | macOS + Xcode |
| HarmonyOS | `harmony/` | ArkTS WebView 壳工程（phone / tablet / 2in1） | DevEco Studio API 11+ |
| Linux | Electron | 绿色 tar.gz（已交付）；AppImage / deb 配置齐全 | Linux 主机 |

本环境为 Windows，无 macOS/Xcode、HarmonyOS SDK 与 Linux 打包工具链，
因此 iOS/iPadOS/鸿蒙/AppImage/deb 只交付**完整可构建工程**，不提供伪造的 IPA/HAP/AppImage 二进制。
按 [`docs/PLATFORM-BUILD.md`](docs/PLATFORM-BUILD.md) 在对应环境构建即可。
同步资源：`npm run build` → `npx cap sync` / `node tools/sync-harmony.mjs`。

## 核心能力

- **规模**：1 → 2,147,483,647（INT_MAX）。四档引擎自动切换：
  直接求和 ≤2,048 / Barnes-Hut ≤20,000 / 粒子网格 PM ≤2,000,000 / TreePM ≥20,000。
  内置 **512 MB 内存硬闸**（按每体约 123 B 反推上限并自动收敛采样规模），
  避免超大配置触发 `Array buffer allocation failed`。
- **维度**：完整 2D / 3D，每体 `x/y/z`、`vx/vy/vz`、`mass`、`grav`（μ/G）、`radius` 可独立配置。
- **物理**：Verlet / RK4 / Yoshida4 积分器、自适应步长、Plummer 软化、负引力（按 `grav/mass` 口径）、球形碰撞（并合/弹性）。
- **近似引擎**：2D 四叉树 / 3D 八叉树 Barnes-Hut、四极多极展开、3D FFT 粒子网格 PM、TreePM 混合。
- **恒星演化**：O/B/A/F/G/K/M 光谱分类、主序寿命、超新星冲击波冲量、WD/NS/BH 遗骸、事件流。
  **v3.3 新增**：面板顶部默认展开的**恒星生命线时间轴**——完整阶段谱系
  （原恒星/主序/次巨星/RGB/HB/AGB/PNe/RSG/**蓝回圈**/WR/超新星/遗骸，按质量分岔）、
  **OBAFGKM 光谱色带**（真源着色 + 当前型高亮 + 表面温度）、
  **赫罗图轨迹**（蓝回圈为醒目蓝色折返虚线）、时间指针与事件打点；
  以及**单体演化模式**（0.5–60 M☉ 滑块，约 400 步走完整条生命线）。
- **交互**：拖放创建、点击拾取、跟随镜头、**63 项快捷键**、1–10 体专用工作台、触屏手势。
- **多人协作**：WebSocket 房间内共享同一星系，主控抢占、配置/播放/相机中继、
  40 条/秒限流、心跳与指数退避重连；服务端不计算物理。
- **安全防护**：分享 hash 长度闸（16K）、配置文本 12 MB / 导入 24 MB 上限、
  gzip 解压体积与 JSON 深度 64 层防护、250 ms 限流器、30 s Worker 看门狗、单消息 1 MB 上限。
- **工程**：JSON 完整配置（gzip / 流式分块）、URL 分享、MP4 / WebM 录制、
  撤销重做、性能面板、诊断 CSV 导出、**716 项测试（88 个测试文件）**。

## 性能参考

| 规模 | 引擎 | 单步耗时 |
|---|---|---|
| 1 万 | Barnes-Hut | ~8.5 ms |
| 5 万 | PM | ~12 ms |
| 20 万 | PM | ~25 ms |
| 100 万 | PM | ~185 ms |

## 源码与仓库

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 716 项测试（88 个文件）
npm run build      # 类型检查 + 生产构建
npm run collab     # 可选：多人协作中继服务
```

浏览器直接访问请用 `http://localhost:4173/`（`npm run preview`）或开发服务器，
不要用 `file://` 打开 `dist/index.html`——ESM 与 Worker 会被浏览器拦截。

## 已知限制

- PM 对少数点质量不可靠（频谱混叠），平滑分布下精度良好；多极树码为近似，不严格动量守恒。
- WebM 由 MediaRecorder 生成，duration 元数据为占位值，播放不受影响；MP4 版本元数据完整。
- 超新星抛射包层不生成粒子，冲量为对称近似。
- 协作服务端只中继配置与相机，物理仍在各客户端本地积分；不同机器浮点运算可能有细微差异。
- 需浏览器支持 WebGL2、Web Worker 与 `DecompressionStream`（gzip 解压）。
- iOS/iPadOS/鸿蒙及 Linux AppImage/deb 需对应平台 SDK，仓库只提供工程与构建脚本。

## 版本轨迹

| 版本 | 内容 |
|---|---|
| v2.8.0 | Windows 安装包、便携 ZIP、宣传片、Release 发行 |
| v3.0 | 首批 50 轮自主增强（数值/物理/校验/UI/防护） |
| v3.1 | 第二批（统计、几何、诊断、信息卡） |
| v3.2 | 第三批（数值工具、物理公式、完整性、CSV/事件过滤） |
| v3.3.0 | 第四批（字符串/数组/配置/UI）、多平台适配、发布说明与文档同步 |
| v3.3.0 · 第五批 | 4 处真实边界缺陷修复 + 26 项回归测试；v3.3.0 安装包对齐；一致性脚本、故障排查、贡献指南 |
| v3.3.0 · 可见功能 | 完整阶段谱系（含蓝回圈）+ OBAFGKM 光谱色带 + HR 轨迹 + 单体演化 + 三体预设；16 项浏览器验收全过 |
| v3.3.0 · 元素与假想星 | 金属丰度 Z 滑块（贯穿物理层星风）；特殊/假想天体（紫矮星等 6 种）；修复遗骸误标 M 型、色带随相位跳变 bug；22 项浏览器验收全过 |
| v3.3.0 · 光谱可选 | 修复 F 型无法选中（步长 0.5 跳过 1.04–1.4 区间）→ 改 0.01 + 色带一键跳代表质量 |
| v3.3.0 · M 型红矮星 | M 型改显式指定通道（auto 归褐矮星）：代表质量 0.3、滑块下限 0.1、永驻主序；OBAFGKM 七格全可选；28 项浏览器验收全过 |
| v3.3.0 · 假想星演化 | 6 颗特殊/假想星改为多相位演化 + 四类筛选（矮星/简并/致密/奇异），点击以代理质量真正载入模拟；新增 6 个二体/三体预设（共 18 个）；37 项浏览器验收全过 |
| v3.3.0 · bug 修复 | Butterfly I 步长 0.002→0.0005（原会飞散）；假想星相位事件打点 + 物理时间映射；切回真实星清除高亮；Z 变化重算代理寿命；39 项浏览器验收全过 |
| v3.3.0 · 演化可见 | 修复单体/假想星演化时颜色大小不变：自动切恒星光谱配色（渲染层只读 starTypes），同步下拉框并推送 view；40 项浏览器验收全过 |
| v3.3.0 · 登录与假想色 | 开发者登录（admin/adminpassword，本地 scrypt+HMAC 服务）+ 解锁控制台；假想星按自身相位着色（紫矮星紫色）；9 项登录浏览器验收 + 3 项认证服务测试；716 项测试 |
