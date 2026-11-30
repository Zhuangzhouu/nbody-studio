# 夸克网盘分享模式（实验中）

> 状态：实验阶段。仓库暂保持 Public；网盘链接验证可用后再评估是否改 Private。
> 本目录不含自动上传能力——夸克网盘没有开放的 CLI/API，需手动上传。

## 待上传文件

目录：`netdisk/quark-v4/`

| 文件 | 大小 | 说明 |
|---|---|---|
| `NBodyStudio-4.0.0-setup.exe` | 74 MB | Windows 安装版 |
| `NBodyStudio-3.3.0-linux-x64.tar.gz` | 98 MB | Linux x64 绿色版 |
| `nbody-studio-v4-promo.mp4` | 12.3 MB | 77 秒宣传片（含音轨） |
| `checksums.txt` | 839 B | SHA-256 校验清单 |

合计约 184 MB。详细的上传步骤与分享文案见 `netdisk/quark-v4/README-分享说明.txt`。

## 分享链接记录（上传后填写）

```text
文件夹名：N-Body Studio v4.0.0
分享链接：https://pan.quark.cn/s/__________
提取码：nbody
有效期：永久
上传日期：2026-11-30
验证状态：□ 浏览器打开正常 □ 文件可下载 □ 校验和正确
```

## 与 GitHub 渠道的对比

| 维度 | GitHub Release | 夸克网盘 |
|---|---|---|
| 下载速度（国内） | 取决于网络，可能慢 | 通常较快 |
| 版本管理 | 天然绑定 tag/提交 | 需手动维护文件夹 |
| 校验和 | 自动附带 | 需手动放 `checksums.txt` |
| 可见性 | Public 仓库公开 | 链接即公开 |
| 自动化 | 可脚本化 | 无 API，纯手动 |

结论：**网盘适合国内用户快速下载，GitHub 适合版本追溯**。两者并存比替代更稳妥。
Public 改 Private 前必须先确认网盘链接长期可用，否则在线演示与 Release 会同时失效。

## 切换 Private 前的检查清单

1. 网盘链接在浏览器无登录状态打开正常
2. 四个文件都能下载且校验和正确
3. 所有推广文案里的 GitHub 链接替换为网盘链接，或明确标注两者用途
4. `README.md` 顶部在线演示链接的处理：Private 后 Pages 失效，需删除或改为网盘内的 HTML 预览
5. 仓库内 `docs/QUARK-SHARE.md` 与 `netdisk/` 目录会被一并设为私有，公网不可见——如需公开分享说明，请单独复制一份到网盘
