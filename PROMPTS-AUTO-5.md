# N-Body Studio 自主提示词集 · 第五批（100 轮）

> 状态：第 1–6 批已完成（2026-11-28）；第 7–10 批推进中。
> 执行说明：审读发现第 1–5 批的多数边界行为已被既有测试覆盖，
> 照字面补测属于凑数，故改为修复审读中发现的 4 处真实缺陷
> （`chunk(NaN)` / `formatSigned(digits<0)` / `truncateMiddle(负数)` / `groupBy("__proto__")`）
> 并新增 `tests/edge-batch5.test.ts` 共 16 项回归测试。

## 生成依据与前四批的区别

扫描 55 源文件 / 30 测试文件 / 255 项测试 / 14 个工具脚本 / 5 个平台工程。
前四批已经补齐了大量通用小工具函数；**本批不再造新的凑数工具**，
100 条全部指向真实短板：边界与异常路径、文档与代码一致性、打包交付、
协作协议健壮性、安全闸极限值、UI 空数据行为、最终验证与发布核对。

执行口径：每 10 条为一批，完成一批 → 验证 → 发布一次。

---

## 第 1 批 · 数值工具边界（1–10）

1. `mathx.range` 增空数组返回 `[]` 的单测。
2. `mathx.clamp` 增 `min > max` 时抛错的单测。
3. `mathx.lerp` 增 `t` 越界与 `NaN` 输入的单测。
4. `mathx.inverseLerp` 增 `a === b` 除零保护的单测。
5. `mathx.rms` 增含 `NaN` / `Infinity` 输入行为的单测。
6. `mathx.product` 增空数组返回 1 的单测。
7. `mathx.chunk` 增 `size <= 0` 抛错的单测。
8. `mathx.zip` 增不等长数组按最短截断的单测。
9. `mathx.unique` 增 `NaN` 去重语义的单测。
10. `mathx.smoothstep` 增边界 0/1 与单调性的单测。

## 第 2 批 · 字符串与格式化边界（11–20）

11. `truncate` 增 `max < 0` 行为的单测。
12. `padZero` 增 `width < digits` 不截断的单测。
13. `formatSI` 增负数与 0 的单测。
14. `formatSigned` 增 `digits < 0` 保护的单测。
15. `formatClock` 增负数与超过一天的单测。
16. `splitLines` 增空串与超长不可断单词的单测。
17. `escapeHtml` 增 `& < > " '` 全覆盖的单测。
18. `unescapeHtml` 增非法实体原样保留的单测。
19. `camelToLabel` 增全大写缩写（URL/ID）的单测。
20. `truncateMiddle` 增 `head + tail > max` 的单测。

## 第 3 批 · 数组与集合边界（21–30）

21. `first` 增 `pred` 全 false 返回 `undefined` 的单测。
22. `last` 增空数组的单测。
23. `take` / `drop` 增 `n < 0` 与 `n > length` 的单测。
24. `flatten` 增多层嵌套只展平一层的单测。
25. `groupBy` 增 `keyFn` 返回 `undefined` 的单测。
26. `partition` 增空数组的单测。
27. `shuffle` 增空数组与同种子确定性的单测。
28. `sample` 增 `n > length` 与 `n < 0` 的单测。
29. `rotateArray` 增 `k > length` 与 `k < 0` 的单测。
30. `counts` 增 `Symbol` 键与空数组的单测。

## 第 4 批 · 物理公式边界（31–40）

31. `orbitalPeriod` 增质量 ≤ 0 保护的单测。
32. `escapeVelocity` 增 `r <= 0` 保护的单测。
33. `schwarzschildRadius` 增 `M = 0` 的单测。
34. 维里定理计算增 `E = 0` 的单测。
35. `bindingEnergy` 增 `m1 / m2 = 0` 的单测。
36. `eggleton` 增 `q = 0` 与 `q → ∞` 的单测。
37. `keplerSolver` 增 `e >= 1` 不收敛时的单测。
38. `freeFallTime` 增 `rho <= 0` 的单测。
39. `hillSphere` 增 `M / m = 0` 的单测。
40. Plummer 软化增 `eps = 0` 奇点行为的单测。

## 第 5 批 · 配置校验收紧（41–50）

41. `validate` 增 `init.count = 0` 边界单测。
42. `validate` 增 `dt < 0` 拒绝的单测。
43. `validate` 增 `physics.softening < 0` 拒绝的单测（补测）。
44. `validate` 增 `theta` 超范围拒绝的单测。
45. `validate` 增 `pmGrid` 非 2 的幂拒绝的单测。
46. `validate` 增嵌套深度超限拒绝的单测。
47. `serialize` 增 gzip 解压超 12 MB 拒绝的单测。
48. `serialize` 增非法 JSON 明确报错的单测。
49. `config-state` 增撤销栈上限行为的单测。
50. 分享 hash 增非法字符拒绝的单测。

## 第 6 批 · 文档与交付一致性（51–60）

51. README 下载表与 `dist-packages/` 实际文件对齐。
52. 加脚本检查 `RELEASE_NOTES.md` 版本与 `package.json` 一致。
53. 加脚本检查 README 快捷键数 63 与实际 keymap 一致。
54. 加脚本检查 README 测试数 255 与实际一致。
55. 重打包 v3.3.0 Windows `setup.exe`，与代码版本对齐。
56. 为交付包生成 `checksums.txt`（SHA-256）。
57. `docs/PLATFORM-BUILD.md` 补 Linux 绿色包运行说明。
58. 新增 `docs/TROUBLESHOOTING.md`（Worker/Worker 拦截、SmartScreen、内存闸）。
59. 补 `showcase/README.md` 宣传片与交互版说明。
60. 新增 `CONTRIBUTING.md` 贡献与验证流程。

## 第 7 批 · 协作协议健壮性（61–70）

61. `collab-protocol` 增超长房间名拒绝的单测。
62. `collab-protocol` 增非法消息类型拒绝的单测。
63. `collab-protocol` 增心跳超时处理的单测。
64. `collab-protocol` 增限流边界的单测。
65. `collab` 客户端增断线重连退避的单测。
66. `collab` 增主控抢占冲突的单测。
67. `server/collab.mjs` 增房间人数上限的单测。
68. 服务端增单消息 1 MB 拒绝的单测。
69. 服务端增畸形帧解析不崩溃的单测。
70. 文档补协作服务部署与安全边界说明。

## 第 8 批 · 安全防护极限（71–80）

71. `guard` 增 hash 16 KB 边界的单测。
72. `guard` 增配置文本 12 MB 边界的单测。
73. `guard` 增导入 24 MB 边界的单测。
74. `guard` 增 `RateLimiter` 精确窗口的单测。
75. `guard` 增 `WorkerWatchdog` 超时触发的单测。
76. 增 zip bomb 解压比检测的单测。
77. 增 JSON 深度 64 层边界的单测。
78. 增循环引用 JSON 拒绝的单测。
79. 增原型污染 payload 拒绝的单测。
80. 增 XSS payload 转义的单测。

## 第 9 批 · UI / HUD 空数据行为（81–90）

81. HUD 增 63 快捷键帮助搜索过滤的单测。
82. HUD 增维里系数为 0 时显示的单测。
83. HUD 增 `NaN` 诊断值隐藏的单测。
84. `metrics-panel` 增 CSV 导出空数据的单测。
85. `few-body-panel` 增 1 体场景的单测。
86. `field-overlay` 增网格关闭状态的单测。
87. `perf-panel` 增 FPS = 0 的单测。
88. 增触屏手势长按取消的单测。
89. 增相机越界保护的单测。
90. 增深浅主题对比度一致性检查。

## 第 10 批 · 最终验证与发布（91–100）

91. 全量 `npm test`，要求 30 文件全绿。
92. 全量 `npm run build`，要求零警告。
93. 构建 v3.3.0 Windows `setup.exe`（后台）。
94. 校验便携 ZIP 与 Linux tar.gz 完整可读。
95. 校验宣传片 MP4 元数据与可播放性。
96. 更新 Release 资产清单与说明。
97. 提交批次改动并推送 `main`。
98. 更新 `README.md` 批次索引与测试计数。
99. 更新 `RELEASE_NOTES.md` 版本轨迹。
100. 最终核对：版本 / 文档 / 构建 / 远端四方一致。
