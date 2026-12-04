# DevHub v0.1.3 发版说明

> 发行日期：2026-12-04
> 标签：`v0.1.3`（指向 `c50e95f`，`main` 分支）
> 状态：**正式发行（非草稿）** · `prerelease: true`
> 下载地址：<https://github.com/QiuBK/DevHub/releases/tag/v0.1.3>

---

## 一、发版流程

1. **版本对齐**：单独提交 `c50e95f`，把 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json` 四处版本号从 `0.1.2` 对齐到 `0.1.3`；`cargo check --quiet` 验证 lock 与 manifest 一致（仅既有 `type_name` dead_code 警告）。
2. **打标签**：创建 annotated tag `v0.1.3`，tag message 记录本版范围与验证结论。
3. **推送**：一次推送 `main:main` 与 `refs/tags/v0.1.3`。沿用已验证的网络参数（强制 `HTTP/1.1`、`http.postBuffer=1048576`）；会话中留存的第一个 PAT 已失效（`Invalid username or token`），第二个仍有效，推送一次成功：

   ```text
   4ee5a50..c50e95f  main -> main
    * [new tag]         v0.1.3 -> v0.1.3
   ```

4. **触发构建**：`.github/workflows/release.yml` 的触发条件为 `push.tags: ["v*"]`，配置保持

   ```yaml
   releaseDraft: false   # 直接正式发行，不再生成草稿
   prerelease: true
   ```

   因此访客无需登录即可在 Releases 页看到并下载安装包（匿名调用 `GET /repos/QiuBK/DevHub/releases/tags/v0.1.3` 返回 `200` 且 `draft: false`）。

> `main` 比 `v0.1.3` 多一个纯文档提交（本说明、README 最新版本入口、改造说明的版本状态修订），**安装包内容不受影响**。

---

## 二、四平台安装包

Release workflow `47290737802` 于 2026-12-04 07:37:40 UTC 触发，约 11 分钟后 `completed / success`，四个 matrix job 全部成功（Windows x64、Linux x64、macOS Intel、macOS Apple Silicon）。共 **9 个产物**：

| 平台 | 产物 | 体积 |
|------|------|------|
| Linux x64 | `DevHub_0.1.3_amd64.deb` | 6.63 MB |
| Linux x64 | `DevHub-0.1.3-1.x86_64.rpm` | 6.64 MB |
| Linux x64 | `DevHub_0.1.3_amd64.AppImage` | 81.30 MB |
| Windows x64 | `DevHub_0.1.3_x64_en-US.msi` | 6.60 MB |
| Windows x64 | `DevHub_0.1.3_x64-setup.exe` | 5.55 MB |
| macOS Intel | `DevHub_0.1.3_x64.dmg` | 6.11 MB |
| macOS Intel | `DevHub_x64.app.tar.gz` | 6.10 MB |
| macOS Apple Silicon | `DevHub_0.1.3_aarch64.dmg` | 5.97 MB |
| macOS Apple Silicon | `DevHub_aarch64.app.tar.gz` | 5.96 MB |

> AppImage 81.30 MB 明显超出 PRD 中「≤30 MB」的口径，主要来自 WebKitGTK 运行时与打包方式，需单独评审优化；deb / rpm / msi / dmg 均在 6 MB 量级。

---

## 三、本版包含的内容

Navicat 式界面改造（**路线 A：只读看数据**），依据用户拍板 `1.A。2.保留。3.双击` 落地 v2 设计稿 P0：

| 决策 | 落地 |
|------|------|
| **1. A（只读）** | 新增独立 `DataTable` 只读视图，复用既有 `preview_table`，**未新增任何写库 / 事务命令**；底部明确标注「只读模式」 |
| **2. 保留品牌色** | `--primary` 仍是 `#3b82f6`（暗色 `#60a5fa`），只扩展三层表面色、warning / info 与数据类型色 |
| **3. 双击** | 单击只选中，双击表 / 视图才打开数据表；移除旧的「单击即预览」 |

### 主要能力

- 左侧**四级连接树**（连接 → 库/模式 → 对象分组 → 对象；Redis 为连接 → db0 → Key），单击选中、双击打开；右键 6 项（打开数据表、对象信息、生成 SELECT、复制对象名 / DDL、刷新）
- 主区**多文档标签**（查询 / 数据表 / 对象信息），pin、双击重命名、按连接 `docCache` 缓存，切换 SQL ↔ Redis 连接后标签不丢
- **「运行 + ▾」下拉**：运行（选中优先）、运行已选择的、运行当前语句、运行全部脚本、遇到错误时继续、解释（EXPLAIN）、美化 SQL
- 新增只读 `DataTable`：行筛选、列头排序、列显隐、单元格详情、TSV 复制、导出对话框、刷新
- 对象信息主区化：DDL / 字段 / 索引三页，外键 / 依赖预留置灰
- 结果网格按数据类型着色与列头类型图标，统一 `.notice-bar` 消息条，平台快捷键 `⌘ / Ctrl` 自适应（`Kbd` 组件）

### GUI 验证期间发现并修复的 5 个缺陷

1. **列下拉菜单不收起**（阻断级）：打开导出对话框后菜单残留并吞掉点击，导致误隐藏 `id` 列、单元格弹窗打不开 → `DataTable` 补点击外部 / Escape 收起。
2. **消息页「返回 N 行」重复渲染**：后端 `QueryResult.message` 已含该文案，前端又追加一遍 → 改为仅在 message 未涵盖时补充。
3. **部分成功时状态栏误报「全部执行失败」**：遇错继续场景措辞错误，且 `firstError` 被后续错误覆盖 → 改为「N 条中 M 条失败（遇错已继续 / 已中断）」，只保留首因。
4. **暗色主题下原生 `select` 白底**：`100 行/页` 下拉为 UA 白底浅字 → `color-scheme` + `appearance:none` 自绘箭头，亮 / 暗均回归通过。
5. 运行下拉 / 标签右键菜单补齐 Escape 收起，与其他浮层行为一致。

### 设计稿与效果图

- 可交互设计稿：`/workspace/DevHub-UI-设计稿-v2-Navicat.html`（4 视图 / 亮暗主题 / 设计标注开关）
- 设计规范：`/workspace/DevHub-UI-设计规范.md` §11
- 渲染效果图：`/workspace/DevHub-UI-效果图/`（四视图总览、单视图亮 / 暗、带标注总览）
- 设计稿与效果图放在 `/workspace` 根目录，**刻意不进 git 仓库**——它们是评审物，不是源码

> 设计稿是完整愿景，本轮只落 P0。**未包含**：路线 B（可编辑网格 / 事务提交）、表单视图、单标签内多结果集并排、外键 / 依赖页数据、AI 改写 SQL / 执行计划可视化 / 导入向导。

详细逐项说明与 10 张 GUI 验证截图见 [FEATURE-Navicat式界面改造.md](FEATURE-Navicat式界面改造.md)。

---

## 四、验证结果

| 项目 | 结果 |
|------|------|
| `cargo check --quiet`（版本对齐后） | 通过，Cargo.lock 与 manifest 一致；仅既有 `type_name` dead_code 警告 |
| `cargo test`（v0.1.3 复核） | **7 passed / 0 failed**（5.17s） |
| `pnpm build`（v0.1.3 复核） | 通过，`✓ built in 30.76s`；Monaco chunk 4,255.69 kB 体积告警为已知项 |
| SQL / 导出逻辑断言 | 分句、光标语句、格式化、PG dollar quoting、五种序列化全部通过（v0.1.2 起未改动） |
| GUI 端到端（Xvfb + xdotool） | **16 项逐视图验证通过**：单击不预览 / 双击打开、列菜单与导出、单元格详情、DDL / 索引页、运行下拉 8 项、遇错继续、EXPLAIN、美化 SQL、跨连接标签缓存、Redis 五类型、亮 / 暗主题；10 张截图归档 `docs/screenshot-navicat-*.png` |
| CI（`c50e95f` / main） | `completed success`（run `47290737292`） |
| Release（`v0.1.3`） | `completed success`（run `47290737802`）；4 个 matrix job 全部 success，9 个产物上传 |
| Release 可见性 | 匿名 `GET /repos/QiuBK/DevHub/releases/tags/v0.1.3` → `200`，`draft: false`、`prerelease: true`，9 个 assets 可下载 |

---

## 五、升级与已知限制

- **覆盖安装**：v0.1.0 / v0.1.1 / v0.1.2 用户可直接安装新包；连接配置保存在 `%APPDATA%\DevHub`（Windows）或 `~/.devhub`（Linux/macOS），升级不会丢失。
- **prerelease 标记**：本版仍带预发布标记，正式 GA 时可去掉 `release.yml` 中的 `prerelease: true`。
- **AppImage 体积**：约 81 MB，明显超出 PRD「≤30 MB」口径，主要来自 WebKitGTK 运行时与打包方式，需单独评审；deb / rpm / msi / dmg 均在 6 MB 量级。
- **Windows 实机验收**：v0.1.1 的双窗口、关控制台不连带退出、凭据持久化等修复仍建议在真实 Windows 机器上复验；本轮 GUI 验证在 Linux / Xvfb 下完成。
- **MySQL GUI 路径**：MySQL 侧由集成测试与后端命令覆盖，GUI 截图主要来自 PostgreSQL 演示库。
- **安全收尾**：此前对话中出现的两个明文 PAT 建议尽快 Revoke / 重新签发；v0.1.0 旧草稿 Release 建议清理。
