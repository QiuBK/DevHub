mod adapter;
mod adapters;
mod commands;
mod error;
mod models;
mod platform;
mod storage;

use commands::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    platform::install_panic_hook();
    platform::log_line("INFO", &format!("DevHub 启动，日志: {}", platform::log_path().display()));

    // 初始化失败写日志而不是 panic：发布版隐藏了控制台，
    // panic 只会让用户看到窗口一闪而过且没有任何线索。
    let state = match AppState::new() {
        Ok(state) => state,
        Err(e) => {
            platform::log_line("FATAL", &format!("初始化应用状态失败: {}", e));
            return;
        }
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::test_connection,
            commands::save_connection,
            commands::update_connection,
            commands::delete_connection,
            commands::connect,
            commands::disconnect,
            commands::active_connections,
            commands::list_tables,
            commands::describe_table,
            commands::preview_table,
            commands::execute_sql,
            commands::scan_redis_keys,
            commands::get_redis_value,
            commands::list_objects,
            commands::get_object_ddl,
            commands::get_table_indexes,
            commands::export_default_dir,
            commands::export_data,
            commands::log_frontend_error,
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| platform::log_line("FATAL", &format!("应用启动失败: {}", e)));
}
