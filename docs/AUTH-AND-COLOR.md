# 开发者认证与恒星着色方案

本文说明两套机制：**本地开发者认证**（登录 + 额外控制权）与**恒星/假想星着色**（颜色随演化变化）。
两者都在 v3.3 引入，代码位置集中在 `server/auth.mjs`、`src/net/auth.ts`、`src/ui/login-panel.ts`
与 `src/render/palette.ts`、`src/ui/evolution-timeline.ts`、`src/ui/app.ts`。

> **GitHub Pages 在线版**：认证服务绑定 `127.0.0.1:3101`，协作服务绑定 `127.0.0.1:3001`；
> HTTPS 页面访问本地 HTTP 会被浏览器按 Mixed Content 拦截。因此在线版由
> `src/ui/static-notice.ts` 禁用登录与协作入口并显示说明；要验证本文的流程，请用
> `npm run dev` 在本地打开（或运行桌面版）并先启动 `npm run auth`。

---

## 一、为什么是本地认证，而不是云端

用户要求固定管理员账号 `admin / adminpassword`。云端 Auth 面向的是终端用户注册登录
（OAuth / 手机 / 邮箱），不提供"固定管理员账号"；而本项目已有自建 Node 服务
（`server/collab.mjs`），按云服务规范「已有自建服务时不重复开通云端」，
因此认证在本地服务上实现。

> **定位**：仅供本机开发使用的轻量认证，不是公网生产级登录系统。
> 服务默认只绑 `127.0.0.1`，不监听局域网。

---

## 二、认证服务

### 2.1 启动

```bash
npm run auth        # = node server/auth.mjs
```

默认监听 `http://127.0.0.1:3101`。启动后终端会打印地址与初始账户提示。

| 环境变量 | 默认值 | 用途 |
|---|---|---|
| `AUTH_PORT` | `3101` | 端口 |
| `AUTH_HOST` | `127.0.0.1` | 绑定地址；改成 `0.0.0.0` 会让局域网可访问，明文 HTTP 下有风险 |
| `ADMIN_PASSWORD_HASH` | 内置 admin 哈希 | 覆盖密码哈希（scrypt，salt `nbody-admin-v1`，32 字节，hex） |
| `AUTH_SECRET` | `nbody-studio-dev-only-change-me` | token 的 HMAC 密钥；部署时务必覆盖 |

初始账户：

```
name = admin
password = adminpassword
role = developer
```

生成自己的密码哈希：

```bash
node -e "const c=require('crypto');console.log(c.scryptSync('你的密码','nbody-admin-v1',32).toString('hex'))"
```

### 2.2 API 契约

| 方法 | 路径 | 请求 | 成功响应 |
|---|---|---|---|
| `GET` | `/health` | — | `{ ok: true }` |
| `POST` | `/api/login` | `{ name, password }` | `{ ok, token, role, expiresAt }` |
| `GET` | `/api/verify` | Header `Authorization: Bearer <token>` | `{ ok, name, role, exp }` |
| `POST` | `/api/logout` | Header `Authorization: Bearer <token>` | `{ ok }` |

失败返回 `{ ok: false, error: "..." }`，HTTP 401/400/404。
`OPTIONS` 用于跨域预检，返回 204。

### 2.3 安全设计

| 项 | 实现 |
|---|---|
| 密码存储 | scrypt（`N` 默认参数，salt `nbody-admin-v1`，32 字节）；服务端**不保存明文** |
| 密码比较 | `crypto.timingSafeEqual`，恒定时间，防时序侧信道枚举 |
| Token | `base64url(payload).base64url(HMAC-SHA256)`，无状态、不落库 |
| Token 有效期 | 12 小时（payload 内 `exp`，校验时检查） |
| Token 校验 | HMAC 用 `timingSafeEqual` 比较，长度不等直接拒绝 |
| 请求体限制 | 超过 4096 字节直接断开 |
| 绑定地址 | 默认 `127.0.0.1`，避免局域网明文暴露 |

**已知限制**（本地开发可接受，公网不可直接沿用）：

- HTTP 明文传输；如需远程访问应放在 TLS 反向代理后。
- 无状态 token 无法服务端吊销；登出只是客户端删除，token 在过期前仍有效。
- 账户写死在代码里（`ACCOUNTS` 数组），没有注册/改密接口。
- 默认 `AUTH_SECRET` 是开发占位值，部署必须改。

### 2.4 前端接入

- `src/net/auth.ts` — `AuthClient`
  - `defaultAuthUrl()`：优先读 URL 参数 `?auth=`，否则 `http://<host>:3101`
  - `login(name, password)` / `verify()` / `logout()`
  - token 存 `sessionStorage`（键 `nbody.auth.session`），关闭标签页即失效
  - `isDeveloper`：role === `developer`
  - 服务未启动时返回明确错误：`认证服务不可用：...`
- `src/ui/login-panel.ts` — `LoginPanel`
  - 顶栏徽标按钮 `#btn-login`（未登录显示"开发者登录"，登录后显示 `✓ admin`）
  - 弹窗 `#login-overlay`，输入框 `#login-name`（预填 admin）、`#login-password`、
    错误提示 `#login-error`、提交 `#login-submit`
  - Enter 提交、Esc 关闭、点遮罩关闭

### 2.5 开发者控制权

登录成功后 `App.onAuthChanged()` 在参数面板追加 `#dev-section`「⚙ 开发者控制台」：

| 控件 | 作用 |
|---|---|
| 账户信息行 | 显示账户名、角色、会话到期时间 |
| `#dev-unlock-sampling` | 把 `physics.sampling` 设为 `never`，解除采样上限（**内存风险自负**） |
| 「恢复 auto 采样」 | 切回 `auto` |

登出后该分区自动移除。

---

## 三、恒星与假想星着色

### 3.1 颜色真源

`src/core/stellar.ts` 是唯一真源：

- `SPECTRAL_TABLE`：O/B/A/F/G/K 的质量带、温度、颜色（M 型不参与 auto 推导，
  0.013–0.45 M☉ 归褐矮星；M 需显式指定）
- `STELLAR_COLORS`：15 类运行时类型（光谱型 + 相位 + 遗骸）的十六进制色

`src/render/palette.ts` 据此生成 `STELLAR_COLOR_LUT`（`Float32Array`，索引即 `starTypeCode`），
上传给着色器 uniform `uStarColors`。

### 3.2 为什么必须开「恒星光谱」模式

着色器逻辑（`renderer.ts` 的 `POINT_FS`）：

```
uStellar == 1 → 从 uStarColors[code] 取色
uStellar == 0 → 按速度/质量/距离渐变取色
```

同时 `starSizeMul()`（红巨星 ×6、红超巨星 ×14、WR ×3、褐矮星 ×0.8）
**只在 stellar 模式生效**。

默认 `colorMode` 是 `speed`，所以演化时 `starTypes` 在变、画面却纹丝不动。
修复方式：单体/假想星启动时强制切到 `stellar`，同步下拉框并调用 `client.setView()`。
`singleStarConfig()` 自身也带 `colorMode:'stellar'`。

### 3.3 假想星按自身相位着色

假想星用**代理质量 + `type:'auto'`**进入物理演化状态机
（如紫矮星代理 0.9 M☉、磁星代理 18 M☉），因此物理内核算出的 `starType` 是真实光谱型。
若要显示假想星自己的相位色（紫矮星=紫），需要覆盖渲染色：

| 文件 | 机制 |
|---|---|
| `palette.ts` | `setColorOverride(code, hex)` / `clearColorOverride(code)` / `clearAllColorOverrides()`，只改 LUT，缓存默认色以便恢复 |
| `app.ts` 主循环 | 假想星模式下取 `snapshot.starTypes[0]` 的 code，把 `timeline.currentPhaseColor` 注入该槽位 |
| `evolution-timeline.ts` | `currentPhaseColor` 返回当前相位的代表色；假想星相位表在 `special-stars.ts` |
| `document.body.dataset.starColor` | 暴露当前渲染色，便于 UI 状态检查与浏览器验收 |

**关键**：覆盖只改颜色表，**不改 `STAR_TYPE_CODES`、不改物理状态机**，
所以 G/H/J 组既有演化口径完全不受影响。

切换假想星、切回真实恒星、点「开始单体演化」时都会 `clearAllColorOverrides()`，
避免上一颗星的相位色残留；同时清除 `dataset.starColor`。

### 3.4 假想星相位与代理质量

`src/core/special-stars.ts` 定义 6 颗特殊/假想天体，每颗有：

- `phases[]`：`label / code / color / tempK / luminosity / frac / event / proxy`
- `totalMyr`：假想生命线总时长
- `proxyMass`：进入物理内核的代理质量

分类：`dwarf`（矮星）、`degenerate`（简并星）、`compact`（致密星）、`exotic`（奇异星）。

时间尺度映射：假想总时长与代理质量真实寿命不同，
`EvolutionTimeline.setModel(model, proxyTotalMyr, events)` 计算 `timeScale = totalMyr / proxyTotalMyr`，
把物理时钟映射到假想时间轴；相位事件通过 `specialStarEvents()` 注入时间轴打点。

---

## 四、验收

### 4.1 自动化

```bash
npm test                              # 531 项测试，含 3 项认证服务真启动集成测试
node tools/verify-auth.mjs            # 9 项浏览器验收（登录 + 假想星着色）
node tools/verify-evolution-ui.mjs    # 40 项演化/预设验收
npm run build                         # 类型检查 + 生产构建
node tools/check-consistency.mjs      # 版本/测试数/快捷键数一致性
```

认证集成测试（`tests/auth-server.test.ts`）会真启动服务在 3199 端口，
验证错误密码拒绝、正确登录返回 developer token、篡改/缺失 token 拒绝。

### 4.2 手工验收

```bash
npm run auth                          # 终端 A
npm run dev                           # 终端 B，打开 http://localhost:5173（端口由 Vite 决定，若被占用自动顺延）
```

1. 点顶栏「开发者登录」，输入 `admin / adminpassword` → 徽标变 `✓ admin`，面板出现开发者控制台。
2. 输错密码 → 弹窗内显示「账户或密码错误」。
3. 点「▶ 开始单体演化」（质量 15）→ 颜色模式自动变「恒星光谱」，
   恒星从蓝色 B 型 → 橙红超巨星（放大）→ 中子星。
4. 点「紫矮星」芯片 → 画布天体变紫，`document.body.dataset.starColor === '#c084fc'`。
5. 拖质量滑块回到真实恒星 → 紫色消失，假想星高亮清除。

---

## 五、限制与注意事项

- 认证服务不是公网方案；不要直接把 `AUTH_HOST` 改成 `0.0.0.0` 暴露在明文 HTTP 下。
- 假想星显示的是**自己的相位色**，但物理演化走的是**代理质量的真实路径**；
  两条时间线通过 `timeScale` 对齐，物理事件文案仍来自真实演化（如超新星）。
- 解除采样上限非常危险，超大配置会触发内存保护或 OOM，仅在明确需要时使用。
- 颜色覆盖是渲染层临时状态，页面刷新后恢复默认。
