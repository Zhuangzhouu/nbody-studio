# N-Body Studio 开机自启服务安装

把 launcher 注册为**真正的 Windows 服务**（开机自动启动、崩溃自动重启），无需登录、无窗口。

## 为什么需要你手动安装

当前运行环境限制了 `sc.exe`（系统服务管理工具）且没有管理员权限，无法代为安装。
脚本已写好，你只需**以管理员身份运行一次**即可。

## 安装步骤

1. 打开文件夹：`E:\hd system\nbody-studio\tools\service\`
2. **右键 `install-service.bat` → 以管理员身份运行**
3. 脚本会自动：下载 WinSW（约 1.4MB 单文件）→ 注册服务 `NBodyStudio` → 启动

安装后访问 http://localhost:4777 应能看到启动器页面。

## 验证

以管理员身份打开 PowerShell 或 CMD：

```cmd
sc query NBodyStudio
```

应显示 `STATE : 4 RUNNING`。四个端口应全部监听：4777、5173、3001、3101。

## 卸载

右键 `uninstall-service.bat` → 以管理员身份运行。

## 手动管理

```cmd
sc stop NBodyStudio      :: 停止
sc start NBodyStudio     :: 启动
sc query NBodyStudio     :: 状态
```

或双击 `NBodyStudio-Service.exe stop/start`（同一目录）。

## 文件说明

| 文件 | 作用 |
|---|---|
| `install-service.bat` | 一键安装（需管理员） |
| `uninstall-service.bat` | 一键卸载（需管理员） |
| `NBodyStudio-Service.xml` | WinSW 服务配置（自动启动、崩溃重启、日志轮转） |
| `service-wrapper.ps1` | 服务包装器：找 node → 前台运行 launcher |
| `NBodyStudio-Service.exe` | WinSW 本体（首次安装时自动下载，无需手动管理） |

## 日志位置

- `logs\service-wrapper.log` — 包装器启动记录
- `logs\NBodyStudio-Service-*.log` — WinSW 服务日志（轮转，保留 3 份）
- `logs\access.log` — 访问 IP 记录
- `logs\autostart.log` — 旧的计划任务方式日志（可忽略）

## 注意事项

- 服务以 LocalSystem 账户运行，无需登录即可启动。
- WinSW 下载依赖网络；若下载失败，可手动下载 `WinSW-x64.exe` 重命名为本目录的 `NBodyStudio-Service.exe`。
- 旧的计划任务 `NBodyStudio-AutoStart` 已弃用，可手动删除：
  `Unregister-ScheduledTask -TaskName NBodyStudio-AutoStart -Confirm:$false`（管理员）。
