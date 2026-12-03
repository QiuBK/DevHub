use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use tauri::State;

use crate::adapters::mysql::MysqlAdapter;
use crate::adapters::postgres::PostgresAdapter;
use crate::adapters::redis_adapter::RedisAdapter;
use crate::adapter::ConnectionAdapter;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::storage::Storage;

pub struct AppState {
    pub storage: Storage,
    pub connections: Mutex<HashMap<String, ActiveConnection>>,
}

#[derive(Clone)]
pub enum ActiveConnection {
    Mysql(Arc<MysqlAdapter>),
    Postgres(Arc<PostgresAdapter>),
    Redis(Arc<RedisAdapter>),
}

impl AppState {
    pub fn new() -> AppResult<Self> {
        let storage = Storage::new().map_err(|e| AppError::Internal(e.to_string()))?;
        Ok(Self { storage, connections: Mutex::new(HashMap::new()) })
    }
}

async fn create_adapter(input: &ConnectionInput) -> AppResult<ActiveConnection> {
    let password = input.password.as_deref();
    match input.connection_type {
        ConnectionType::Mysql => Ok(ActiveConnection::Mysql(Arc::new(
            MysqlAdapter::connect(&input.host, input.port, input.database.as_deref(), input.username.as_deref(), password).await?,
        ))),
        ConnectionType::Postgres => Ok(ActiveConnection::Postgres(Arc::new(
            PostgresAdapter::connect(&input.host, input.port, input.database.as_deref(), input.username.as_deref(), password).await?,
        ))),
        ConnectionType::Redis => {
            let db = input.database.as_deref().and_then(|s| s.parse::<u8>().ok());
            Ok(ActiveConnection::Redis(Arc::new(
                RedisAdapter::connect(&input.host, input.port, password, db).await?,
            )))
        }
    }
}

/// 锁被污染时继续用内部数据，避免一次异常后所有后续命令连锁 panic。
fn connections(state: &AppState) -> MutexGuard<'_, HashMap<String, ActiveConnection>> {
    state.connections.lock().unwrap_or_else(|e| e.into_inner())
}

fn get_active(state: &AppState, id: &str) -> AppResult<ActiveConnection> {
    let guard = connections(state);
    guard.get(id).cloned().ok_or_else(|| AppError::ConnectionNotFound(id.to_string()))
}

/// 前端把未捕获的异常写到本地日志，便于在隐藏控制台的 Windows 发布版上排查。
#[tauri::command]
pub fn log_frontend_error(message: String) {
    crate::platform::log_line("FRONTEND", &message);
}

async fn test_adapter(adapter: &ActiveConnection) -> AppResult<u64> {
    match adapter {
        ActiveConnection::Mysql(a) => a.test().await,
        ActiveConnection::Postgres(a) => a.test().await,
        ActiveConnection::Redis(a) => a.test().await,
    }
}

#[tauri::command]
pub async fn list_connections(state: State<'_, AppState>) -> AppResult<Vec<ConnectionConfig>> {
    state.storage.list_connections()
}

#[tauri::command]
pub async fn test_connection(input: ConnectionInput) -> AppResult<TestResult> {
    let start = Instant::now();
    let adapter = create_adapter(&input).await?;
    let latency = test_adapter(&adapter).await?;
    Ok(TestResult {
        success: true,
        message: "连接成功".to_string(),
        latency_ms: latency.max(start.elapsed().as_millis() as u64),
    })
}

#[tauri::command]
pub async fn save_connection(input: ConnectionInput, state: State<'_, AppState>) -> AppResult<ConnectionConfig> {
    state.storage.save_connection(&input)
}

#[tauri::command]
pub async fn update_connection(id: String, input: ConnectionInput, state: State<'_, AppState>) -> AppResult<ConnectionConfig> {
    let result = state.storage.update_connection(&id, &input)?;
    connections(&state).remove(&id);
    Ok(result)
}

#[tauri::command]
pub async fn delete_connection(id: String, state: State<'_, AppState>) -> AppResult<()> {
    connections(&state).remove(&id);
    state.storage.delete_connection(&id)
}

#[tauri::command]
pub async fn connect(id: String, state: State<'_, AppState>) -> AppResult<ConnectionStatus> {
    let input = state.storage.get_connection(&id)?
        .ok_or_else(|| AppError::ConnectionNotFound(id.clone()))?;
    let adapter = create_adapter(&input).await?;
    let latency = test_adapter(&adapter).await?;
    connections(&state).insert(id.clone(), adapter);
    Ok(ConnectionStatus { id, online: true, message: format!("连接成功 ({}ms)", latency) })
}

#[tauri::command]
pub async fn disconnect(id: String, state: State<'_, AppState>) -> AppResult<()> {
    connections(&state).remove(&id);
    Ok(())
}

#[tauri::command]
pub async fn active_connections(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let guard = connections(&state);
    Ok(guard.keys().cloned().collect())
}

#[tauri::command]
pub async fn list_tables(id: String, state: State<'_, AppState>) -> AppResult<Vec<TableInfo>> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.list_tables().await,
        ActiveConnection::Postgres(a) => a.list_tables().await,
        ActiveConnection::Redis(_) => Ok(vec![]),
    }
}

#[tauri::command]
pub async fn describe_table(id: String, table: String, state: State<'_, AppState>) -> AppResult<Vec<ColumnInfo>> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.describe_table(&table).await,
        ActiveConnection::Postgres(a) => a.describe_table(&table).await,
        ActiveConnection::Redis(_) => Err(AppError::UnsupportedType("Redis 不支持表结构".to_string())),
    }
}

#[tauri::command]
pub async fn preview_table(id: String, table: String, limit: Option<usize>, state: State<'_, AppState>) -> AppResult<QueryResult> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.preview_table(&table, limit.unwrap_or(100)).await,
        ActiveConnection::Postgres(a) => a.preview_table(&table, limit.unwrap_or(100)).await,
        ActiveConnection::Redis(_) => Err(AppError::UnsupportedType("Redis 不支持表预览".to_string())),
    }
}

#[tauri::command]
pub async fn execute_sql(id: String, sql: String, state: State<'_, AppState>) -> AppResult<QueryResult> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.execute_sql(&sql).await,
        ActiveConnection::Postgres(a) => a.execute_sql(&sql).await,
        ActiveConnection::Redis(_) => Err(AppError::UnsupportedType("Redis 不支持 SQL".to_string())),
    }
}

#[tauri::command]
pub async fn scan_redis_keys(id: String, pattern: Option<String>, count: Option<usize>, state: State<'_, AppState>) -> AppResult<Vec<RedisKeyInfo>> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Redis(a) => a.scan_keys(pattern.as_deref(), count.unwrap_or(500)).await,
        _ => Err(AppError::UnsupportedType("仅 Redis 连接支持 Key 扫描".to_string())),
    }
}

#[tauri::command]
pub async fn get_redis_value(id: String, key: String, state: State<'_, AppState>) -> AppResult<RedisValue> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Redis(a) => a.get_value(&key).await,
        _ => Err(AppError::UnsupportedType("仅 Redis 连接支持读取 Key".to_string())),
    }
}

/* ---------------- 数据库对象浏览 ---------------- */

#[tauri::command]
pub async fn list_objects(id: String, state: State<'_, AppState>) -> AppResult<Vec<DbObject>> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.list_objects().await,
        ActiveConnection::Postgres(a) => a.list_objects().await,
        ActiveConnection::Redis(_) => Ok(vec![]),
    }
}

#[tauri::command]
pub async fn get_object_ddl(id: String, name: String, object_type: String, state: State<'_, AppState>) -> AppResult<String> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.get_object_ddl(&name, &object_type).await,
        ActiveConnection::Postgres(a) => a.get_object_ddl(&name, &object_type).await,
        ActiveConnection::Redis(_) => Err(AppError::UnsupportedType("Redis 不支持 DDL".to_string())),
    }
}

#[tauri::command]
pub async fn get_table_indexes(id: String, table: String, state: State<'_, AppState>) -> AppResult<Vec<IndexInfo>> {
    let adapter = get_active(&state, &id)?;
    match adapter {
        ActiveConnection::Mysql(a) => a.get_table_indexes(&table).await,
        ActiveConnection::Postgres(a) => a.get_table_indexes(&table).await,
        ActiveConnection::Redis(_) => Err(AppError::UnsupportedType("Redis 不支持索引".to_string())),
    }
}

/* ---------------- 查询结果导出 ---------------- */

/// 默认导出目录（配置目录下的 exports）。前端把完整路径暴露给用户编辑，
/// 因此可以另存到桌面等任意位置，而不必引入额外的系统对话框插件。
#[tauri::command]
pub fn export_default_dir() -> String {
    crate::platform::config_dir()
        .join("exports")
        .to_string_lossy()
        .to_string()
}

/// 把导出内容写入指定绝对路径，返回实际写入的路径。
#[tauri::command]
pub fn export_data(path: String, content: String) -> AppResult<String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::Config("导出路径不能为空".to_string()));
    }
    let target = PathBuf::from(trimmed);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::Internal(format!("创建导出目录失败: {}", e)))?;
    }
    std::fs::write(&target, content.as_bytes())
        .map_err(|e| AppError::Internal(format!("写入导出文件失败: {}", e)))?;
    Ok(target.to_string_lossy().to_string())
}
