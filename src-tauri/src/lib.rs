mod adapter;
mod adapters;
mod commands;
mod error;
mod models;
mod storage;

use commands::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::new().expect("初始化应用状态失败"))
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
        ])
        .run(tauri::generate_context!())
        .expect("应用启动失败");
}
