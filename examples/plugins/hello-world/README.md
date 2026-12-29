# Hello World 插件

最小插件示例，展示 `registerPlugin` 生命周期与 `ctx.notify`、`ctx.getConfig`、`ctx.saveConfig`、`ctx.saveState`、`ctx.loadState` 受控 API。

打包为 `.nbs-plugin`：将本目录的 `manifest.json`、`plugin.mjs`、`README.md` 与自动生成的 `permissions.json`、`checksum.json` 写入 ZIP STORE 包。
