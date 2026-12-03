# DevHub v0.1.2 发版说明

> 发行日期：2026-12-03
> 标签：`v0.1.2`（指向 `7bb4027`，`main` 分支）
> 状态：**正式发行（非草稿）** · `prerelease: true`
> 下载地址：<https://github.com/QiuBK/DevHub/releases/tag/v0.1.2>

---

## 一、发版流程

`v0.1.2` 的版本对齐提交推送 `main` 后，创建 annotated tag 并推送 `refs/tags/v0.1.2`。`.github/workflows/release.yml` 的触发条件为 `push.tags: ["v*"]`，且已配置为：

```yaml
releaseDraft: false   # 直接正式发行，不再生成草稿
prerelease: true
```

因此访客无需登录即可在 Releases 页看到并下载安装包（匿名调用 `GET /repos/QiuBK/DevHub/releases/tags/v0.1.2` 返回 `200` 且 `draft: false`）。

推送过程中前两次请求遇到代理 `502`，沿用已验证的网络参数（强制 `HTTP/1.1`、`http.postBuffer=1048576`、最多 3 次重试）后第三次成功。

---

## 二、四平台安装包（9 个产物）

| 平台 | 产物 | 体积 |
|------|------|------|
| Linux x64 | `DevHub_0.1.2_amd64.deb` | 6.6 MB |
| Linux x64 | `DevHub-0.1.2-1.x86_64.rpm` | 6.6 MB |
| Linux x64 | `DevHub_0.1.2_amd64.AppImage` | 81.3 MB |
| Windows x64 | `DevHub_0.1.2_x64_en-US.msi` | 6.6 MB |
| Windows x64 | `DevHub_0.1.2_x64-setup.exe` | 5.6 MB |
| macOS Intel | `DevHub_0.1.2_x64.dmg` | 6.1 MB |
| macOS Intel | `DevHub_x64.app.tar.gz` | 6.1 MB |
| macOS Apple Silicon | `DevHub_0.1.2_aarch64.dmg` | 6.0 MB |
| macOS Apple Silicon | `DevHub_aarch64.app.tar.gz` | 6.0 MB |

> AppImage 81.3 MB 明显超出 PRD 中「≤30 MB」的口径，主要来自 WebKitGTK 运行时与打包方式，需单独评审优化；deb / rpm / msi / dmg 均在 6 MB 量级。

---

## 三、本版包含的内容

### 体验版反馈 7 项修复

1. SQL 编辑器多标签（新增 / 关闭 / 重命名 + `⌘/Ctrl+T`、`⌘/Ctrl+W`）
2. SQL 脚本按「全部 / 选中文本 / 光标所在语句」执行，多语句逐条汇总，DML/DDL 返回影响行数
3. 查询结果导出 CSV / TSV / JSON / Markdown / SQL INSERT，支持目录与完整路径编辑、内容预览、仅复制内容
4. 单击表 / 视图即执行默认查询（安全引用标识符，默认 `LIMIT 100`）
5. 对象详情三页签：字段（类型 / 可空 / 默认值 / 主键）、索引、DDL
6. 数据库对象树显示表 / 视图 / 存储过程 / 函数四类，支持筛选、折叠与右键菜单
7. 修复连接表单鼠标拉选文本误关弹窗（遮罩按下与松开双判定）

### 额外完善

查询历史（按连接隔离、去重、清空）、结果筛选与分页、消息页、单元格详情、CSV/JSON 复制、SQL 格式化与注释切换、对象名/字段补全、右键 7 项菜单、全局快捷键、Redis 值复制、统一弹窗 `Esc` 关闭。

### 验证期间额外修复的 3 个缺陷

- `get_object_ddl` 参数名 `object_type` / `objectType` 不匹配导致 DDL 获取失败
- 导出对话框缺少 `Escape` 关闭（已下沉到统一 `ModalOverlay`）
- 对象树右键菜单弹出即消失（`contextmenu` 冒泡被关闭监听吃掉，补 `stopPropagation()`）

详细逐项说明与 GUI 验证截图见 [FEATURE-体验版反馈功能增强.md](FEATURE-体验版反馈功能增强.md)。

---

## 四、验证结果

| 项目 | 结果 |
|------|------|
| `cargo check --all-targets` | 通过（仅既有 deprecation / dead_code 警告） |
| `cargo test` | 7 passed / 0 failed |
| `cargo test`（带 MySQL 密码） | 7 passed / 0 failed |
| `pnpm build` | 通过（`✓ built`；Monaco chunk 4.25 MB 体积告警为已知项） |
| SQL / 导出逻辑断言 | 分句、光标语句、格式化、PG dollar quoting、五种序列化全部通过 |
| GUI 端到端（Xvfb + xdotool） | 7 项反馈逐项验证通过，14 张截图归档于 `docs/` |
| CI（`main`） | `7bb4027` success；`4242439`、`e1801a1` 均 success |
| Release（四平台矩阵） | Linux / macOS Intel / macOS Apple Silicon / Windows 产物全部上传，共 9 个 |
| 导出落盘 | `/root/.devhub/exports/query_result_20261203-103818.csv` 内容正确 |

---

## 五、升级与已知限制

- **覆盖安装**：v0.1.0 / v0.1.1 用户可直接安装新包；连接配置保存在 `%APPDATA%\DevHub`（Windows）或 `~/.devhub`（Linux/macOS），升级不会丢失。
- **prerelease 标记**：本版仍带预发布标记，正式 GA 时可去掉 `release.yml` 中的 `prerelease: true`。
- **AppImage 体积**：81.3 MB 超出 PRD 口径，需评审。
- **Windows 实机验收**：v0.1.1 的双窗口、关控制台不连带退出、凭据持久化等修复仍建议在真实 Windows 机器上复验；本轮 GUI 验证在 Linux/Xvfb 下完成。
- **MySQL GUI 路径**：MySQL 侧由集成测试覆盖，GUI 截图主要来自 PostgreSQL 演示库。
- **安全收尾**：此前对话中出现的两个明文 PAT 建议尽快 Revoke / 重新签发；v0.1.0 旧草稿 Release 建议清理。
