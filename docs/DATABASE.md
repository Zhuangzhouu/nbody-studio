# 本地项目数据库与桌面版工作台

## 1. 存储原则

- **项目文件（`.nbs-project`）是唯一真源**；数据库仅保存索引、分页结果缓存与备份元信息。
- 数据库损坏、清空或重建时，项目文件仍可独立打开；提供「重建索引」与「文件一致性检查」。
- 浏览器版使用 IndexedDB；桌面版使用 Node 22+ 的 `node:sqlite`（SQLite WAL 模式），Electron 28 内置 Node 18 无 `node:sqlite`，因此由主进程启动独立系统 Node 数据库服务。

## 2. 启动本地 SQLite 服务

```bash
node server/db-service.mjs --port 3301 --db .tools/db
# 若运行环境无 node:sqlite，可显式使用原子 JSON 文件存储：
node server/db-service.mjs --port 3301 --storage json --db .tools/db
```

服务仅监听 `127.0.0.1`，默认端口 3301；可通过 URL 参数 `?dbApi=http://127.0.0.1:3301` 覆盖地址。服务不执行物理计算，不上传项目内容。

## 3. 数据库结构（schema v3）

- `projects`：项目 ID、名称、作者、描述、标签、收藏、锁定、垃圾箱、归档、版本数、运行数、最后运行哈希、文件路径、文件哈希、大小、预览摘要。
- `results`：按 `projectId`/`kind` 分页的结果缓存块（`run`、`batch`、`analysis`、`collab`、`gallery`、`plugin`）。
- `backups`：备份记录（ID、时间、标签、状态 SHA-256、大小）。
- `meta`：创建时间、更新时间、最后备份时间。

SQLite 使用 `kv` 表（`state`、`journal`）与 `backups` 表，并启用 `PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL`。

## 4. 事务与崩溃恢复

每次写入先写 `journal` 快照，再写最终状态，最后清除日志。进程在写入期间异常退出时，下次 `init()` 自动检测完整日志并恢复；若日志损坏则明确报错，提示从备份恢复或重建索引。事务前进行完整性与外键校验，任一项失败即回滚并抛错。

## 5. 迁移

`migrateState()` 按版本逐级升级：v1 → v2 补齐收藏/锁定/垃圾箱/归档/标签；v2 → v3 补齐备份、元信息与结果摘要。未来版本直接拒绝并提示升级程序。迁移后运行 `checkIntegrity()`，不通过则报错。

## 6. 工作台 UI

模块启动器「桌面版工作台」入口（`src/ui/workbench-panel.ts`）：

- 项目卡片、搜索、标签筛选、收藏、最近更新、分页
- 打开 / 收藏 / 锁定 / 归档 / 标签管理 / 移入垃圾箱 / 恢复 / 清空垃圾箱
- 运行结果按类型分页加载
- 存储与数据库状态、完整性与文件一致性检查
- 立即备份、备份恢复、数据库快照导出/导入、诊断报告导出、重建索引

数据源优先连接本地 SQLite 服务；不可用时明确告警并降级至 IndexedDB；IndexedDB 亦不可用时仅使用临时内存索引并明确提示。

## 7. Electron 原生能力

`electron/main.cjs` + `electron/preload.cjs`（`contextIsolation: true`、`nodeIntegration: false`）：

- 原生打开 / 保存 / 另存为 `.nbs-project`（`desktop:openProject` / `saveProject` / `saveProjectAs`）
- 拖放文件打开、最近文件（最多 20 项）、窗口尺寸与位置恢复
- 退出确认与未保存提示（保存并退出 / 直接退出 / 取消）
- 自动备份项目文件至 `userData/backups/`
- 本地日志 `userData/logs/desktop.log` 与渲染/子进程崩溃记录
- 启动独立 Node 22+ 数据库服务；不可用时在「数据 → 数据库服务状态」明确显示原因

## 8. 验证

单元测试：`tests/db.test.ts`（10 项），覆盖 SHA-256、迁移、事务回滚、崩溃恢复、分页、锁定、垃圾箱、结果外键、备份哈希、一致性、SQLite REST 端到端、Electron IPC 配置、桌面导出往返与工作台 UI。

手动验证步骤：

1. 运行 `node server/db-service.mjs --port 3301`，打开「桌面版工作台」确认状态为「本地 SQLite 服务」。
2. 在「科研工作区」创建项目并导出 `.nbs-project`，将其放入受管目录后记录文件哈希；在工作台执行「一致性检查」。
3. 修改文件哈希后再次检查，应明确提示不一致；执行「立即备份」并「恢复此备份」验证状态回滚。
4. Electron 中使用「文件 → 打开项目」、拖放文件、`Ctrl+S` 保存与退出确认流程，核对 `userData/logs/desktop.log`。
