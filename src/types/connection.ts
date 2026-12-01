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

export interface ColumnInfo {
  name: string;
  data_type: string;
  nullable: boolean;
  is_primary_key: boolean;
}

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  row_count: number;
  elapsed_ms: number;
  truncated: boolean;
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
