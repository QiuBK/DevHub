use async_trait::async_trait;
use sqlx::{mysql::MySqlPool, mysql::MySqlPoolOptions, mysql::MySqlRow, Column, Row};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use crate::adapter::{is_result_query, ConnectionAdapter};
use crate::error::{AppError, AppResult};
use crate::models::{ColumnInfo, DbObject, IndexInfo, QueryResult, TableInfo};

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

/// 标识符一律用反引号包裹并转义内部反引号，避免表名/视图名含特殊字符时出错。
fn quote(name: &str) -> String {
    format!("`{}`", name.replace('`', "``"))
}

fn opt_string(row: &MySqlRow, i: usize) -> Option<String> {
    row.try_get::<Option<String>, _>(i).ok().flatten()
}

fn as_i32(row: &MySqlRow, i: usize) -> i32 {
    if let Ok(v) = row.try_get::<Option<i64>, _>(i) { return v.unwrap_or(0) as i32; }
    if let Ok(v) = row.try_get::<Option<u64>, _>(i) { return v.unwrap_or(0) as i32; }
    if let Ok(v) = row.try_get::<Option<i32>, _>(i) { return v.unwrap_or(0); }
    0
}

/// 从 SHOW CREATE 的结果行里找出以 CREATE 开头的那一列。
fn extract_ddl(row: &MySqlRow) -> String {
    for i in 0..row.len() {
        if let Some(s) = opt_string(row, i) {
            if s.trim_start().to_uppercase().starts_with("CREATE") {
                return s;
            }
        }
    }
    String::new()
}

fn row_to_json(row: &MySqlRow) -> Vec<serde_json::Value> {
    (0..row.len())
        .map(|i| {
            // MySQL 的 TINYINT(1)/BOOL 才当布尔；INT 等整数列必须先按整数解析，
            // 否则 try_get::<bool> 会把 1 解码成 true（导致 id 列显示 true 的 bug）
            let type_debug = format!("{:?}", row.column(i).type_info()).to_uppercase();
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
        let objects = self.list_objects().await?;
        Ok(objects
            .into_iter()
            .filter(|o| o.object_type == "table" || o.object_type == "view")
            .map(|o| TableInfo { name: o.name, schema_name: o.schema_name, row_count: o.row_count })
            .collect())
    }

    async fn list_objects(&self) -> AppResult<Vec<DbObject>> {
        // 表 / 视图 / 存储过程 / 函数一次性列出，避免用户「看不到视图」。
        let rows = sqlx::query(
            "SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = DATABASE()
             UNION ALL
             SELECT routine_name, routine_type FROM information_schema.routines WHERE routine_schema = DATABASE()
             ORDER BY 1, 2",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;

        Ok(rows
            .iter()
            .filter_map(|r| {
                let name = opt_string(r, 0)?;
                let raw = opt_string(r, 1).unwrap_or_default().to_uppercase();
                let object_type = match raw.as_str() {
                    "VIEW" | "SYSTEM VIEW" => "view",
                    "PROCEDURE" => "procedure",
                    "FUNCTION" => "function",
                    _ => "table",
                };
                Some(DbObject { name, schema_name: None, object_type: object_type.to_string(), row_count: None })
            })
            .collect())
    }

    async fn describe_table(&self, table: &str) -> AppResult<Vec<ColumnInfo>> {
        let rows = sqlx::query(
            "SELECT column_name, column_type, is_nullable, column_key, column_default, column_comment, extra, ordinal_position
             FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = ?
             ORDER BY ordinal_position",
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
                is_primary_key: opt_string(r, 3).unwrap_or_default() == "PRI",
                default_value: opt_string(r, 4),
                comment: opt_string(r, 5).filter(|s| !s.is_empty()),
                extra: opt_string(r, 6).filter(|s| !s.is_empty()),
                ordinal: as_i32(r, 7),
            })
            .collect())
    }

    async fn get_object_ddl(&self, name: &str, object_type: &str) -> AppResult<String> {
        let kind = match object_type {
            "view" => "VIEW",
            "procedure" => "PROCEDURE",
            "function" => "FUNCTION",
            _ => "TABLE",
        };
        let sql = format!("SHOW CREATE {} {}", kind, quote(name));
        let row = sqlx::query(&sql)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| AppError::QueryFailed(format!("读取 {} 定义失败: {}", name, e)))?;
        let ddl = extract_ddl(&row);
        if ddl.is_empty() {
            return Err(AppError::QueryFailed(format!("未能读取 {} 的 DDL", name)));
        }
        Ok(ddl)
    }

    async fn get_table_indexes(&self, table: &str) -> AppResult<Vec<IndexInfo>> {
        let rows = sqlx::query(
            "SELECT index_name, column_name, seq_in_index, non_unique, index_type
             FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = ?
             ORDER BY index_name, seq_in_index",
        )
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| AppError::QueryFailed(e.to_string()))?;

        let mut grouped: BTreeMap<String, IndexInfo> = BTreeMap::new();
        for r in &rows {
            let Some(name) = opt_string(r, 0) else { continue };
            let column = opt_string(r, 1).unwrap_or_default();
            let non_unique = as_i32(r, 3) != 0;
            let index_type = opt_string(r, 4).unwrap_or_else(|| "BTREE".to_string());
            let entry = grouped.entry(name.clone()).or_insert_with(|| IndexInfo {
                name: name.clone(),
                columns: vec![],
                unique: !non_unique,
                primary: name.eq_ignore_ascii_case("PRIMARY"),
                index_type,
                definition: None,
            });
            if !entry.columns.contains(&column) {
                entry.columns.push(column);
            }
        }
        let mut result: Vec<IndexInfo> = grouped.into_values().collect();
        // 主键排在最前
        result.sort_by_key(|i| !i.primary);
        Ok(result)
    }

    async fn preview_table(&self, table: &str, limit: usize) -> AppResult<QueryResult> {
        let sql = format!("SELECT * FROM {} LIMIT {}", quote(table), limit.min(1000));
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
            // INSERT / UPDATE / DELETE / DDL：走 execute 才能拿到影响行数，
            // 也让「写脚本执行没反应」变成明确的成功/失败反馈。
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

    async fn demo_adapter() -> Option<MysqlAdapter> {
        let db_user = std::env::var("DEVHUB_TEST_MYSQL_USER").unwrap_or_else(|_| "root".into());
        let db_pass = std::env::var("DEVHUB_TEST_MYSQL_PASSWORD").unwrap_or_default();
        match MysqlAdapter::connect("127.0.0.1", 3306, Some("devhub_demo"), Some(&db_user), Some(&db_pass)).await {
            Ok(a) => Some(a),
            Err(e) => { println!("[跳过] 演示数据库不可用: {}", e); None }
        }
    }

    #[tokio::test]
    async fn test_mysql_query_value_types() {
        let Some(adapter) = demo_adapter().await else { return };
        let result = adapter.execute_sql("SELECT id, name, active FROM users ORDER BY id LIMIT 2").await.expect("查询失败");
        assert_eq!(result.row_count, 2, "应返回 2 行");

        let id_val = &result.rows[0][0];
        assert!(id_val.is_number(), "id 列应为数字，实际为 {:?}", id_val);
        assert_eq!(id_val.as_i64(), Some(1), "第一行 id 应为 1");

        let active_val = &result.rows[0][2];
        assert!(active_val.is_boolean(), "active 列应为布尔，实际为 {:?}", active_val);

        println!("[测试通过] MySQL 值类型正确: id={}, active={}, name={}", id_val, active_val, result.rows[0][1]);
    }

    #[tokio::test]
    async fn test_mysql_objects_ddl_and_indexes() {
        let Some(adapter) = demo_adapter().await else { return };
        let objects = adapter.list_objects().await.expect("列出对象失败");
        assert!(objects.iter().any(|o| o.name == "users" && o.object_type == "table"), "应包含 users 表");

        let ddl = adapter.get_object_ddl("users", "table").await.expect("读取 DDL 失败");
        assert!(ddl.to_uppercase().contains("CREATE TABLE"), "DDL 应包含 CREATE TABLE");

        let indexes = adapter.get_table_indexes("users").await.expect("读取索引失败");
        assert!(indexes.iter().any(|i| i.primary), "应包含主键索引");

        let write = adapter.execute_sql("UPDATE users SET name = name WHERE 1 = 0").await.expect("执行 DML 失败");
        assert_eq!(write.affected_rows, Some(0), "非查询语句应返回影响行数");

        println!("[测试通过] MySQL 对象/DDL/索引/DML: {} 个对象, {} 个索引", objects.len(), indexes.len());
    }
}
