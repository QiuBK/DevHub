# DevHub 功能增强交付说明：体验版反馈 7 项修复

> 反馈来源：体验版试用反馈（2026-12-03）
> 结论：7 项问题全部修复并逐项完成 GUI 端到端验证；另补齐 12 项配套能力
> 代码状态：`main` 已推送至 `7bb4027`，CI 全绿；版本 `0.1.2`，`v0.1.2` 已正式发行（9 个四平台安装包）

---

## 一、反馈问题逐项对照

| # | 反馈问题 | 修复方案 | GUI 验证结果 | 截图 |
|---|---------|---------|-------------|------|
| 1 | SQL 编辑器无法新增 | `Workspace` 引入 `SqlTab` 多标签模型，标签栏 `+` 新建、`×` 关闭、双击重命名；快捷键 `⌘/Ctrl+T` / `⌘/Ctrl+W` | 点击 `+` 生成独立空白标签「查询 5」，结果区随之清空 | `screenshot-feat-tabs.png` |
| 2 | 写的 SQL 脚本执行没反应，无法按所写/所选执行 | ① `splitStatements()` 按分号分句（兼容字符串、转义引号、行/块注释、PG `$tag$`），逐条 `executeSql()` 并汇总 `StatementLog`；② `Ctrl/⌘+Enter` 有选中则只执行选中文本、无选中执行全部；③ `Ctrl/⌘+Shift+Enter` 执行光标所在语句；④ 后端 `is_result_query()` 区分结果集与 DML/DDL，后者走 `execute()` 返回 `rows_affected()` | 3 行脚本一次执行：`消息 3`，状态栏「全部 SQL · 3 条语句全部完成 · 27ms」；选中第 1 行后仅返回 `total=2`、消息数降为 1；光标停在第 2 行仅返回 `Carol Li/35`；`UPDATE ... WHERE 1=0` 正确显示「执行成功，影响 0 行 · 4ms」 | `screenshot-feat-multistatement.png`、`screenshot-feat-messages.png`、`screenshot-feat-selected-exec.png`、`screenshot-feat-current-stmt.png` |
| 3 | 没有查询结果导出功能 | 新增 `ExportDialog` + `export.ts` + `export_default_dir` / `export_data` 两个 Tauri 命令；支持 CSV / TSV / JSON / Markdown / SQL INSERT 五种格式、全部或当前筛选范围、表头开关、可编辑完整路径、内容预览、仅复制内容 | 导出 `query_result_20261203-103818.csv` 落盘成功，内容为 `name,age` / `Carol Li,35`（含 UTF-8 BOM）；界面显示绿色「导出成功」横幅与状态栏「已导出 1 行 → …」 | `screenshot-feat-export.png` |
| 4 | 选择表不允许执行默认查询 | `handleObjectSelect()` 单击表/视图即生成 `defaultQueryFor()` 并立即执行；MySQL 用反引号、PG 用 `public."name"` 安全引用，默认 `LIMIT 100` | 单击 `users` 自动填入 `SELECT * FROM public."users" LIMIT 100;` 并返回 2 行；单击视图 `v_active_users` 返回 1 行 | `screenshot-feat-default-query.png`、`screenshot-feat-view.png` |
| 5 | 表没有可操作性，需要看 DDL、索引等 | 新增 `ObjectDetail` 三页签（字段 / 索引 / DDL）；后端新增 `get_object_ddl()`、`get_table_indexes()`，并扩展 `describe_table()` 补齐默认值、注释、extra、序号、主键标记；对象树右键菜单提供 7 项操作 | 字段页显示 `id/name/email/age/active` 及类型、可空、默认值、主键钥匙；索引页显示 `users_pkey`(PRIMARY/BTREE)、`idx_users_name`(BTREE)；DDL 页输出完整 `CREATE TABLE` + `CREATE INDEX`；右键菜单 7 项可用 | `screenshot-feat-ddl.png`、`screenshot-feat-indexes.png`、`screenshot-feat-context-menu.png` |
| 6 | 数据库看不到视图等 | 后端 `list_objects()` 同时枚举基础表、视图、存储过程、函数（MySQL 查 `information_schema`，PG 查 `information_schema` + `pg_proc`）；前端 `ObjectTree` 按四类分组，支持筛选与折叠 | 对象树显示「表 1 / 视图 1 / 函数 1」：`users`、`v_active_users`、`fn_user_count`；视图同样可单击查询并查看字段与定义 | `screenshot-feat-object-tree.png`、`screenshot-feat-view.png` |
| 7 | 连接数据库时鼠标拉选内容会导致窗口关闭 | 根因是遮罩层直接 `onClick={onClose}`：在输入框按下拖选、松开落在遮罩上时 `click.target` 变为遮罩而误关。新增 `ModalOverlay`，用 `onMouseDown` 记录按下是否发生在遮罩本身，`onClick` 要求「按下与松开都在遮罩」才关闭 | 在连接名称输入框输入 `DragSelectTest`，从框内拖到遮罩松开，弹窗保持打开、文本仍选中 | `screenshot-feat-drag-select.png` |

---

## 二、额外完善的能力

| 能力 | 说明 |
|------|------|
| 查询历史 | `history.ts` 基于 localStorage 按连接隔离保存，记录时间、SQL、耗时、行数；连续重复 SQL 去重；支持一键清空 |
| 结果筛选与分页 | 结果区支持按关键字过滤行、每页行数切换（默认 100）、翻页；导出可只导出当前筛选结果 |
| 消息页 / 历史页 | 结果区三页签切换；消息页逐条展示每条语句的耗时、返回行数或影响行数、成功/失败状态 |
| 单元格详情 | 点击单元格弹出完整值（长文本、NULL 区分），可复制 |
| 结果复制 | 工具栏一键复制 CSV / JSON 格式结果到剪贴板 |
| SQL 格式化 / 注释 | 工具栏与 `Ctrl/⌘+Shift+F` 格式化、`Ctrl+/` 切换行注释 |
| SQL 补全 | Monaco 补全词表注入对象名与字段名 |
| 对象树右键菜单 | 生成 SELECT、复制对象名、复制 DDL、刷新对象列表 |
| 全局快捷键 | `⌘/Ctrl+T` 新标签、`⌘/Ctrl+W` 关标签、`F5` 刷新对象、`⌘/Ctrl+Enter` 执行（非 Monaco 焦点时） |
| Redis 工作区 | 补充「复制值」按钮 |
| 统一弹窗 Escape | 本次验证中发现导出对话框不响应 Escape，已下沉到 `ModalOverlay` 统一处理，四类弹窗行为一致 |

---

## 三、验证过程中发现并修复的缺陷

1. **DDL 参数名不匹配（阻断级）**
   单击对象时状态栏报 `获取定义失败: invalid args 'objectType' for command 'get_object_ddl': missing required key objectType`。
   根因：Tauri 2 会把 Rust 参数 `object_type` 自动映射为 JS 侧 `objectType`，而 `api.ts` 传的是 `object_type`。
   修复：`invoke<string>("get_object_ddl", { id, name, objectType })`。修复后 DDL 页正常输出 `CREATE TABLE ...` 且状态栏无报错。

2. **导出对话框缺少 Escape 关闭**
   根因：`Escape` 监听只在 `ConnectionForm` 里实现，导出对话框未覆盖。
   修复：把监听下沉到 `ModalOverlay`（capture 阶段），并移除 `ConnectionForm` 中的重复实现。连接表单、命令面板、导出对话框、单元格详情现在一致支持 `Esc` 关闭。

3. **对象树右键菜单弹出后立刻消失**
   根因：`ObjectTree` 的 `useEffect` 在 `document` 上注册了 `contextmenu` 监听用于关闭菜单，而打开菜单的同一次右键事件会继续冒泡到 `document`，把刚 `setMenu` 的菜单立即置空。
   修复：`onContextMenu` 中增加 `e.stopPropagation()`，同时让「右键切换对象」直接覆盖 `menu` 而不被关闭监听拦截。修复后 7 项菜单正常显示：`查看数据 (执行默认查询)` / `生成 SELECT 到编辑器` / `查看字段` / `查看索引` / `查看 DDL / 定义` / `复制对象名` / `复制 DDL`（`screenshot-feat-context-menu.png`）。

---

## 四、改动文件清单

**后端（Rust）**

| 文件 | 改动 |
|------|------|
| `src-tauri/src/models.rs` | 新增 `DbObject`、`IndexInfo`、`StatementLog`；扩展 `ColumnInfo`（默认值/注释/extra/序号）、`QueryResult`（`affected_rows` / `message`）；`QueryResult::empty()` |
| `src-tauri/src/adapter.rs` | trait 增加 `list_objects` / `get_object_ddl` / `get_table_indexes`；新增 `strip_leading_comments()`、`is_result_query()` |
| `src-tauri/src/adapters/mysql.rs` | 四类对象枚举、`SHOW CREATE` 取 DDL、`information_schema.statistics` 聚合索引、字段元数据补全、`execute()` 返回影响行数、安全反引号引用 |
| `src-tauri/src/adapters/postgres.rs` | 四类对象枚举、`pg_get_viewdef` / `pg_get_functiondef`、表 DDL 拼接、`pg_indexes` 解析索引、`execute()` 返回影响行数 |
| `src-tauri/src/commands.rs` | 新增 `list_objects`、`get_object_ddl`、`get_table_indexes`、`export_default_dir`、`export_data` |
| `src-tauri/src/lib.rs` | 注册上述 5 个命令 |

**前端（React / TS）**

| 文件 | 改动 |
|------|------|
| 新增 `src/lib/sql.ts` | 分句、光标所在语句、结果集判定、格式化、安全引用、默认查询生成 |
| 新增 `src/lib/export.ts` | 五种格式序列化、BOM/转义/NULL 处理、复制、文件名安全化 |
| 新增 `src/lib/history.ts` | 查询历史读写与去重 |
| 新增 `src/components/ModalOverlay.tsx` | 拖选误关修复 + 统一 Escape 关闭 |
| 新增 `src/components/ObjectTree.tsx` | 四类对象分组、筛选、折叠、右键菜单 |
| 新增 `src/components/ObjectDetail.tsx` | 字段 / 索引 / DDL 三页签 |
| 新增 `src/components/ResultPanel.tsx` | 结果 / 消息 / 历史三页签、筛选、分页、复制、单元格详情 |
| 新增 `src/components/ExportDialog.tsx` | 导出对话框 |
| `src/components/SqlEditor.tsx` | 暴露 `SqlEditorApi`（选中文本、光标语句、插入、格式化、注释、焦点）；三类执行快捷键；补全词表 |
| `src/components/Workspace.tsx` | `SqlTab` 多标签模型、逐句执行与日志汇总、对象单击默认查询、右键动作、全局快捷键 |
| `src/components/ConnectionForm.tsx` / `CommandPalette.tsx` | 改用 `ModalOverlay`；移除重复 Escape 监听 |
| `src/lib/api.ts` | 新增 5 个 API 与浏览器预览降级；修复 `get_object_ddl` 参数名 |
| `src/types/connection.ts` | 同步 Rust 模型 |
| `src/index.css` | 对象树 / 详情 / 标签栏 / 结果页 / 导出对话框 / 单元格详情样式 |
| `.gitignore` | 忽略 `dump.rdb` / `*.rdb` |

---

## 五、验证结果

| 验证项 | 结果 |
|--------|------|
| `cargo check --all-targets` | 通过（仅既有 deprecation / dead_code 警告） |
| `cargo test` | 7 passed / 0 failed |
| `cargo test`（`DEVHUB_TEST_MYSQL_PASSWORD=devhub123`） | 7 passed / 0 failed，MySQL 对象/DDL/索引集成测试覆盖 |
| `pnpm build` | 通过，`✓ built in 20.96s`；`SqlEditor` chunk 4,255 kB（gzip 1,104 kB），Monaco 全量导入的已知体积告警 |
| SQL / 导出逻辑断言 | `splitStatements`、`statementAtOffset`、`formatSql`、PG dollar quoting、默认查询、CSV/JSON/Markdown/SQL 序列化全部通过 |
| GUI 端到端（Xvfb + xdotool） | 7 项反馈逐项验证通过，详见第一节截图列 |
| 导出落盘 | `/root/.devhub/exports/query_result_20261203-103818.csv`，内容 `name,age` / `Carol Li,35` |

GUI 验证用本地 PostgreSQL（`devhub_demo`）完成，演示对象包含表 `users`、视图 `v_active_users`、函数 `fn_user_count`、索引 `idx_users_name`。为便于验证，沙箱内 `pg_hba.conf` 的本地条目临时改为 `trust`，**该改动只影响验证环境，不涉及项目代码**。

---

## 六、已知限制与后续建议

- **发版**：本轮功能增强对应 `v0.1.2`，版本字段已对齐 `0.1.2`；`release.yml` 为 `releaseDraft: false`，已正式发行 9 个四平台安装包。详见 [RELEASE-0.1.2-发版说明.md](RELEASE-0.1.2-发版说明.md) 与 <https://github.com/QiuBK/DevHub/releases/tag/v0.1.2>。
- **Monaco 体积**：`SqlEditor` chunk 4.25 MB，首屏已通过 `React.lazy` 隔离，但可进一步按语言按需导入以减小下载量。
- **AppImage 体积 81.25 MB**，超出 PRD ≤30 MB 口径，需单独评审。
- **MySQL GUI 路径未逐项截图**：MySQL 侧由集成测试覆盖，GUI 端到端在 PG 上完成；建议 Windows 实机回归时补一轮 MySQL 点击验证。
- **Windows 实机仍需人工验收**：双窗口、关控制台不连带退出、凭据持久化等 v0.1.1 修复项应在真实 Windows 机器上复验。
- **安全**：此前对话中出现的两个明文 PAT 建议 Revoke / 重新签发；v0.1.0 旧草稿 Release 建议清理。
