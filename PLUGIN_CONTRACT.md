# DevHub 插件契约 v0.1

> 体验版交付物：定义统一扩展接口，内置能力与第三方插件使用同一套契约。
> TypeScript 定义见 `src/types/plugin.ts`，Rust 侧对应 `src-tauri/src/adapter.rs`。

---

## 1. 设计原则

1. **一套契约**：内置能力（MySQL / PostgreSQL / Redis）与第三方插件走同一注册接口，不搞两套体系。
2. **能力分层**：插件可贡献三类能力 —— 连接适配器（connection）、工具页（tool）、命令（command）。
3. **权限显式**：插件必须声明所需权限（`network` / `filesystem` / `clipboard` / `shell`),宿主按需授权。
4. **隔离运行**：第三方插件在受限边界内运行，插件崩溃不影响核心功能。
5. **语义化版本**：契约按 semver 演进，v0.x 阶段允许破坏性变更并同步版本号。

---

## 2. 插件元信息

```ts
interface PluginMeta {
  id: string;          // 全局唯一，建议反向域名：com.example.foo
  name: string;        // 展示名称
  version: string;     // 语义化版本
  description: string;
  author?: string;
  permissions: Permission[];
}

type Permission = "network" | "filesystem" | "clipboard" | "shell";
```

---

## 3. 连接适配器契约

插件通过 `ConnectionAdapterContract` 注册新的连接类型。Rust 侧对应的 `ConnectionAdapter` trait 定义如下：

```rust
#[async_trait]
pub trait ConnectionAdapter: Send + Sync {
    fn type_name(&self) -> &'static str;
    async fn test(&self) -> AppResult<u64>;
    async fn list_tables(&self) -> AppResult<Vec<TableInfo>>;
    async fn describe_table(&self, table: &str) -> AppResult<Vec<ColumnInfo>>;
    async fn preview_table(&self, table: &str, limit: usize) -> AppResult<QueryResult>;
    async fn execute_sql(&self, sql: &str) -> AppResult<QueryResult>;
}
```

TS 镜像契约：

```ts
interface ConnectionAdapterContract {
  typeName: string;         // 如 "clickhouse"
  displayName: string;      // 如 "ClickHouse"
  defaultPort: number;
  fields: AdapterField[];   // 连接表单动态字段
  test: (config: AdapterConfig) => Promise<TestResult>;
}
```

**默认实现**：`list_tables` / `describe_table` / `preview_table` / `execute_sql` 返回空结果，插件按需覆盖。Redis 适配器即只覆盖 `test` 并通过专用命令提供 Key 浏览能力。

---

## 4. 工具页与命令契约

```ts
interface ToolContract {
  id: string;
  name: string;
  icon?: string;
  render: () => unknown;    // 返回可渲染组件
}

interface CommandContract {
  id: string;
  title: string;            // 命令面板展示标题
  shortcut?: string;        // 如 "Cmd+Shift+K"
  execute: () => void | Promise<void>;
}
```

命令会自动注册到全局命令面板（`Cmd/Ctrl + K`），无需插件单独实现搜索。

---

## 5. 插件入口与生命周期

```ts
interface DevHubPlugin {
  meta: PluginMeta;
  adapters?: ConnectionAdapterContract[];
  tools?: ToolContract[];
  commands?: CommandContract[];
  onLoad?: () => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
}
```

**生命周期**：`register` → `onLoad` → 运行 → `onUnload` → `unregister`。宿主在卸载时负责清理资源与撤销权限。

---

## 6. 注册中心

```ts
interface PluginRegistry {
  register(plugin: DevHubPlugin): void;
  unregister(pluginId: string): void;
  list(): PluginMeta[];
  getAdapters(): ConnectionAdapterContract[];
  getTools(): ToolContract[];
  getCommands(): CommandContract[];
}
```

体验版实现：注册中心接口已定义，内置能力按此契约注册；插件市场与在线安装列入二期范围。

---

## 7. 示例插件骨架

```ts
import type { DevHubPlugin } from "./types/plugin";

const clickhousePlugin: DevHubPlugin = {
  meta: {
    id: "com.example.clickhouse",
    name: "ClickHouse 适配器",
    version: "0.1.0",
    description: "为 DevHub 添加 ClickHouse 连接支持",
    author: "Example Team",
    permissions: ["network"],
  },
  adapters: [{
    typeName: "clickhouse",
    displayName: "ClickHouse",
    defaultPort: 8123,
    fields: [
      { key: "host", label: "主机地址", type: "text", required: true, default: "127.0.0.1" },
      { key: "port", label: "端口", type: "number", required: true, default: 8123 },
      { key: "database", label: "数据库名", type: "text", required: false },
      { key: "username", label: "用户名", type: "text", required: false },
      { key: "password", label: "密码", type: "password", required: false },
    ],
    test: async (config) => ({ ok: true, latencyMs: 0, message: "连接成功" }),
  }],
  onLoad() { console.log("ClickHouse 插件已加载"); },
};

export default clickhousePlugin;
```

---

## 8. 二期演进方向

- 插件市场：在线安装、版本更新、签名校验
- 沙箱隔离：第三方插件在独立 WebView / Worker 中运行
- 权限细化：连接级授权、网络白名单
- 社区提交：审核流程与分发机制
