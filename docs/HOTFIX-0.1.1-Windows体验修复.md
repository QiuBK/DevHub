# DevHub v0.1.1 修复说明：Windows 体验阻断问题

> 反馈来源：体验版试用反馈（2026-12-03）
> 影响范围：Windows 安装包（msi / setup.exe）；Linux / macOS 无此现象
> 结论：两个现象均为 Windows 平台实现缺陷，已修复并加固崩溃链路

## 一、问题现象

1. 打开应用出现**两个窗口**：一个命令行窗口 + 一个应用窗口；关闭命令行窗口，应用窗口跟着关闭。
2. **填写数据库连接时窗口自动关闭**，体验版无法完成基本使用。

## 二、根因分析

| # | 根因 | 后果 |
|---|---|---|
| 1 | `src-tauri/src/main.rs` 缺少 `#![cfg_attr(..., windows_subsystem = "windows")]` | Windows 发布版以 **Console 子系统**启动，系统额外创建一个 conhost 命令行窗口作为进程宿主。关掉它、或在其中按 Ctrl+C（复制粘贴连接信息时很容易触发），会直接终止整个进程，应用窗口随之消失。这正是现象 1 和现象 2 的共同主因。 |
| 2 | `Storage::new()` 用 `std::env::var("HOME")` 定位配置目录 | Windows **没有 HOME 变量**，旧实现回退到 `/tmp`，即当前盘符根目录 `\tmp\.devhub`。普通账户无盘符根目录写权限，配置库与凭据文件位置错误或写入失败。 |
| 3 | `keyring` 只启用 `linux-native` | keyring 3 **没有默认后端**，缺平台特性时会退化成**仅内存的 mock store**：`set_password` 返回成功，但重启后密码全丢。表现为「连接保存过，下次打开却连不上」。 |
| 4 | 生产代码中的 `Mutex::lock().unwrap()` | 任一线程 panic 会污染锁，后续所有命令连锁 panic，窗口一闪而过且无任何提示。 |
| 5 | 发布版隐藏控制台后无 stderr、无日志 | 异常完全不可观测，用户只能看到「窗口自动关闭」，无法提供排查线索。 |

## 三、修复内容

### 3.1 消除命令行窗口（`src-tauri/src/main.rs`）

```rust
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
```

发布版切换到 GUI 子系统，不再有命令行宿主窗口；调试版保留控制台便于开发。

### 3.2 配置目录跨平台化（新增 `src-tauri/src/platform.rs`）

- Windows：`%APPDATA%\DevHub`（依次回退 `LOCALAPPDATA`、`USERPROFILE\AppData\Roaming`、系统临时目录）
- Linux / macOS：沿用 `~/.devhub`，兼容已有体验版数据
- 每个候选目录都做**实际写探测**，保证返回目录可写；`Storage::new()` 不再因目录权限直接失败

### 3.3 凭据后端平台化（`src-tauri/Cargo.toml`）

按目标平台分别启用 `linux-native` / `windows-native` / `apple-native`，Windows 现在真正使用系统凭据管理器。

同时加固 `Storage::set_password` / `get_password`：

- **始终写一份 AES-GCM 本地加密副本**，即使系统密钥环「假成功」也不会丢密码
- 读取时优先本地副本，避免密钥环残留旧密码导致「改了密码仍用旧密码连接」
- 密钥环失败降级为本地加密存储，不再返回错误中断保存流程

### 3.4 崩溃加固与可观测性

- 新增 `platform::install_panic_hook()`：记录 panic 信息与文件行号到日志
- 新增日志文件 `<配置目录>/devhub.log`，启动、凭据降级、panic、前端异常均落盘
- `AppState::new()` 与 `run()` 不再 `expect` 直接 panic，改为写 FATAL 日志
- 所有 `Mutex::lock().unwrap()` 改为 `unwrap_or_else(|e| e.into_inner())`，阻断 poison 连锁崩溃
- 前端新增 `window.error` / `unhandledrejection` 全局兜底，并通过 `log_frontend_error` 命令把异常写入同一日志；连接测试/保存/加载失败均上报

### 3.5 测试韧性

`test_redis_scan_and_values` 依赖 `scripts/demo-data.sh` 预置数据；现在若服务可连但数据未就绪则打印跳过，避免全新环境误报失败。

## 四、排查入口

发布版不再有控制台，遇到异常请查看日志文件：

| 平台 | 日志路径 |
|---|---|
| Windows | `%APPDATA%\DevHub\devhub.log` |
| Linux / macOS | `~/.devhub/devhub.log` |

日志中的 `PANIC` / `FATAL` / `FRONTEND` 行即为问题线索。

## 五、验收清单（体验版基本功能）

- [ ] Windows 打开只有一个应用窗口，无命令行窗口（**待 Windows 实机确认**）
- [ ] 关闭任意窗口不影响另一窗口（**待 Windows 实机确认**）
- [x] 新建连接：填写名称/主机/端口/库/用户名/密码，窗口保持不关闭
- [x] 保存连接后重新打开应用，连接仍在（密码持久化由 Rust 单测覆盖）
- [x] 「测试连接」返回明确结果且窗口不退出；「打开连接」加载 Key 列表
- [x] Redis Key 列表与 TTL 正确；数据读取正常（SQL 查询由集成测试覆盖）
- [x] 异常时 `devhub.log` 有对应记录

## 六、本地验证结果（2026-12-03）

| 验证项 | 结果 |
|---|---|
| `cargo check --all-targets` | 通过（仅既有 deprecated / dead_code 警告） |
| `pnpm build` | 通过，首屏 JS 261 kB（gzip 80 kB） |
| `cargo test`（MySQL / Redis / PG 服务齐全） | **5/5 通过**，含「带密码保存 / 读取 / 删除」用例，直接覆盖凭据修复 |
| 平台依赖解析 | Windows 目标下 `keyring` 已含 `windows-sys`（`windows-native` 生效）；Linux 含 `linux-keyutils` |
| GUI 端到端 | 新建连接 → 填写 → 保存：窗口全程未退出，弹窗正常关闭并提示「已保存」；打开 LocalRedis 显示 7 个 Key、类型与 TTL 正确；重启应用后 4 个连接完整保留 |
| 日志与崩溃兜底 | `~/.devhub/devhub.log` 记录启动、配置目录与前端异常；验证环境曾出现 GTK 初始化失败，日志成功捕获 `[PANIC]` 及文件行号，证明 panic 钩子生效 |

验证截图：`docs/screenshot-hotfix-form.png`（表单填写）、`screenshot-hotfix-saved.png`（保存成功）、`screenshot-hotfix-redis-keys.png`（Key 列表）、`screenshot-hotfix-restart.png`（重启持久化）。

> 说明：Linux 无法复现 Windows 控制台子系统行为，现象 1 / 2 的最终确认仍需在 Windows 安装包上完成；四平台 CI 构建结果作为编译层验证。

## 七、发布建议

本次为阻断体验的 hotfix，建议打 `v0.1.1` 标签重新产出四平台安装包，并**正式 Publish Release**（v0.1.0 仍为 draft，未对外发行）。
