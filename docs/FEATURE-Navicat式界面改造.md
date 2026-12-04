# DevHub 交付说明：Navicat 式界面改造（路线 A）

> 依据：用户拍板 `1.A。2.保留。3.双击`
> 设计来源：`/workspace/DevHub-UI-设计稿-v2-Navicat.html`、`/workspace/DevHub-UI-设计规范.md` §11
> 结论：路线 A P0 全部落地，GUI 逐视图验证通过；**只读，不含任何写库 / 事务能力**
> 代码状态：`main` 已提交推送（`4ee5a50`）；版本已对齐 `0.1.3`，对应 [`v0.1.3`](https://github.com/QiuBK/DevHub/releases/tag/v0.1.3) 正式发行四平台安装包，详见 [RELEASE-0.1.3-发版说明.md](RELEASE-0.1.3-发版说明.md)

---

## 一、三条决策与对应落地

| 决策 | 含义 | 落地方式 |
|------|------|---------|
| **1. A** | 先做 Navicat 的「看」：只读浏览，不引入 Rust 写库事务 | 新增 `DataTable` 只读视图，复用既有 `preview_table`；**未新增** `apply_row_changes` 等写命令，未引入事务状态 |
| **2. 保留** | 品牌色沿用 `#3b82f6`，不换靛蓝 `#4f46e5` | `index.css` 保留 `--primary: #3b82f6`（暗色 `#60a5fa`），只扩展 `--surface-1/2/3`、`--warning`、`--info`、数据类型色 |
| **3. 双击** | 双击表才打开数据表；单击仅选中，取消「单击即预览」 | `Sidebar.handleObjectDoubleClick()` → `requestOpen(connId, "table", object)`；单击只 `select()` 加载详情到 store，不改主区 |

> 撤销项：v1 设计稿的「segmented 执行范围」被 v2 的「运行 + ▾ 下拉」取代；旧 `Workspace` 中「单击表生成默认查询并立即执行」的逻辑已移除。

---

## 二、P0 落地清单

| # | 能力 | 实现 | 关键文件 |
|---|------|------|---------|
| 1 | 设计 token 与平台快捷键 | `--surface-1/2/3`、`--dt-*` 六类数据类型色；`isMac` 判定 + `Kbd` 组件，macOS 显示 `⌘Enter`、Win/Linux 显示 `Ctrl+Enter` | `index.css`、`lib/platform.ts`、`components/Kbd.tsx`、`App.tsx` |
| 2 | 四级连接树 | 连接 → 库/模式 → 表/视图/存储过程/函数分组 → 对象；Redis 为 连接 → `db0` → Key 列表（带 list/zset/set/string/hash 类型徽标） | `components/Sidebar.tsx` |
| 3 | 单击 / 双击 / 右键语义 | 单击只选中并加载详情；双击表/视图打开「数据表」、双击例程打开「对象信息」；右键 6 项菜单（打开数据表、对象信息、生成 SELECT 到查询标签、复制对象名、复制 DDL、刷新） | `Sidebar.tsx`、`store/explorerStore.ts` |
| 4 | 主区多文档标签 | `DocKind = "sql" \| "table" \| "info"`，类型图标区分；支持 pin（固定结果）、双击重命名、右键菜单；`docCache` 按连接缓存，切换连接不丢标签 | `components/Workspace.tsx` |
| 5 | 运行 + ▾ 下拉 | 运行（选中优先）/ 运行已选择的 / 运行当前语句 / 运行全部脚本 / 遇到错误时继续 / 解释（EXPLAIN）/ 美化 SQL；`hasSelection` 由 Monaco `onDidChangeCursorSelection` 回传，工具栏 chip 在「选中优先」↔「已选中文本」间切换 | `Workspace.tsx`、`components/SqlEditor.tsx` |
| 6 | 只读数据表 | 复用 `api.previewTable(id, name, 100)`；行筛选、列头排序、右键隐藏列、「列」下拉、单元格详情、TSV 复制、导出对话框、刷新；底部只读提示条 | `components/DataTable.tsx` |
| 7 | 主区对象信息标签 | `ObjectDetail` 增加 `wide` 模式：hero + DDL / 字段 / 索引 / 外键 / 依赖 页签（外键、依赖禁用）；索引页展示 `indexdef` 原文 | `components/ObjectDetail.tsx` |
| 8 | 结果网格类型化 | `cellKind()` / `columnKind()` 推断 null/数字/布尔/日期/对象/文本，列头 `CellKindIcon`，单元格按类型着色、数字右对齐 | `lib/cell.ts`、`components/CellKindIcon.tsx`、`components/ResultPanel.tsx` |
| 9 | 统一消息条 | `.notice-bar`（info / error）统一错误横幅、只读提示条 | `index.css`、`ResultPanel.tsx`、`DataTable.tsx` |
| 10 | 请求事件消费 | `consumeOpenRequest()` / `consumeInsertRequest()`；打开请求是事件而非状态，处理完立即清空，避免组件重挂载时重放 | `store/explorerStore.ts`、`Workspace.tsx` |

**新增文件**：`DataTable.tsx`、`CellKindIcon.tsx`、`Kbd.tsx`、`lib/cell.ts`、`lib/platform.ts`、`store/explorerStore.ts`
**重写文件**：`Sidebar.tsx`、`Workspace.tsx`、`ObjectDetail.tsx`
**增量修改**：`App.tsx`、`SqlEditor.tsx`、`ResultPanel.tsx`、`index.css`

---

## 三、GUI 逐视图验证结果

验证环境：Xvfb `:99` 1440×900、Vite dev server `:1420`、debug 版 Tauri、PostgreSQL 16（`devhub_demo`）、Redis 7（五类型演示数据）。

| 场景 | 操作 | 结果 | 截图 |
|------|------|------|------|
| 单击语义 | 单击 `users` | 仅左侧高亮 + tooltip「单击选中，双击打开数据表」，主区仍是「查询 1」，**未打开数据表** | `screenshot-navicat-single-click.png` |
| 双击语义 | 双击 `users` | 打开独立 `users` 数据表标签：5 列带类型图标、2 行数据、数字右对齐、boolean 着色、底部只读提示条 | `screenshot-navicat-table-view.png` |
| 对象信息 · 字段 | 右键 → 对象信息 | `表 users` + `public` badge；字段 5 / 索引 2 / 外键·依赖禁用；字段页含 `#`、字段、类型、可空、主键、默认值、额外属性、说明 | `screenshot-navicat-object-columns.png` |
| 对象信息 · DDL | 点 DDL 页 | 完整 `CREATE TABLE public."users" (...)` + `CREATE INDEX idx_users_name ...`，右上角「复制」 | `screenshot-navicat-object-ddl.png` |
| 对象信息 · 索引 | 点索引页 | `users_pkey`（PRIMARY / `id`）、`idx_users_name`（BTREE / `name`），均展示 `CREATE [UNIQUE] INDEX ... USING btree` 定义 | `screenshot-navicat-object-indexes.png` |
| 运行下拉 | 点 `▾` | 8 项完整、按需展开（不默认遮挡编辑器），各带快捷键 / 状态提示 | `screenshot-navicat-exec-menu.png` |
| 运行已选择的 | 选中第 2 行 → 菜单执行 | 只返回 `probe = 1`，chip 变「已选中文本」，其余 3 条未执行 | — |
| 运行当前语句 | 光标停第 1 行 → 菜单执行 | 返回 `id/name` 2 行，chip 回退「选中优先」，状态栏「当前语句完成 · 2 行」 | — |
| 运行全部脚本（默认） | 4 句脚本含 1 句故意出错 | 消息 3 条：#1 返回 2 行、#2 返回 1 行、#3 失败，**在第 3 条中断** | — |
| 遇错继续 | 开启开关后再跑 | 消息 4 条，#3 失败后 **#4 `SELECT 2 AS tail` 仍执行并返回 1 行** | `screenshot-navicat-messages.png` |
| 解释 EXPLAIN | 光标停第 1 行 → 解释 | **不污染编辑器脚本**，返回 `QUERY PLAN` 3 行（Sort / Sort Key / Seq Scan） | — |
| 美化 SQL | 菜单 → 美化 SQL | 4 句按语句分段、关键字大写、缩进对齐，语法无损坏 | — |
| 导出 | 数据表 / 结果区 → 导出 | 对话框含 CSV/TSV/JSON/MD/SQL 五种格式、范围、文件名、默认目录、完整路径、包含表头、内容预览、复制 / 导出文件 | `screenshot-navicat-export.png` |
| 标签缓存 | LocalPostgres → Redis → 切回 | 「查询 1」「users 表」「users 信息」三个标签、SQL 内容与 EXPLAIN 结果全部保留 | — |
| Redis 工作区 | 刷新 Key 列表、点 Key | `db0` 下列 5 个 Key 及类型徽标；hash 显示「永久」+ JSON 值，string 显示 `TTL 3557s` + 值，均可复制 | `screenshot-navicat-redis.png` |
| 暗色主题 | 顶栏切换 | 三层表面色、品牌色、类型色、连接树、编辑器、结果网格全部正常；下拉框不再有 UA 白底 | `screenshot-navicat-dark.png` |

**构建与测试**

| 项 | 命令 | 结果 |
|----|------|------|
| 前端构建 | `pnpm build` | 通过（`✓ built`，仅 Monaco `SqlEditor` chunk 4,255 kB 的既有体积告警） |
| 后端测试 | `cargo test --quiet` | `7 passed; 0 failed`（既有 `type_name` dead_code warning，不影响） |

---

## 四、本轮验证发现并修复的缺陷

1. **「列」下拉菜单残留（阻断交互）**
   打开列菜单后点「导出」，菜单不收起，浮在弹窗背景上；后续点击还会被菜单吞掉，导致误隐藏 `id` 列、单元格详情弹窗打不开。
   根因：`columnsOpen` 只有按钮 toggle，没有点击外部 / Escape 收起逻辑。
   修复：`DataTable` 加 `pickerRef` + `mousedown` / `keydown` 监听，点击浮层外或按 Escape 即收起；`Sidebar` 右键菜单、`Workspace` 运行下拉已有同类逻辑，**`Workspace` 顺手补上 Escape**。

2. **消息页「返回 N 行」重复渲染**
   后端 `QueryResult.message` 已含「返回 2 行」/「执行成功，影响 N 行」，`ResultPanel` 又追加了一遍。
   修复：仅在 `log.message` 未包含「影响」/「返回」时才补充对应 span。

3. **部分成功时状态栏误报「全部执行失败」**
   「遇错继续」模式下第 4 条成功，状态栏仍显示「全部 SQL 执行失败」；且 `firstError` 会被后续失败覆盖，丢失首因。
   修复：`Workspace.execute()` 统计 `failed = logs.filter(l => !l.ok).length`，状态栏改为「N 条语句中 M 条失败 · …ms（遇错已继续 / 已中断）」；`firstError` 改为只记第一条错误；查询历史 `ok` 改按 `failed === 0` 判定。

4. **暗色主题下原生 `select` 白底**
   WebKit 用 UA 样式覆盖 `background`，「100 行/页」在暗色下是白底浅字黑箭头，对比度失效。
   修复：`:root` / `[data-theme="dark"]` 分别声明 `color-scheme: light/dark`（同时修正滚动条、原生控件）；`select` 加 `appearance: none` + 内联 SVG 自绘箭头 + `option` 配色；`.result-subbar select` 同步右 padding。亮 / 暗主题均已回归验证。

5. **（前序修复，本轮回归确认）切换连接丢标签 / 请求重放**
   `docCache` 按连接缓存文档，`consumeOpenRequest()` / `consumeInsertRequest()` 把打开请求当事件消费，避免 `SqlWorkspace` 卸载重挂载时重放。

---

## 五、未纳入范围与遗留事项

| 项 | 说明 |
|----|------|
| **路线 B（可编辑网格）** | 行编辑、事务状态、批量提交、`apply_row_changes` 命令与安全评审均未实现；本次严格只读，符合路线 A 决策 |
| 外键 / 依赖 页签 | 主区对象信息里已预留位置并置灰，待后端补 `information_schema` 约束与依赖查询 |
| 结果固定（pin） | 已实现标签 pin（执行时新建标签承载新结果），但**单标签内多结果集并排**尚未做 |
| 版本号 | 本改造提交时仍为 `0.1.2`；随后单独提交 `c50e95f` 将 `package.json` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock` 对齐 `0.1.3`，并打 `v0.1.3` 正式发行四平台安装包 |
| 设计稿与源码 | v1 / v2 设计稿与 `DevHub-UI-设计规范.md` 放在 `/workspace` 根目录，刻意不进 git 仓库；渲染出的效果图见 `/workspace/DevHub-UI-效果图/` |
| 历史遗留 | v0.1.0 旧草稿 Release 待清理；AppImage ≈ 81 MB 超出 PRD ≤30 MB 口径需评审；两个明文 PAT 建议 Revoke；Windows 实机「只有一个窗口」仍待人工验收；`v0.1.3` 仍带 `prerelease: true` |

---

## 六、截图索引

| 文件 | 内容 |
|------|------|
| `screenshot-navicat-single-click.png` | 单击只选中、不打开数据表 |
| `screenshot-navicat-table-view.png` | 双击打开只读数据表 |
| `screenshot-navicat-object-columns.png` | 对象信息 · 字段页 |
| `screenshot-navicat-object-ddl.png` | 对象信息 · DDL 页 |
| `screenshot-navicat-object-indexes.png` | 对象信息 · 索引页 |
| `screenshot-navicat-exec-menu.png` | 运行 + ▾ 下拉菜单 |
| `screenshot-navicat-messages.png` | 遇错继续的 4 条执行日志 |
| `screenshot-navicat-export.png` | 导出对话框 |
| `screenshot-navicat-redis.png` | Redis 连接树与 Key 值详情 |
| `screenshot-navicat-dark.png` | 暗色主题全貌 |
