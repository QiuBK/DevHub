import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import type {
  ConnectionConfig,
  ConnectionInput,
  ConnectionStatus,
  QueryResult,
  RedisKeyInfo,
  RedisValue,
  TableInfo,
  TestResult,
  ColumnInfo,
} from "../types/connection";

/** 浏览器预览降级：无 Tauri 宿主时返回空值，方便纯前端调试 UI */
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    const empty: Record<string, unknown> = {
      list_connections: [], active_connections: [], list_tables: [],
      describe_table: [], preview_table: { columns: [], rows: [], row_count: 0, elapsed_ms: 0, truncated: false },
      scan_redis_keys: [],
    };
    if (cmd in empty) return Promise.resolve(empty[cmd] as T);
    return Promise.reject(`当前为浏览器预览模式，命令 ${cmd} 需要 Tauri 宿主`);
  }
  return tauriInvoke<T>(cmd, args);
}

export const api = {
  listConnections: () => invoke<ConnectionConfig[]>("list_connections"),
  testConnection: (input: ConnectionInput) => invoke<TestResult>("test_connection", { input }),
  saveConnection: (input: ConnectionInput) => invoke<ConnectionConfig>("save_connection", { input }),
  updateConnection: (id: string, input: ConnectionInput) =>
    invoke<ConnectionConfig>("update_connection", { id, input }),
  deleteConnection: (id: string) => invoke<void>("delete_connection", { id }),
  connect: (id: string) => invoke<ConnectionStatus>("connect", { id }),
  disconnect: (id: string) => invoke<void>("disconnect", { id }),
  activeConnections: () => invoke<string[]>("active_connections"),
  listTables: (id: string) => invoke<TableInfo[]>("list_tables", { id }),
  describeTable: (id: string, table: string) => invoke<ColumnInfo[]>("describe_table", { id, table }),
  previewTable: (id: string, table: string, limit?: number) =>
    invoke<QueryResult>("preview_table", { id, table, limit }),
  executeSql: (id: string, sql: string) => invoke<QueryResult>("execute_sql", { id, sql }),
  scanRedisKeys: (id: string, pattern?: string, count?: number) =>
    invoke<RedisKeyInfo[]>("scan_redis_keys", { id, pattern, count }),
  getRedisValue: (id: string, key: string) => invoke<RedisValue>("get_redis_value", { id, key }),
};

export function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

/** 把前端异常写入本地日志：Windows 发布版没有控制台，console.error 用户看不到。 */
export function reportError(scope: string, err: unknown): void {
  const text = `[${scope}] ${errorMessage(err)}`;
  console.error("[DevHub]", text);
  if (isTauri()) {
    void tauriInvoke("log_frontend_error", { message: text }).catch(() => {});
  }
}
