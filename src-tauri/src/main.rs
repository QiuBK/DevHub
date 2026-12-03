#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
// Windows 发布版使用 GUI 子系统，避免额外弹出一个命令行宿主窗口。
// 该控制台窗口是进程宿主：点关闭或在其中按 Ctrl+C 会直接终止整个应用，
// 表现为「应用窗口跟着消失」。调试版仍保留控制台，方便查看日志。

fn main() {
    devhub_lib::run()
}
