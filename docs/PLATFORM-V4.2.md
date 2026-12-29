# 科研平台 7 大功能总览（v4.2 增量）

本增量不改动现有 27 张模块卡、配置格式与既有测试；通过 `EXTRA_LAUNCH_MODULES` 新增 7 个平台级入口，全部惰性加载。主物理 Worker 在保持既有消息向后兼容的前提下新增可选 `plugin-kernel` 桥接。全量测试 716 项。

## 功能、入口与主要文件

| 功能 | 入口 | 主要文件 | 测试 |
|---|---|---|---|
| 一、科研工作区与可复现运行 | 科研工作区 | `src/workspace/{hash,zip,manifest,repro,project}.ts`、`src/ui/workspace-panel.ts` | `tests/workspace.test.ts` |
| 二、批量实验引擎 | 批量实验 | `src/batch/{design,stop,metrics,runner,batch.worker,pool}.ts`、`src/ui/batch-panel.ts` | `tests/batch.test.ts` |
| 三、分析工作室 | 分析工作室 | `src/analytics/{series,events,charts,export}.ts`、`src/ui/analytics-panel.ts` | `tests/analytics.test.ts` |
| 四、多人协作 2.0 | 多人协作 2.0 | `server/collab2-core.mjs`、`server/collab2.mjs`、`src/net/collab2.ts`、`src/ui/collab2-panel.ts` | `tests/collab2.test.ts` |
| 五、场景发布、社区画廊与可嵌入实验 | 社区画廊 | `src/gallery/{types,validate,store,client}.ts`、`src/embed/{host,client,bootstrap}.ts`、`server/gallery.mjs`、`src/ui/gallery-panel.ts` | `tests/gallery.test.ts` |
| 六、插件 SDK | 插件 SDK | `src/plugins/{types,permissions,sandbox,package,manager}.ts`、`src/ui/plugins-panel.ts`、`examples/plugins/` | `tests/plugins.test.ts` |
| 七、本地项目数据库与桌面版工作台 | 桌面版工作台 | `server/db-engine.mjs`、`server/db-service.mjs`、`src/db/{core,browser,client,desktop}.ts`、`src/ui/workbench-panel.ts`、`electron/{main,preload}.cjs` | `tests/db.test.ts` |

## 本地服务

| 服务 | 命令 | 端口 | 说明 |
|---|---|---|---|
| 协作 2.0 | `node server/collab2.mjs` | 3002 | 权威房间、操作日志哈希链、状态校验、检查点；与原 `server/collab.mjs`（3001）并存 |
| 社区画廊 | `node server/gallery.mjs` | 3201 | 本地 REST API，仅显式发布才写入；不经授权不上传用户项目 |
| 项目数据库 | `node server/db-service.mjs` | 3301 | Node 22+ `node:sqlite`，索引/缓存/备份；可用 `--storage=json` 显式降级 |
| 同源网关 | `node server/gateway.mjs` | 3400 | 单端口聚合主应用与全部后端（含 WebSocket 升级），HTML 注入网关标记使客户端自动切到 `/api/*` 同源路径 |

`node tools/launcher.mjs` 可一键启动上述全部服务（含认证 3101 与旧协作 3001）。内网穿透时运行 `node tools/tunnel.mjs --port 3400` 即可让公网单端口同时访问主应用与协作/画廊/数据库/认证，避免 HTTPS 页面访问本机 HTTP 端口被 Mixed Content 拦截。显式 `?relay=` / `?relay2=` / `?galleryApi=` / `?dbApi=` / `?auth=` 参数优先级高于网关探测。

离线时科研工作区、批量实验、分析工作室、插件 SDK 与画廊 LocalStorage 模式均可直接使用；协作 2.0、画廊 REST API 与 SQLite 索引服务需要对应本地服务启动。

## 数据与安全边界

- 项目文件 `.nbs-project` 为唯一真源；数据库、画廊与协作检查点均不作为唯一存储。
- 所有外部 JSON、ZIP、插件包、Manifest 和 HTTP 请求均经结构、版本与哈希校验；损坏时明确报错。
- 插件运行于 Blob Worker 沙箱，禁用危险全局、禁止 `eval`/`Function`，高风险权限须用户显式授权，超时/崩溃即隔离。
- 插件物理内核经 `force-model` / `solver` 声明式 `spec` 受控注入主物理 Worker：白名单表达式解析、规模上限 256 体、非有限值保护，超限时自动回退内置求解器（详见 `docs/PLUGIN_SDK.md`）。
- 嵌入 iframe 使用 `nbody-embed/v1` postMessage 协议，来源白名单与操作允许列表双重校验。
- 协作服务端不计算物理；状态哈希由客户端与权威状态比对，冲突时下发权威检查点并重新同步。

## 详细文档

- `docs/PLUGIN_SDK.md`：插件清单、API、权限、沙箱、包格式与示例
- `docs/DATABASE.md`：数据库迁移、事务、备份恢复、Electron 与浏览器存储

## 手动验收顺序

1. 科研工作区：新建项目 → 保存版本 → 运行并复现 → 导出 `.nbs-project` → 导入并校验哈希。
2. 批量实验：设定参数扫描 + 停止条件 → 运行 Worker Pool → 排序/筛选/导出 CSV 与报告。
3. 分析工作室：查看能量/轨迹/事件 → 点击曲线联动画布 → 导出 SVG/PNG/PDF/脚本。
4. 协作 2.0：启动 `server/collab2.mjs` → 双窗口加入同一房间 → 验证角色权限、检查点、状态哈希冲突恢复。
5. 社区画廊：发布场景 → 审核/收藏/Fork → 生成嵌入代码并验证父页面事件。
6. 插件 SDK：安装示例插件包 → 授权高风险权限 → 启用/停用/卸载并查看日志；在「物理内核」页启用 `custom-solver` 的幂指数 2.6 力核，观察 Worker 状态与模拟推进，关闭后恢复内置内核。
7. 桌面版工作台：启动 `server/db-service.mjs` → 验证索引/分页/备份/一致性检查；Electron 下验证原生打开/保存与退出确认。
8. 同源网关：启动 `node server/gateway.mjs` → 打开 `http://localhost:3400/` → 验证 `/api/collab2/health`、`/api/gallery/health`、`/api/db/api/status`、`/api/auth/health` 均返回 200 且 WebSocket 可升级；配合 `node tools/tunnel.mjs --port 3400` 可在单公网地址使用全部服务。
