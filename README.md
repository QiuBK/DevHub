# DevHub · 开发者连接工作台

[![CI](https://github.com/QiuBK/DevHub/actions/workflows/ci.yml/badge.svg)](https://github.com/QiuBK/DevHub/actions/workflows/ci.yml)
[![Release](https://github.com/QiuBK/DevHub/actions/workflows/release.yml/badge.svg)](https://github.com/QiuBK/DevHub/actions/workflows/release.yml)

一款跨平台桌面应用，把开发过程中高频使用的数据库连接（MySQL / PostgreSQL）与中间件连接（Redis）整合到统一入口，以简洁界面提供一致体验，并通过插件机制持续扩展能力。

> 仓库：<https://github.com/QiuBK/DevHub>

## 当前状态

**体验版已完成（Day 1–3 + 功能增强）**｜目标交付：2026-12-04
**最新版本：[v0.1.3](https://github.com/QiuBK/DevHub/releases/tag/v0.1.3)**（2026-12-04 正式发行，四平台安装包，含 Navicat 式只读界面改造，详见 [发版说明](docs/RELEASE-0.1.3-发版说明.md)）

| 能力 | 说明 |
| --- | --- |
| 连接中心 | 新建 / 编辑 / 删除 / 分组 / 搜索 / 测试连接 |
| 凭据安全 | 系统密钥环优先，不可用时降级 AES-GCM 本地加密文件；密码不入库 |
| MySQL | 表 / 视图 / 存储过程 / 函数对象树、字段与索引、DDL、数据预览、SQL 查询 |
| PostgreSQL | 同 MySQL 能力集 |
| Redis | Key 扫描（5 种类型）、值 JSON 展示、TTL / 过期状态、复制值 |
| SQL 编辑器 | Monaco 多标签、语法高亮与补全、格式化 / 注释、选中 / 当前语句 / 多语句脚本执行、DML 影响行数 |
| 查询结果 | 筛选、分页、单元格详情、CSV/JSON 复制、CSV/TSV/JSON/Markdown/SQL 导出、消息页与查询历史 |
| 对象操作 | 单击表 / 视图执行默认查询、右键生成 SELECT、复制对象名与 DDL |
| 界面 | 侧边栏、命令面板、亮/暗主题、状态栏、错误提示、Esc 关闭弹窗 |
| 插件契约 | v0.1，TS 接口 + Rust trait + 文档 |
| 工程质量 | 自动化测试 7 项、CI 门禁、四平台自动打包 |

> 功能增强逐项说明与验证截图见 [docs/FEATURE-体验版反馈功能增强.md](docs/FEATURE-体验版反馈功能增强.md)。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面宿主 | Tauri 2 |
| 前端 | React 19 + TypeScript + Vite 6 |
| 状态管理 | Zustand |
| 编辑器 | Monaco Editor（懒加载独立 chunk） |
| 图标 | Lucide React |
| 后端 | Rust（sqlx / redis-rs / keyring / rusqlite / aes-gcm） |
| 凭据存储 | 系统密钥环（Keychain / Credential Manager / Secret Service） |
| 元数据 | SQLite |

## 快速开始

```bash
git clone https://github.com/QiuBK/DevHub.git
cd DevHub
pnpm install

# 开发模式（需先安装 Tauri 系统依赖）
pnpm tauri dev

# 仅调试前端 UI（后端 IPC 不可用）
pnpm dev

# 构建前端 / 打包桌面应用
pnpm build
pnpm tauri build

# Rust 测试
cd src-tauri && cargo test
```

Linux 打包依赖：

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev \
  librsvg2-dev patchelf libssl-dev
```

## 准备演示数据（可选）

`scripts/demo-data.sh` 会在本机启动 Redis 与 MariaDB 并写入示例数据（7 个 Redis Key、users / orders 两张表），用于体验连接、预览与 SQL 查询：

```bash
bash scripts/demo-data.sh
```

演示连接：MySQL `127.0.0.1:3306` / `root` / 无密码 / `devhub_demo`；Redis `127.0.0.1:6379` 无密码；PostgreSQL `127.0.0.1:5432` / `postgres` / `devhub_demo`（脚本不启动 PG，需自行准备）。若本机数据库设了密码，在连接表单中填写即可。

> 集成测试默认跳过不可用的演示服务；需要真实跑通时通过环境变量提供凭据：
> `DEVHUB_TEST_MYSQL_USER` / `DEVHUB_TEST_MYSQL_PASSWORD` / `DEVHUB_TEST_PG_USER` / `DEVHUB_TEST_PG_PASSWORD`。

## 四平台构建

`.github/workflows/release.yml` 使用矩阵在 GitHub Actions 上构建安装包，解决本地 Linux 环境无法交叉编译 Windows / macOS 的问题：

| 平台 | 产物 |
| --- | --- |
| ubuntu-22.04 | deb / rpm / AppImage |
| windows-latest | msi / exe |
| macos-latest (aarch64 / x86_64) | dmg |

推送 `v*` 标签会**直接创建正式 Release**（`releaseDraft: false`）并上传四组产物；也可在 Actions 页手动触发（手动触发只上传产物、不建 Release）。`.github/workflows/ci.yml` 在 push / PR 时执行前端构建与 Rust 测试。

## 项目结构

```
devhub/
├── .github/workflows/            # CI 门禁与三平台打包
├── src/                          # 前端
│   ├── components/
│   │   ├── Sidebar.tsx           # 连接侧边栏
│   │   ├── ConnectionForm.tsx    # 新建/编辑连接
│   │   ├── Workspace.tsx         # 数据浏览工作区
│   │   ├── SqlEditor.tsx         # Monaco 编辑器（懒加载）
│   │   ├── CommandPalette.tsx    # 命令面板
│   │   └── StatusBar.tsx         # 状态栏
│   ├── lib/api.ts                # Tauri IPC 封装
│   ├── store/appStore.ts         # Zustand 状态
│   ├── types/                    # 类型与插件契约
│   └── index.css                 # 样式（亮/暗主题）
├── src-tauri/src/
│   ├── adapters/                 # MySQL / PostgreSQL / Redis
│   ├── adapter.rs                # 统一适配器 trait
│   ├── commands.rs               # Tauri commands
│   ├── storage.rs                # 元数据 + 凭据存储
│   ├── models.rs / error.rs      # 数据模型 / 错误类型
├── scripts/demo-data.sh          # 演示环境准备
├── docs/                         # 交付说明与演示截图
└── PLUGIN_CONTRACT.md            # 插件契约文档
```

## 核心设计

- **统一连接抽象**：三类连接实现同一 `ConnectionAdapter` trait，上层不感知协议差异。
- **凭据隔离**：元数据存 SQLite，凭据存系统密钥环，二者通过连接 ID 关联；无 Secret Service 时自动降级加密文件。
- **按需加载**：Monaco 拆为独立 chunk，仅在进入 SQL 工作区时加载，首屏 bundle 约 261 KB。
- **插件即能力**：内置能力按插件契约注册，为二期插件市场铺路。
- **简洁优先**：默认极简界面，高级操作走命令面板（`Cmd/Ctrl + K`）。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Cmd/Ctrl + K` | 打开命令面板，搜索并直达连接 |
| `Cmd/Ctrl + N` | 新建连接 |
| `Cmd/Ctrl + Q` / `Cmd/Ctrl + T` | 新建查询标签 |
| `Cmd/Ctrl + W` | 关闭当前标签 |
| `Cmd/Ctrl + Enter` | 执行 SQL（有选中文本时只执行选区，否则执行全部脚本） |
| `Cmd/Ctrl + Shift + Enter` | 执行光标所在语句 |
| `Cmd/Ctrl + Shift + F` | 格式化 / 美化 SQL |
| `Cmd/Ctrl + Shift + R` | 刷新对象列表 |
| `F5` | 运行 SQL（数据表标签下提示改用工具栏刷新） |

> 界面交互沿用 Navicat 范式：左侧四级连接树，**单击只选中、双击表/视图打开只读数据表**，右键可看对象信息（DDL / 字段 / 索引）。详见 [Navicat 式界面改造说明](docs/FEATURE-Navicat式界面改造.md)。

## 相关文档

- 插件契约：`PLUGIN_CONTRACT.md`
- Day 1 交付：`docs/DAY1-交付说明.md`
- Day 2 交付：`docs/DAY2-交付说明.md`
- Day 3 交付与验收自测：`docs/DAY3-交付说明.md`
- 体验版 7 项反馈修复：`docs/FEATURE-体验版反馈功能增强.md`
- Windows 体验版修复：`docs/HOTFIX-0.1.1-Windows体验修复.md`
- **Navicat 式界面改造（路线 A）**：`docs/FEATURE-Navicat式界面改造.md`
- **v0.1.3 发版说明**：`docs/RELEASE-0.1.3-发版说明.md`
- v0.1.2 发版说明：`docs/RELEASE-0.1.2-发版说明.md`
- 演示截图：`docs/screenshot-*.png`
