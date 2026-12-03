use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionType {
    Mysql,
    Postgres,
    Redis,
}

impl ConnectionType {
    pub fn as_str(&self) -> &'static str {
        match self {
            ConnectionType::Mysql => "mysql",
            ConnectionType::Postgres => "postgres",
            ConnectionType::Redis => "redis",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s.to_lowercase().as_str() {
            "mysql" => Some(ConnectionType::Mysql),
            "postgres" | "postgresql" => Some(ConnectionType::Postgres),
            "redis" => Some(ConnectionType::Redis),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionConfig {
    pub id: String,
    pub name: String,
    pub connection_type: ConnectionType,
    pub host: String,
    pub port: u16,
    pub database: Option<String>,
    pub username: Option<String>,
    pub has_password: bool,
    pub group_name: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ConnectionInput {
    pub name: String,
    pub connection_type: ConnectionType,
    pub host: String,
    pub port: u16,
    pub database: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub group_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TestResult {
    pub success: bool,
    pub message: String,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConnectionStatus {
    pub id: String,
    pub online: bool,
    pub message: String,
}

/// 旧的扁平表列表，保留以兼容插件契约与既有集成测试。
#[derive(Debug, Clone, Serialize)]
pub struct TableInfo {
    pub name: String,
    pub schema_name: Option<String>,
    pub row_count: Option<i64>,
}

/// 数据库对象：表 / 视图 / 存储过程 / 函数。
#[derive(Debug, Clone, Serialize)]
pub struct DbObject {
    pub name: String,
    pub schema_name: Option<String>,
    /// table | view | procedure | function
    pub object_type: String,
    pub row_count: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ColumnInfo {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    pub is_primary_key: bool,
    pub default_value: Option<String>,
    pub comment: Option<String>,
    pub extra: Option<String>,
    pub ordinal: i32,
}

#[derive(Debug, Clone, Serialize)]
pub struct IndexInfo {
    pub name: String,
    pub columns: Vec<String>,
    pub unique: bool,
    pub primary: bool,
    pub index_type: String,
    pub definition: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QueryResult {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<serde_json::Value>>,
    pub row_count: usize,
    pub elapsed_ms: u64,
    pub truncated: bool,
    /// 非查询语句（INSERT/UPDATE/DELETE/DDL）影响的行数
    pub affected_rows: Option<u64>,
    /// 执行摘要，前端「消息」页展示
    pub message: Option<String>,
}

impl QueryResult {
    pub fn empty(elapsed_ms: u64) -> Self {
        Self {
            columns: vec![],
            rows: vec![],
            row_count: 0,
            elapsed_ms,
            truncated: false,
            affected_rows: None,
            message: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct RedisKeyInfo {
    pub key: String,
    pub key_type: String,
    pub ttl: i64,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RedisValue {
    pub key: String,
    pub key_type: String,
    pub ttl: i64,
    pub value: serde_json::Value,
}
