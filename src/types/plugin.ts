/**
 * DevHub 插件契约 v0.1
 *
 * 所有连接能力与工具能力均通过此契约注册。
 * 内置能力（MySQL / PostgreSQL / Redis）与第三方插件使用同一套接口。
 */

export type Capability = "connection" | "tool" | "command";

export interface PluginMeta {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  permissions: Permission[];
}

export type Permission = "network" | "filesystem" | "clipboard" | "shell";

/** 连接适配器契约 —— Rust 侧 ConnectionAdapter 的 TS 镜像 */
export interface ConnectionAdapterContract {
  typeName: string;
  displayName: string;
  defaultPort: number;
  fields: AdapterField[];
  test: (config: AdapterConfig) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
}

export interface AdapterField {
  key: string;
  label: string;
  type: "text" | "password" | "number" | "select";
  required: boolean;
  default?: string | number;
  options?: { value: string; label: string }[];
}

export interface AdapterConfig {
  host: string;
  port: number;
  database?: string;
  username?: string;
  password?: string;
  [key: string]: unknown;
}

/** 工具页契约 */
export interface ToolContract {
  id: string;
  name: string;
  icon?: string;
  render: () => unknown;
}

/** 命令契约 */
export interface CommandContract {
  id: string;
  title: string;
  shortcut?: string;
  execute: () => void | Promise<void>;
}

/** 插件入口 */
export interface DevHubPlugin {
  meta: PluginMeta;
  adapters?: ConnectionAdapterContract[];
  tools?: ToolContract[];
  commands?: CommandContract[];
  onLoad?: () => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
}

/** 插件注册中心接口 */
export interface PluginRegistry {
  register(plugin: DevHubPlugin): void;
  unregister(pluginId: string): void;
  list(): PluginMeta[];
  getAdapters(): ConnectionAdapterContract[];
  getTools(): ToolContract[];
  getCommands(): CommandContract[];
}
