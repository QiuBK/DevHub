use async_trait::async_trait;
use sqlx::{postgres::PgPool, postgres::PgPoolOptions, Column, Row};
use std::time::{Duration, Instant};

use crate::adapter::ConnectionAdapter;
use crate::error::{AppError, AppResult};
use crate::models::{ColumnInfo, QueryResult, TableInfo};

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

fn row_to_json(row: &sqlx::postgres::PgRow) -> Vec<serde_json::Value> {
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
        let rows = sqlx::query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .map(|r| TableInfo { name: r.get(0), schema_name: Some("public".to_string()), row_count: None })
            .collect())
    }

    async fn describe_table(&self, table: &str) -> AppResult<Vec<ColumnInfo>> {
        let rows = sqlx::query(
            "SELECT c.column_name, c.data_type, c.is_nullable,
                    CASE WHEN EXISTS (
                        SELECT 1 FROM information_schema.table_constraints tc
                        JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
                        WHERE tc.table_name = c.table_name AND tc.constraint_type = 'PRIMARY KEY'
                        AND kcu.column_name = c.column_name
                    ) THEN 'PRI' ELSE '' END AS col_key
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
                name: r.get(0),
                data_type: r.get(1),
                nullable: r.get::<String, _>(2).eq_ignore_ascii_case("YES"),
                is_primary_key: r.get::<String, _>(3) == "PRI",
            })
            .collect())
    }

    async fn preview_table(&self, table: &str, limit: usize) -> AppResult<QueryResult> {
        let safe_table = table.replace('"', "\"\"");
        let sql = format!("SELECT * FROM \"{}\" LIMIT {}", safe_table, limit.min(1000));
        self.execute_sql(&sql).await
    }

    async fn execute_sql(&self, sql: &str) -> AppResult<QueryResult> {
        let start = Instant::now();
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
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adapter::ConnectionAdapter;

    #[tokio::test]
    async fn test_postgres_query_value_types() {
        // 演示库凭据从环境变量读取；服务不可用时自动跳过，不影响 CI
        let user = std::env::var("DEVHUB_TEST_PG_USER").unwrap_or_else(|_| "postgres".into());
        let pass = std::env::var("DEVHUB_TEST_PG_PASSWORD").unwrap_or_default();
        let adapter = match PostgresAdapter::connect("127.0.0.1", 5432, Some("devhub_demo"), Some(&user), Some(&pass)).await {
            Ok(a) => a,
            Err(e) => { println!("[跳过] 演示 PostgreSQL 不可用: {}", e); return; }
        };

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
}
