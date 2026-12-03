export type ConnectionType = "mysql" | "postgres" | "redis";

export interface ConnectionConfig {
  id: string;
  name: string;
  connection_type: ConnectionType;
  host: string;
  port: number;
  database: string | null;
  username: string | null;
  has_password: boolean;
  group_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConnectionInput {
  name: string;
  connection_type: ConnectionType;
  host: string;
  port: number;
  database: string | null;
  username: string | null;
  password: string | null;
  group_name: string | null;
}

export interface TestResult {
  success: boolean;
  message: string;
  latency_ms: number;
}

export interface ConnectionStatus {
  id: string;
  online: boolean;
  message: string;
}

export interface TableInfo {
  name: string;
  schema_name: string | null;
  row_count: number | null;
}

export type ObjectType = "table" | "view" | "procedure" | "function";

export interface DbObject {
  name: string;
  schema_name: string | null;
  object_type: ObjectType | string;
  row_count: number | null;
}

export interface ColumnInfo {
  name: string;
  data_type: string;
  nullable: boolean;
  is_primary_key: boolean;
  default_value: string | null;
  comment: string | null;
  extra: string | null;
  ordinal: number;
}

export interface IndexInfo {
  name: string;
  columns: string[];
  unique: boolean;
  primary: boolean;
  index_type: string;
  definition: string | null;
}

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  row_count: number;
  elapsed_ms: number;
  truncated: boolean;
  affected_rows: number | null;
  message: string | null;
}

export interface RedisKeyInfo {
  key: string;
  key_type: string;
  ttl: number;
  size: number | null;
}

export interface RedisValue {
  key: string;
  key_type: string;
  ttl: number;
  value: unknown;
}

export type ConnectionGroup = Record<string, ConnectionConfig[]>;

/** 一次语句执行的记录，用于「消息」页 */
export interface StatementLog {
  sql: string;
  ok: boolean;
  message: string;
  elapsed_ms: number;
  row_count: number;
  affected_rows: number | null;
}

/** 查询历史条目（按连接隔离，存 localStorage） */
export interface HistoryEntry {
  id: string;
  sql: string;
  at: number;
  ok: boolean;
  elapsed_ms: number;
  row_count: number;
}
