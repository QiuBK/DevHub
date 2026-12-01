use async_trait::async_trait;
use sqlx::{mysql::MySqlPool, mysql::MySqlPoolOptions, Column, Row};
use std::time::{Duration, Instant};

use crate::adapter::ConnectionAdapter;
use crate::error::{AppError, AppResult};
use crate::models::{ColumnInfo, QueryResult, TableInfo};

pub struct MysqlAdapter {
    pool: MySqlPool,
}

impl MysqlAdapter {
    pub async fn connect(host: &str, port: u16, database: Option<&str>, username: Option<&str>, password: Option<&str>) -> AppResult<Self> {
        let db = database.unwrap_or("mysql");
        let user = username.unwrap_or("root");
        let pass = password.unwrap_or("");
        let url = format!("mysql://{}:{}@{}:{}/{}", url_encode(user), url_encode(pass), host, port, db);
        let pool = MySqlPoolOptions::new()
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
    if lower.contains("access denied") || lower.contains("authentication") || lower.contains("password") {
        AppError::AuthenticationFailed(msg)
    } else if lower.contains("timeout") || lower.contains("timed out") || lower.contains("connect") {
        AppError::ConnectionFailed(msg)
    } else {
        AppError::QueryFailed(msg)
    }
}

fn row_to_json(row: &sqlx::mysql::MySqlRow) -> Vec<serde_json::Value> {
    (0..row.len())
        .map(|i| {
            // MySQL 的 TINYINT(1)/BOOL 才当布尔；INT 等整数列必须先按整数解析，
            // 否则 try_get::<bool> 会把 1 解码成 true（导致 id 列显示 true 的 bug）
            let type_debug = format!("{:?}", row.column(i).type_info()).to_uppercase();
            // MariaDB/MySQL 的 BOOLEAN = TINYINT(1)，表现为 TYPE: TINY + MAX_SIZE: SOME(1)
            let is_bool = type_debug.contains("TYPE: TINY") && type_debug.contains("MAX_SIZE: SOME(1)");
            if is_bool {
                if let Ok(v) = row.try_get::<Option<bool>, _>(i) {
                    return v.map(serde_json::Value::Bool).unwrap_or(serde_json::Value::Null);
                }
            }
            if let Ok(v) = row.try_get::<Option<i64>, _>(i) {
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
impl ConnectionAdapter for MysqlAdapter {
    fn type_name(&self) -> &'static str {
        "mysql"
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
            "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .map(|r| TableInfo {
                name: r.get::<String, _>(0),
                schema_name: None,
                row_count: None,
            })
            .collect())
    }

    async fn describe_table(&self, table: &str) -> AppResult<Vec<ColumnInfo>> {
        let rows = sqlx::query(
            "SELECT column_name, data_type, is_nullable, column_key FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position",
        )
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.get::<String, _>(0),
                data_type: r.get::<String, _>(1),
                nullable: r.get::<String, _>(2).eq_ignore_ascii_case("YES"),
                is_primary_key: r.get::<String, _>(3) == "PRI",
            })
            .collect())
    }

    async fn preview_table(&self, table: &str, limit: usize) -> AppResult<QueryResult> {
        let safe_table = table.replace('`', "``");
        let sql = format!("SELECT * FROM `{}` LIMIT {}", safe_table, limit.min(1000));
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
    async fn test_mysql_query_value_types() {
        // 依赖本地演示数据库（scripts/demo-data.sh 启动）
        // 演示库凭据从环境变量读取，避免把本地密码写进源码；未配置时连接失败会自动跳过
        let db_user = std::env::var("DEVHUB_TEST_MYSQL_USER").unwrap_or_else(|_| "root".into());
        let db_pass = std::env::var("DEVHUB_TEST_MYSQL_PASSWORD").unwrap_or_default();
        let adapter = match MysqlAdapter::connect("127.0.0.1", 3306, Some("devhub_demo"), Some(&db_user), Some(&db_pass)).await {
            Ok(a) => a,
            Err(e) => { println!("[跳过] 演示数据库不可用: {}", e); return; }
        };
        let result = adapter.execute_sql("SELECT id, name, active FROM users ORDER BY id LIMIT 2").await.expect("查询失败");
        assert_eq!(result.row_count, 2, "应返回 2 行");

        // 修复验证：id 列必须是数字（不能是 bool/true）
        let id_val = &result.rows[0][0];
        assert!(id_val.is_number(), "id 列应为数字，实际为 {:?}", id_val);
        assert_eq!(id_val.as_i64(), Some(1), "第一行 id 应为 1");

        // active 列是 BOOLEAN，应为布尔
        let active_val = &result.rows[0][2];
        assert!(active_val.is_boolean(), "active 列应为布尔，实际为 {:?}", active_val);

        println!("[测试通过] MySQL 值类型正确: id={}, active={}, name={}", id_val, active_val, result.rows[0][1]);
    }
}
