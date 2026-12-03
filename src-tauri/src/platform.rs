//! 跨平台基础能力：配置目录、文件日志、panic 钩子。
//!
//! Windows 发布版隐藏了控制台窗口，stderr 不再可见，因此所有异常必须落盘，
//! 否则用户只能看到「窗口突然消失」而无从排查。

use std::io::Write;
use std::path::PathBuf;

/// 返回一个确实可写的配置目录。
///
/// - Windows：`%APPDATA%\DevHub`（不再用 HOME，Windows 没有该变量，
///   旧实现会落到 `C:\tmp\.devhub`，普通账户无根目录写权限）
/// - Linux / macOS：沿用 `~/.devhub`，兼容已有体验版数据
/// - 兜底：系统临时目录，保证 `Storage::new()` 不会因目录不可写而让应用启动失败
pub fn config_dir() -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        if let Ok(p) = std::env::var("APPDATA") {
            candidates.push(PathBuf::from(p).join("DevHub"));
        }
        if let Ok(p) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(p).join("DevHub"));
        }
        if let Ok(p) = std::env::var("USERPROFILE") {
            candidates.push(PathBuf::from(p).join("AppData").join("Roaming").join("DevHub"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(h) = std::env::var("HOME") {
            candidates.push(PathBuf::from(h).join(".devhub"));
        }
    }

    candidates.push(std::env::temp_dir().join("devhub"));

    for dir in &candidates {
        if std::fs::create_dir_all(dir).is_err() {
            continue;
        }
        let probe = dir.join(".write_probe");
        if std::fs::write(&probe, b"ok").is_ok() {
            let _ = std::fs::remove_file(&probe);
            return dir.clone();
        }
    }

    candidates.last().cloned().unwrap_or_else(|| PathBuf::from("."))
}

pub fn log_path() -> PathBuf {
    config_dir().join("devhub.log")
}

/// 追加一行日志。日志写入失败不能反过来导致应用崩溃，因此全部忽略 I/O 错误。
pub fn log_line(level: &str, message: &str) {
    let _ = std::fs::create_dir_all(config_dir());
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path())
    {
        let _ = writeln!(file, "{} [{}] {}", chrono::Local::now().to_rfc3339(), level, message);
    }
    if cfg!(debug_assertions) {
        eprintln!("[DevHub] [{}] {}", level, message);
    }
}

/// 记录 panic 的位置与信息，避免发布版静默退出。
pub fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let payload = info.payload();
        let message = if let Some(s) = payload.downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = payload.downcast_ref::<String>() {
            s.clone()
        } else {
            "未知 panic".to_string()
        };
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "位置未知".to_string());
        log_line("PANIC", &format!("{} ({})", message, location));
    }));
}
