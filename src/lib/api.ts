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
  DbObject,
  IndexInfo,
} from "../types/connection";

/** 浏览器预览降级：无 Tauri 宿主时返回空值，方便纯前端调试 UI */
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const EMPTY_RESULT: QueryResult = {
  columns: [], rows: [], row_count: 0, elapsed_ms: 0,
  truncated: false, affected_rows: null, message: null,
};

function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    const empty: Record<string, unknown> = {
      list_connections: [], active_connections: [], list_tables: [], list_objects: [],
      describe_table: [], get_table_indexes: [], get_object_ddl: "",
      preview_table: EMPTY_RESULT, execute_sql: EMPTY_RESULT, scan_redis_keys: [],
      export_default_dir: "", export_data: "",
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
  listObjects: (id: string) => invoke<DbObject[]>("list_objects", { id }),
  describeTable: (id: string, table: string) => invoke<ColumnInfo[]>("describe_table", { id, table }),
  getObjectDdl: (id: string, name: string, objectType: string) =>
    invoke<string>("get_object_ddl", { id, name, objectType }),
  getTableIndexes: (id: string, table: string) =>
    invoke<IndexInfo[]>("get_table_indexes", { id, table }),
  previewTable: (id: string, table: string, limit?: number) =>
    invoke<QueryResult>("preview_table", { id, table, limit }),
  executeSql: (id: string, sql: string) => invoke<QueryResult>("execute_sql", { id, sql }),

  scanRedisKeys: (id: string, pattern?: string, count?: number) =>
    invoke<RedisKeyInfo[]>("scan_redis_keys", { id, pattern, count }),
  getRedisValue: (id: string, key: string) => invoke<RedisValue>("get_redis_value", { id, key }),

  exportDefaultDir: () => invoke<string>("export_default_dir"),
  exportData: (path: string, content: string) => invoke<string>("export_data", { path, content }),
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
