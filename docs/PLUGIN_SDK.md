# 插件 SDK 文档（v1.0.0）

## 1. 总览

插件在独立 Web Worker 沙箱中执行，主线程与核心物理对象通过 `postMessage` 受控通信。插件代码不能访问 DOM 根节点、主线程全局变量、核心物理对象、任意网络与文件系统；所有能力通过 `registerPlugin` 暴露的生命周期钩子与 `ctx` API 完成。

- 入口：`src/plugins/types.ts`、`permissions.ts`、`sandbox.ts`、`package.ts`、`manager.ts`
- 管理 UI：模块启动器「插件 SDK」→ `src/ui/plugins-panel.ts`
- 示例：`examples/plugins/hello-world`、`custom-panel`、`custom-analyzer`、`custom-solver`

## 2. 插件清单（manifest.json）

```json
{
  "id": "hello-world",
  "name": "Hello World 插件",
  "version": "1.0.0",
  "author": "N-Body Studio",
  "description": "最小示例",
  "apiVersion": "1.0.0",
  "appVersion": ">=4.1.0 <5.0.0",
  "entry": "plugin.mjs",
  "capabilities": ["event-listener"],
  "permissions": ["core:read"],
  "dependencies": []
}
```

字段约束：`id` 为 2..64 位小写字母/数字/点/下划线/连字符；`version` 必须 `x.y.z`；`entry` 为包内相对 `.js`/`.mjs` 路径，禁止 `..` 与绝对路径；必须声明 `core:read`。

## 3. API 与生命周期

```js
registerPlugin({
  activate(ctx) { /* 启用 */ },
  deactivate(ctx) { /* 停用 */ },
  onEvent(payload, ctx) { /* 宿主事件 */ },
});
```

`ctx` 受控 API：

| 方法 | 说明 |
|---|---|
| `getProject()` / `getScene()` / `getRunState()` / `getSelectedBody()` | 只读快照 |
| `getConfig()` / `saveConfig(obj)` | 插件配置（≤100KB JSON 对象） |
| `loadState()` / `saveState(obj)` | 插件持久化状态 |
| `notify(message, level)` | 通知，`level` 为 `info`/`warn`/`error` |
| `hasPermission(permission)` | 权限查询 |
| `register(kind, name, spec?)` | 受控能力注册 |

`register` 支持的 `kind`：`panel`、`menu`、`shortcut`、`analyzer`、`chart`、`importer`、`exporter`、`solver`、`force-model`、`body-type`、`toolbar`、`listener`。每种类型对应必需的权限，权限不足时拒绝并记录错误日志。

## 3.1 受控物理内核桥接（v4.2.1）

插件可在沙箱内向 `ctx.register` 传入纯数据 `spec`，经宿主校验后受控注入主物理 Worker，**不直接修改核心物理对象**：

```js
ctx.register('force-model', 'inverse-power-2.6', {
  kernel: 'inverse-power', exponent: 2.6, maxBodies: 64,
});
ctx.register('solver', 'rk4-override', { integrator: 'rk4' });
```

- `force-model` 的 `kernel` 支持 `newton`、`inverse-power`（`exponent` 0.5–6）、`harmonic`（`strength` ±100）、`custom`（`expression`）。
- `custom` 表达式仅允许变量 `dx, dy, dz, r2, eps2, G, gmj, pi`、函数 `sqrt/abs/exp/pow/min/max` 与 `+ - * / ^ ()`；由词法/语法解析器求值，不使用 `eval`/`Function`，长度 ≤240 字符、节点 ≤96。
- `maxBodies` 上限 256（默认 64）；超过该规模或出现非有限系数时自动回退内置 `DirectSolver`，保证数值稳定。
- 在「插件 SDK → 物理内核」页勾选启用后才注入；停用插件或关闭开关即恢复内置内核，重建世界后注入保持生效。示例见 `examples/plugins/custom-solver`。

## 4. 权限与沙箱

权限列表见 `PLUGIN_PERMISSIONS`：`core:read`、`config:read`、`config:write`、`ui:panel`、`ui:menu`、`ui:shortcut`、`analysis:register`、`data:import-export`、`network`、`filesystem`、`high-risk`。

其中 `network`、`filesystem`、`high-risk` 为高风险权限，安装时默认不授予，必须在插件管理 UI 中由用户显式勾选同意；启用前强制检查，未授权则明确报错。

沙箱 Worker 启动时将 `window`、`document`、`fetch`、`XMLHttpRequest`、`WebSocket`、`localStorage`、`indexedDB`、`importScripts`、`Worker`、`navigator`、`location` 等全局置为不可写 `undefined`；不使用 `eval`/`Function`，兼容严格 CSP（`worker-src 'self' blob:`）。每次调用有超时（默认 2000ms），超时或异常即终止 Worker 并隔离该插件，不影响主程序与其他插件。

## 5. 插件包格式 `.nbs-plugin`

零依赖 ZIP STORE，必须包含：

- `manifest.json`
- `<entry>`（`plugin.js` 或 `plugin.mjs`）
- `README.md`
- `permissions.json`（与清单权限声明必须一致）
- `checksum.json`（逐文件 SHA-256）
- `signature` 可选（可通过 `readPluginPackage(data, verifySignature)` 校验）

`createPluginPackage()` 生成包；`readPluginPackage()` 校验路径穿越、清单、必需文件、逐文件哈希与权限一致性。任何损坏均抛出带文件名的明确错误。

## 6. 管理 UI

「插件 SDK」入口包含：

- 已安装插件列表（状态：installed / active / disabled / error）
- 详情：版本、作者、描述、能力、兼容性、权限、已注册能力、配置
- 启用 / 停用 / 卸载 / 导出配置 / 导出插件包
- 高风险权限显式授权勾选
- 安装本地 `.nbs-plugin` 包或粘贴清单与源码
- 插件日志查看与导出

## 7. 测试与手动验证

单元测试：`tests/plugins.test.ts`（清单校验、版本范围、依赖与权限、包往返与篡改检测、生命周期、崩溃隔离、沙箱源码、示例清单、UI 入口）。

手动验证步骤：

1. 打开「插件 SDK」→「安装插件」→ 选择 `examples/plugins/hello-world` 打包后的 `.nbs-plugin`。
2. 在列表点击「启用」，确认通知「Hello World 已激活」。
3. 勾选高风险权限后启用声明 `network` 的插件；撤销授权后再次启用应明确报错。
4. 触发一次演化事件，确认 `onEvent` 钩子收到通知。
5. 点击「停用」「卸载」，并导出日志核对记录。
