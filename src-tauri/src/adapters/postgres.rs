use async_trait::async_trait;
use sqlx::{postgres::PgPool, postgres::PgPoolOptions, postgres::PgRow, Column, Row};
use std::time::{Duration, Instant};

use crate::adapter::{is_result_query, ConnectionAdapter};
use crate::error::{AppError, AppResult};
use crate::models::{ColumnInfo, DbObject, IndexInfo, QueryResult, TableInfo};

pub struct PostgresAdapter {
    pool: PgPool,
}

impl PostgresAdapter {
    pub async fn connect(host: &str, port: u16, database: Option<&str>, username: Option<&str>, password: Option<&str>) -> AppResult<Self> {
        let db = database.unwrap_or("postgres");
        let user = username.unwrap_or("postgres");
        let pass = password.unwrap_or("");
        let url = format!("postgresql://{}:{}@{}:{}/{}", url_encode(user), url_encode(pass), host, port, db);
        let pool = PgPoolOptions::new()
            .max_connections(3)
            .acquire_timeout(Duration::from_secs(5))
            .connect(&url)
            .await
            .map_err(|e| classify_db_error(e.to_string()))?;
        Ok(Self { pool })
    }
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn classify_db_error(msg: String) -> AppError {
    let lower = msg.to_lowercase();
    if lower.contains("password") || lower.contains("authentication") || lower.contains("role") {
        AppError::AuthenticationFailed(msg)
    } else if lower.contains("timeout") || lower.contains("timed out") || lower.contains("connect") {
        AppError::ConnectionFailed(msg)
    } else {
        AppError::QueryFailed(msg)
    }
}

/// PostgreSQL 标识符用双引号包裹；字符串字面量里的单引号要翻倍。
fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn quote_literal(name: &str) -> String {
    name.replace('\'', "''")
}

fn opt_string(row: &PgRow, i: usize) -> Option<String> {
    row.try_get::<Option<String>, _>(i).ok().flatten()
}

fn as_i32(row: &PgRow, i: usize) -> i32 {
    if let Ok(v) = row.try_get::<Option<i32>, _>(i) { return v.unwrap_or(0); }
    if let Ok(v) = row.try_get::<Option<i64>, _>(i) { return v.unwrap_or(0) as i32; }
    0
}

/// 从 `CREATE ... INDEX ... (col1, col2)` 里解析索引列。
fn parse_index_columns(def: &str) -> Vec<String> {
    let Some(open) = def.rfind('(') else { return vec![] };
    let Some(close) = def[open..].find(')') else { return vec![] };
    def[open + 1..open + close]
        .split(',')
        .map(|s| s.trim().trim_matches('"').to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn row_to_json(row: &PgRow) -> Vec<serde_json::Value> {
    (0..row.len())
        .map(|i| {
            use sqlx::Type;
            let is_bool = <bool as Type<sqlx::Postgres>>::compatible(row.column(i).type_info());
            if is_bool {
                if let Ok(v) = row.try_get::<Option<bool>, _>(i) {
                    return v.map(serde_json::Value::Bool).unwrap_or(serde_json::Value::Null);
                }
            }
            if let Ok(v) = row.try_get::<Option<i64>, _>(i) {
                return v.map(|n| serde_json::json!(n)).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<i32>, _>(i) {
                return v.map(|n| serde_json::json!(n)).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<f64>, _>(i) {
                return v.map(|n| serde_json::json!(n)).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<String>, _>(i) {
                return v.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<chrono::NaiveDateTime>, _>(i) {
                return v.map(|d| serde_json::Value::String(d.to_string())).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<chrono::NaiveDate>, _>(i) {
                return v.map(|d| serde_json::Value::String(d.to_string())).unwrap_or(serde_json::Value::Null);
            }
            if let Ok(v) = row.try_get::<Option<Vec<u8>>, _>(i) {
                return v.map(|b| serde_json::Value::String(format!("<{} bytes>", b.len()))).unwrap_or(serde_json::Value::Null);
            }
            serde_json::Value::Null
        })
        .collect()
}

#[async_trait]
impl ConnectionAdapter for PostgresAdapter {
    fn type_name(&self) -> &'static str {
        "postgres"
    }

    async fn test(&self) -> AppResult<u64> {
        let start = Instant::now();
        sqlx::query("SELECT 1")
            .fetch_one(&self.pool)
            .await
            .map_err(|e| classify_db_error(e.to_string()))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn list_tables(&self) -> AppResult<Vec<TableInfo>> {
        let objects = self.list_objects().await?;
        Ok(objects
            .into_iter()
            .filter(|o| o.object_type == "table" || o.object_type == "view")
            .map(|o| TableInfo { name: o.name, schema_name: o.schema_name, row_count: o.row_count })
            .collect())
    }

    async fn list_objects(&self) -> AppResult<Vec<DbObject>> {
        let rows = sqlx::query(
            "SELECT table_name::text, 'table'::text FROM information_schema.tables
               WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
             UNION ALL
             SELECT table_name::text, 'view'::text FROM information_schema.views WHERE table_schema = 'public'
             UNION ALL
             SELECT p.proname::text,
                    CASE WHEN p.prokind::text = 'p' THEN 'procedure'::text ELSE 'function'::text END
               FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
             ORDER BY 1, 2",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .filter_map(|r| {
                Some(DbObject {
                    name: opt_string(r, 0)?,
                    schema_name: Some("public".to_string()),
                    object_type: opt_string(r, 1).unwrap_or_else(|| "table".to_string()),
                    row_count: None,
                })
            })
            .collect())
    }

    async fn describe_table(&self, table: &str) -> AppResult<Vec<ColumnInfo>> {
        let rows = sqlx::query(
            "SELECT c.column_name::text, c.data_type::text, c.is_nullable::text,
                    c.column_default::text, ''::text AS column_comment,
                    CASE WHEN EXISTS (
                        SELECT 1 FROM information_schema.table_constraints tc
                        JOIN information_schema.key_column_usage kcu
                          ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
                        WHERE tc.table_name = c.table_name AND tc.constraint_type = 'PRIMARY KEY'
                          AND kcu.column_name = c.column_name
                    ) THEN 'PRI' ELSE '' END AS col_key,
                    ''::text AS extra, c.ordinal_position::int
             FROM information_schema.columns c
             WHERE c.table_schema = 'public' AND c.table_name = $1
             ORDER BY c.ordinal_position",
        )
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                name: opt_string(r, 0).unwrap_or_default(),
                data_type: opt_string(r, 1).unwrap_or_default(),
                nullable: opt_string(r, 2).unwrap_or_default().eq_ignore_ascii_case("YES"),
                is_primary_key: opt_string(r, 5).unwrap_or_default() == "PRI",
                default_value: opt_string(r, 3),
                comment: None,
                extra: None,
                ordinal: as_i32(r, 7),
            })
            .collect())
    }

    async fn get_object_ddl(&self, name: &str, object_type: &str) -> AppResult<String> {
        if object_type == "procedure" || object_type == "function" {
            let row = sqlx::query(
                "SELECT pg_get_functiondef(p.oid) FROM pg_proc p
                 JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = $1 LIMIT 1",
            )
            .bind(name)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| AppError::QueryFailed(e.to_string()))?;
            return Ok(row.and_then(|r| opt_string(&r, 0)).unwrap_or_default());
        }

        if object_type == "view" {
            let sql = format!(
                "SELECT pg_get_viewdef('public.{}'::regclass, true)",
                quote_literal(&name.replace('"', ""))
            );
            let row = sqlx::query(&sql)
                .fetch_optional(&self.pool)
                .await
                .map_err(|e| AppError::QueryFailed(e.to_string()))?;
            let body = row.and_then(|r| opt_string(&r, 0)).unwrap_or_default();
            return Ok(format!("CREATE OR REPLACE VIEW {} AS\n{}", quote_ident(name), body.trim_end()));
        }

        // PostgreSQL 没有 SHOW CREATE TABLE，按列 + 主键 + 索引拼一份可执行的重建语句。
        let cols = sqlx::query(
            "SELECT a.attname::text, format_type(a.atttypid, a.atttypmod)::text,
                    a.attnotnull, pg_get_expr(d.adbin, d.adrelid)::text
             FROM pg_attribute a
             JOIN pg_class c ON c.oid = a.attrelid
             JOIN pg_namespace n ON n.oid = c.relnamespace
             LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
             WHERE n.nspname = 'public' AND c.relname = $1 AND a.attnum > 0 AND NOT a.attisdropped
             ORDER BY a.attnum",
        )
        .bind(name)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;

        if cols.is_empty() {
            return Err(AppError::QueryFailed(format!("未找到表 {}", name)));
        }

        let mut lines: Vec<String> = cols
            .iter()
            .map(|r| {
                let mut line = format!("  {} {}", quote_ident(&opt_string(r, 0).unwrap_or_default()), opt_string(r, 1).unwrap_or_default());
                if let Some(default) = opt_string(r, 3) {
                    line.push_str(&format!(" DEFAULT {}", default));
                }
                if r.try_get::<bool, _>(2).unwrap_or(false) {
                    line.push_str(" NOT NULL");
                }
                line
            })
            .collect();

        let pks = sqlx::query(
            "SELECT kcu.column_name::text, tc.constraint_name::text
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             WHERE tc.table_schema = 'public' AND tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'
             ORDER BY kcu.ordinal_position",
        )
        .bind(name)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;

        if !pks.is_empty() {
            let col_list = pks.iter().filter_map(|r| opt_string(r, 0)).map(|c| quote_ident(&c)).collect::<Vec<_>>().join(", ");
            let constraint = opt_string(&pks[0], 1).unwrap_or_else(|| format!("{}_pkey", name));
            lines.push(format!("  CONSTRAINT {} PRIMARY KEY ({})", quote_ident(&constraint), col_list));
        }

        let mut ddl = format!("CREATE TABLE public.{} (\n{}\n);\n", quote_ident(name), lines.join(",\n"));

        let indexes = self.get_table_indexes(name).await?;
        for idx in indexes.iter().filter(|i| !i.primary) {
            if let Some(def) = &idx.definition {
                ddl.push_str("\n");
                ddl.push_str(def.trim_end());
                ddl.push_str(";\n");
            }
        }
        Ok(ddl.trim_end().to_string())
    }

    async fn get_table_indexes(&self, table: &str) -> AppResult<Vec<IndexInfo>> {
        let rows = sqlx::query(
            "SELECT indexname::text, indexdef::text FROM pg_indexes
             WHERE schemaname = 'public' AND tablename = $1 ORDER BY indexname",
        )
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        let mut result: Vec<IndexInfo> = rows
            .iter()
            .filter_map(|r| {
                let name = opt_string(r, 0)?;
                let def = opt_string(r, 1).unwrap_or_default();
                let upper = def.to_uppercase();
                Some(IndexInfo {
                    primary: name.ends_with("_pkey") || upper.contains("PRIMARY KEY"),
                    unique: upper.contains(" UNIQUE "),
                    columns: parse_index_columns(&def),
                    name,
                    index_type: if upper.contains("USING BTREE") { "BTREE".to_string() } else { "INDEX".to_string() },
                    definition: Some(def),
                })
            })
            .collect();
        result.sort_by_key(|i| !i.primary);
        Ok(result)
    }

    async fn preview_table(&self, table: &str, limit: usize) -> AppResult<QueryResult> {
        let sql = format!("SELECT * FROM public.{} LIMIT {}", quote_ident(table), limit.min(1000));
        self.execute_sql(&sql).await
    }

    async fn execute_sql(&self, sql: &str) -> AppResult<QueryResult> {
        let start = Instant::now();
        if is_result_query(sql) {
            let rows = sqlx::query(sql)
                .fetch_all(&self.pool)
                .await
                .map_err(|e| AppError::QueryFailed(e.to_string()))?;
            let columns: Vec<String> = rows
                .first()
                .map(|r| r.columns().iter().map(|c| c.name().to_string()).collect())
                .unwrap_or_default();
            let data: Vec<Vec<serde_json::Value>> = rows.iter().map(row_to_json).collect();
            let row_count = data.len();
            Ok(QueryResult {
                columns,
                rows: data,
                row_count,
                elapsed_ms: start.elapsed().as_millis() as u64,
                truncated: row_count >= 1000,
                affected_rows: None,
                message: Some(format!("返回 {} 行", row_count)),
            })
        } else {
            let result = sqlx::query(sql)
                .execute(&self.pool)
                .await
                .map_err(|e| AppError::QueryFailed(e.to_string()))?;
            let affected = result.rows_affected();
            Ok(QueryResult {
                columns: vec![],
                rows: vec![],
                row_count: 0,
                elapsed_ms: start.elapsed().as_millis() as u64,
                truncated: false,
                affected_rows: Some(affected),
                message: Some(format!("执行成功，影响 {} 行", affected)),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adapter::ConnectionAdapter;

    async fn demo_adapter() -> Option<PostgresAdapter> {
        let user = std::env::var("DEVHUB_TEST_PG_USER").unwrap_or_else(|_| "postgres".into());
        let pass = std::env::var("DEVHUB_TEST_PG_PASSWORD").unwrap_or_default();
        match PostgresAdapter::connect("127.0.0.1", 5432, Some("devhub_demo"), Some(&user), Some(&pass)).await {
            Ok(a) => Some(a),
            Err(e) => { println!("[跳过] 演示 PostgreSQL 不可用: {}", e); None }
        }
    }

    #[tokio::test]
    async fn test_postgres_query_value_types() {
        let Some(adapter) = demo_adapter().await else { return };

        let latency = adapter.test().await.expect("连接测试失败");
        assert!(latency < 1000, "测试连接延迟应小于 1s");

        let tables = adapter.list_tables().await.expect("列出表失败");
        assert!(tables.iter().any(|t| t.name == "users"), "应包含 users 表");

        let cols = adapter.describe_table("users").await.expect("读取字段失败");
        assert!(cols.iter().any(|c| c.name == "id"), "应包含 id 字段");

        let result = adapter.execute_sql("SELECT id, name, active FROM users ORDER BY id").await.expect("查询失败");
        assert_eq!(result.row_count, 2, "演示库应有 2 行");
        assert!(result.rows[0][0].is_number(), "id 应为数字，实际 {:?}", result.rows[0][0]);
        assert!(result.rows[0][2].is_boolean(), "active 应为布尔，实际 {:?}", result.rows[0][2]);

        println!("[测试通过] PostgreSQL 连接/库表树/字段/值类型正确，{} 行", result.row_count);
    }

    #[tokio::test]
    async fn test_postgres_objects_ddl_and_indexes() {
        let Some(adapter) = demo_adapter().await else { return };
        let objects = adapter.list_objects().await.expect("列出对象失败");
        assert!(objects.iter().any(|o| o.name == "users" && o.object_type == "table"), "应包含 users 表");

        let ddl = adapter.get_object_ddl("users", "table").await.expect("读取 DDL 失败");
        assert!(ddl.to_uppercase().contains("CREATE TABLE"), "DDL 应包含 CREATE TABLE");

        let indexes = adapter.get_table_indexes("users").await.expect("读取索引失败");
        assert!(indexes.iter().any(|i| i.primary), "应包含主键索引");

        let write = adapter.execute_sql("UPDATE users SET name = name WHERE 1 = 0").await.expect("执行 DML 失败");
        assert_eq!(write.affected_rows, Some(0), "非查询语句应返回影响行数");

        println!("[测试通过] PostgreSQL 对象/DDL/索引/DML: {} 个对象, {} 个索引", objects.len(), indexes.len());
    }
}
