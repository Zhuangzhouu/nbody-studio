# 故障排查

按现象索引。所有条目均来自实际踩坑记录。

## 启动与运行

### `file://` 打开 `dist/index.html` 一片空白

ESM 模块与 Web Worker 会被浏览器同源策略拦截。请用 HTTP 服务：

```bash
npm run dev        # http://localhost:5173
npm run preview    # http://localhost:4173（生产构建）
```

### `无法启动模拟内核 / Array buffer allocation failed`

配置的天体数超过内存预算。v3.3 起 `scale-policy.ts` 设置了 **512 MB 硬闸**
（按每体约 123 B 反推上限并自动收敛采样规模）。若仍触发：

1. 降低 `init.count`；
2. 把 `physics.sampling` 设为 `auto`；
3. 使用 `maxSimulated` 限制实际参与计算的天体数；
4. 检查是否从旧版配置导入了极大的 `pmGrid`。

### 浏览器要求

需要 WebGL2、Web Worker 与 `DecompressionStream`（分享链接 gzip 解压）。
老旧浏览器缺少任一能力时，分别表现为黑屏、核无法启动、分享链接失效。

## 安装与平台

### Windows SmartScreen「未知发布者」

安装包未做代码签名（EV 证书成本较高）。点「更多信息」→「仍要运行」即可。
不要从非仓库来源下载来路不明的 exe。

### 移动端 / WebView 中 Worker 不可用

多数定制 ROM 保留 Worker；极少数禁用。可在 `PhysicsClient` 中降级到主线程
（需改代码，仅建议 ≤1 万体）。

### iOS/iPadOS 与 HarmonyOS 没有现成安装包

iOS 签名编译强制依赖 macOS + Xcode；HarmonyOS 需要 DevEco Studio。
仓库提供的是完整原生工程，按 [`PLATFORM-BUILD.md`](PLATFORM-BUILD.md) 在对应环境构建。
Linux AppImage/deb 同理（需 Linux 主机与 `fpm`）。

## 协作与网络

### 连不上协作房间

```bash
npm run collab     # 默认 3001 端口
```

客户端地址需与服务端一致；检查防火墙是否放行 WebSocket。
断线会自动按指数退避重连。

### 协作时两边看到的结果不同

服务端只中继配置、播放状态与相机，**不计算物理**；各客户端本地积分。
不同 CPU 的浮点顺序可能有细微差异，属预期行为。

## 配置与数据

### 导入 JSON 报「配置文本过大」

安全闸：配置文本 12 MB、导入文件 24 MB、分享 hash 16 KB、JSON 深度 64 层、
gzip 解压后体积上限。请拆分文件或减少天体数。

### 分享链接打不开

链接仅保留 base64url 编码的 gzip 配置；若手动编辑过 hash 中的字符，
校验会失败并在控制台输出 `[nbody guard]` 原因。

## 录制

### WebM 时长显示 Infinity / 无法拖动

MediaRecorder 写入的 duration 元数据为占位值，播放不受影响。
要精确元数据，可在有 ffmpeg 的环境执行 `ffmpeg -i in.webm -c copy out.webm`。
发群推荐直接使用 `showcase/nbody-studio-promo.mp4`（元数据完整）。
