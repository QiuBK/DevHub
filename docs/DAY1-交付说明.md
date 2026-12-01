# DevHub 体验版 · Day 1 交付说明

> 日期：2026-12-01 ｜ 对应计划：《开发工具整合App-体验版PRD.md》Day 1
> 目标：项目骨架 + 连接中心 + MySQL 跑通 → **里程碑 M1 已达成**

---

## 一、Day 1 完成情况

| 任务 | 状态 | 说明 |
|---|---|---|
| Tauri 2 + React + TS 项目骨架 | ✅ | 双端构建配置完成，Vite 6 + React 19 |
| 插件契约定义 | ✅ | TS 契约 + Rust trait + 契约文档 |
| 连接中心后端 | ✅ | SQLite 元数据 + 凭据存储（含降级）+ CRUD + 连通性测试 |
| 连接中心前端 | ✅ | 侧边栏分组/搜索、新建/编辑表单、测试连接、状态指示 |
| MySQL 适配器 | ✅ | 连接、库表树、字段结构、数据预览、SQL 查询 |
| PostgreSQL 适配器 | ✅ | 同 MySQL 接口（Day 2 计划项，已提前完成） |
| Redis 适配器 | ✅ | Key 扫描、5 种类型值查看、TTL（Day 2 计划项，已提前完成） |
| 前端基础体验 | ✅ | 命令面板、亮/暗主题、结果表格、状态栏、字段树 |
| 端到端验证 | ✅ | 真实连接 MariaDB → 建连 → 浏览表 → 预览数据 |
| 安装包打包 | ✅ | Linux deb/rpm 已生成（3.8MB/3.9MB）；Windows/macOS 需在对应平台构建 |

**Day 2 部分功能提前完成**：PostgreSQL 和 Redis 适配器已在 Day 1 实现并通过编译，为 Day 2 留出打磨时间。

---

## 二、验证结果

### 2.1 自动化测试

```
cargo test
→ test storage::tests::test_save_and_get_password_with_fallback ... ok
→ test adapters::mysql::tests::test_mysql_query_value_types ... ok
→ test result: ok. 2 passed; 0 failed
pnpm build
→ ✓ built in 3.51s
```

### 2.2 端到端实测（真实 MariaDB + Redis）

| 步骤 | 结果 |
|---|---|
| 新建 MySQL 连接（名称/数据库/密码） | ✅ 表单正常 |
| 测试连接 | ✅ 连接成功 · 2ms |
| 保存连接 | ✅ 出现在侧边栏 MySQL 分组 |
| 打开连接 | ✅ 1/1 在线，库表树加载出 `users` / `orders` |
| 点击 `users` 表 | ✅ 自动执行 `SELECT * FROM users LIMIT 100`，返回 5 行 |
| 数据正确性 | ✅ id 列 1-5，active 列 true/false，字段类型正确 |

### 2.3 过程中修复的问题

| 问题 | 原因 | 修复 |
|---|---|---|
| Linux 无 Secret Service 时带密码保存失败 | keyring 不可用导致 `save_connection` 报错 | 实现 AES-GCM 本地加密文件降级，凭据不明文落盘 |
| int 列显示为 `true` | `try_get::<bool>` 把 MySQL 整数 1 解码成 true | 用列类型信息（TINYINT(1)）判断布尔，其余按整数解析 |
| Redis AsyncIter 借用冲突 | iter 持有 conn 可变借用到函数末尾 | 收集 keys 后 `drop(iter)` |
| MutexGuard 跨 await 导致 future 非 Send | std::sync::Mutex 守卫跨 await | 改为 Arc 包装适配器，克隆后释放锁再 await |

---

## 三、演示截图

- `docs/screenshot-connections.png` — 连接列表（MySQL 分组 + 本地MySQL演示）
- `docs/screenshot-connected.png` — 连接打开后的库表树与 SQL 编辑器
- `docs/screenshot-data-preview.png` — users 表数据预览（5 行，字段类型正确）
- `docs/screenshot-empty.png` — 空状态与命令面板入口

---

## 四、项目结构

```
devhub/
├── src/                      # React 前端
│   ├── components/           # Sidebar / ConnectionForm / Workspace / CommandPalette / StatusBar
│   ├── lib/api.ts            # Tauri IPC 封装（含浏览器预览降级）
│   ├── store/appStore.ts     # Zustand 状态
│   ├── types/                # 数据模型 + 插件契约
│   └── index.css             # 亮/暗主题样式
├── src-tauri/src/            # Rust 后端
│   ├── adapters/             # mysql / postgres / redis 适配器
│   ├── adapter.rs            # 统一 ConnectionAdapter trait
│   ├── commands.rs           # 14 个 Tauri commands
│   ├── storage.rs            # 元数据 + 凭据存储（含降级）
│   ├── models.rs / error.rs
│   └── (tests)               # 2 个自动化测试
├── scripts/demo-data.sh      # 演示数据库初始化
├── PLUGIN_CONTRACT.md        # 插件契约 v0.1
└── README.md
```

---

## 五、打包产物与跨平台说明

| 产物 | 路径 | 大小 |
|---|---|---|
| Linux deb | `src-tauri/target/release/bundle/deb/DevHub_0.1.0_amd64.deb` | 3.8 MB |
| Linux rpm | `src-tauri/target/release/bundle/rpm/DevHub-0.1.0-1.x86_64.rpm` | 3.9 MB |
| 主程序 | `src-tauri/target/release/devhub` | 9.2 MB |

**Windows / macOS 包未在本环境生成**：Tauri 跨平台打包需要在对应操作系统上执行（macOS 包还需 Apple 开发者签名）。建议在 Day 3 用 Windows / macOS 构建机或 CI（GitHub Actions 矩阵）分别执行 `pnpm tauri build`，产物会自动放到各平台 `bundle/` 目录。AppImage 打包因运行环境下载 AppRun 失败而跳过，不影响 deb/rpm。

## 六、如何运行

```bash
cd /workspace/devhub
pnpm install
pnpm tauri dev          # 开发模式
pnpm tauri build        # 打包

# 演示数据库（本机需装 MariaDB + Redis）
bash scripts/demo-data.sh
# 演示连接：MySQL 127.0.0.1:3306 / root / 无密码 / devhub_demo
# 若本机数据库设了密码，在连接表单中填写即可（凭据加密存储，不入库）
```

---

## 七、Day 2 计划（提前量已产生）

由于 PostgreSQL / Redis 适配器提前完成，Day 2 可聚焦：

1. Redis Key 浏览的前端交互实测与打磨（当前后端已完成，前端界面已实现）
2. SQL 编辑器体验优化（考虑引入 Monaco 语法高亮）
3. 异常场景完善：断线重连、SQL 报错提示、Redis Key 过期
4. 启动时间/内存等性能指标实测
5. Windows / macOS 跨平台构建验证

---

> **流转提醒**：Day 1 成果建议同步到"体验版开发"事项，附上本文档与演示截图，邀请技术负责人关注。Day 2 完成后组织体验版评审。
