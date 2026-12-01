# DevHub · 开发者连接工作台

一款跨平台（Windows / macOS）桌面应用，把开发过程中高频使用的数据库连接（MySQL / PostgreSQL）与中间件连接（Redis）整合到统一入口，以简洁界面提供一致体验，并通过插件机制持续扩展能力。

## 当前状态

体验版开发中（Day 1）｜ 目标交付：2026-12-04

- [x] 项目骨架（Tauri 2 + React + TypeScript）
- [x] 插件契约定义
- [x] 连接中心（CRUD / 分组 / 搜索 / 密钥环加密）
- [x] MySQL 适配器（连接 / 库表树 / 数据预览 / SQL 查询）
- [x] PostgreSQL 适配器
- [x] Redis 适配器（Key 扫描 / 值查看 / TTL）
- [x] 前端 UI（侧边栏 / 编辑器 / 结果表格 / 命令面板 / 主题）
- [ ] 端到端编译验证
- [ ] 安装包打包与演示材料

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面宿主 | Tauri 2 |
| 前端 | React 19 + TypeScript + Vite 6 |
| 状态管理 | Zustand |
| 图标 | Lucide React |
| 后端 | Rust（sqlx / redis-rs / keyring / rusqlite） |
| 凭据存储 | 系统密钥环（Keychain / Credential Manager） |
| 元数据 | SQLite |

## 开发命令

```bash
# 安装前端依赖
pnpm install

# 启动开发模式（需先具备 Tauri 系统依赖）
pnpm tauri dev

# 仅启动前端（用于 UI 调试，后端命令不可用）
pnpm dev

# 构建前端
pnpm build

# 打包桌面应用
pnpm tauri build
```

## 项目结构

```
devhub/
├── src/                          # 前端
│   ├── components/               # UI 组件
│   │   ├── Sidebar.tsx           # 连接侧边栏
│   │   ├── ConnectionForm.tsx    # 新建/编辑连接
│   │   ├── Workspace.tsx         # 数据浏览与 SQL 编辑器
│   │   ├── CommandPalette.tsx    # 命令面板
│   │   └── StatusBar.tsx         # 状态栏
│   ├── lib/api.ts                # Tauri IPC 封装
│   ├── store/appStore.ts         # Zustand 状态
│   ├── types/                    # 类型与插件契约
│   └── index.css                 # 样式（亮/暗主题）
├── src-tauri/                    # Rust 后端
│   └── src/
│       ├── adapters/             # MySQL / PostgreSQL / Redis
│       ├── adapter.rs            # 统一适配器 trait
│       ├── commands.rs           # Tauri commands
│       ├── storage.rs            # 元数据 + 凭据存储
│       ├── models.rs             # 数据模型
│       └── error.rs              # 错误类型
├── PLUGIN_CONTRACT.md            # 插件契约文档
└── README.md
```

## 核心设计

- **统一连接抽象**：三类连接实现同一 `ConnectionAdapter` 接口，上层不感知协议差异。
- **凭据隔离**：元数据存 SQLite，凭据存系统密钥环，二者通过连接 ID 关联。
- **插件即能力**：内置能力按插件契约注册，为二期插件市场铺路。
- **简洁优先**：默认极简界面，高级操作走命令面板（`Cmd/Ctrl + K`）。

## 快捷键

| 快捷键 | 功能 |
|---|---|
| `Cmd/Ctrl + K` | 打开命令面板，搜索并直达连接 |
| `Cmd/Ctrl + N` | 新建连接 |
| `Cmd/Ctrl + Enter` | 在 SQL 编辑器中执行查询 |

## 相关文档

- 需求规划：`../开发工具整合App-需求规划.md`
- 体验版 PRD：`../开发工具整合App-体验版PRD.md`
- 插件契约：`PLUGIN_CONTRACT.md`
