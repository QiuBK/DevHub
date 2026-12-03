use anyhow::{Context, Result};
use keyring::Entry;
use rusqlite::{params, Connection as SqliteConn};
use std::path::PathBuf;
use std::sync::Mutex;

use crate::error::{AppError, AppResult};
use crate::models::{ConnectionConfig, ConnectionInput, ConnectionType};
use crate::platform::{config_dir, log_line};

const SERVICE_NAME: &str = "devhub";

pub struct Storage {
    db_path: PathBuf,
    conn: Mutex<SqliteConn>,
}

impl Storage {
    pub fn new() -> Result<Self> {
        let dir = config_dir();
        std::fs::create_dir_all(&dir).context("创建配置目录失败")?;
        log_line("INFO", &format!("配置目录: {}", dir.display()));
        let db_path = dir.join("devhub.db");
        let conn = SqliteConn::open(&db_path).context("打开数据库失败")?;
        let storage = Self { db_path, conn: Mutex::new(conn) };
        storage.init_tables()?;
        Ok(storage)
    }

    fn init_tables(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        conn.execute(
            "CREATE TABLE IF NOT EXISTS connections (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                connection_type TEXT NOT NULL,
                host TEXT NOT NULL,
                port INTEGER NOT NULL,
                database_name TEXT,
                username TEXT,
                group_name TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )",
            [],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn db_path(&self) -> &PathBuf {
        &self.db_path
    }

    pub fn list_connections(&self) -> AppResult<Vec<ConnectionConfig>> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let mut stmt = conn
            .prepare("SELECT id, name, connection_type, host, port, database_name, username, group_name, created_at, updated_at FROM connections ORDER BY created_at DESC")
            .map_err(|e| AppError::Internal(e.to_string()))?;
        let rows = stmt
            .query_map([], |row| {
                let type_str: String = row.get(2)?;
                let cid: String = row.get(0)?;
                let has_password = self.get_password(&cid).is_ok();
                Ok(ConnectionConfig {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    connection_type: ConnectionType::from_str(&type_str).unwrap_or(ConnectionType::Mysql),
                    host: row.get(3)?,
                    port: row.get::<_, i64>(4)? as u16,
                    database: row.get(5)?,
                    username: row.get(6)?,
                    has_password,
                    group_name: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .map_err(|e| AppError::Internal(e.to_string()))?;
        let mut result = Vec::new();
        for row in rows {
            result.push(row.map_err(|e| AppError::Internal(e.to_string()))?);
        }
        Ok(result)
    }

    pub fn get_connection(&self, id: &str) -> AppResult<Option<ConnectionInput>> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let mut stmt = conn
            .prepare("SELECT name, connection_type, host, port, database_name, username, group_name FROM connections WHERE id = ?1")
            .map_err(|e| AppError::Internal(e.to_string()))?;
        let result = stmt
            .query_row(params![id], |row| {
                let type_str: String = row.get(1)?;
                Ok(ConnectionInput {
                    name: row.get(0)?,
                    connection_type: ConnectionType::from_str(&type_str).unwrap_or(ConnectionType::Mysql),
                    host: row.get(2)?,
                    port: row.get::<_, i64>(3)? as u16,
                    database: row.get(4)?,
                    username: row.get(5)?,
                    password: self.get_password(id).ok(),
                    group_name: row.get(6)?,
                })
            });
        match result {
            Ok(v) => Ok(Some(v)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(AppError::Internal(e.to_string())),
        }
    }

    pub fn save_connection(&self, input: &ConnectionInput) -> AppResult<ConnectionConfig> {
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Local::now().to_rfc3339();
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        conn.execute(
            "INSERT INTO connections (id, name, connection_type, host, port, database_name, username, group_name, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                id,
                input.name,
                input.connection_type.as_str(),
                input.host,
                input.port as i64,
                input.database,
                input.username,
                input.group_name,
                now,
                now,
            ],
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
        drop(conn);

        if let Some(password) = &input.password {
            if !password.is_empty() {
                self.set_password(&id, password)?;
            }
        }

        Ok(ConnectionConfig {
            id,
            name: input.name.clone(),
            connection_type: input.connection_type.clone(),
            host: input.host.clone(),
            port: input.port,
            database: input.database.clone(),
            username: input.username.clone(),
            has_password: input.password.as_ref().map(|p| !p.is_empty()).unwrap_or(false),
            group_name: input.group_name.clone(),
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn update_connection(&self, id: &str, input: &ConnectionInput) -> AppResult<ConnectionConfig> {
        let now = chrono::Local::now().to_rfc3339();
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let affected = conn.execute(
            "UPDATE connections SET name=?2, connection_type=?3, host=?4, port=?5, database_name=?6, username=?7, group_name=?8, updated_at=?9 WHERE id=?1",
            params![
                id,
                input.name,
                input.connection_type.as_str(),
                input.host,
                input.port as i64,
                input.database,
                input.username,
                input.group_name,
                now,
            ],
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
        if affected == 0 {
            return Err(AppError::ConnectionNotFound(id.to_string()));
        }
        drop(conn);

        if let Some(password) = &input.password {
            if !password.is_empty() {
                self.set_password(id, password)?;
            }
        }

        Ok(ConnectionConfig {
            id: id.to_string(),
            name: input.name.clone(),
            connection_type: input.connection_type.clone(),
            host: input.host.clone(),
            port: input.port,
            database: input.database.clone(),
            username: input.username.clone(),
            has_password: input.password.as_ref().map(|p| !p.is_empty()).unwrap_or(false),
            group_name: input.group_name.clone(),
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn delete_connection(&self, id: &str) -> AppResult<()> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        conn.execute("DELETE FROM connections WHERE id = ?1", params![id])
            .map_err(|e| AppError::Internal(e.to_string()))?;
        drop(conn);
        let _ = self.delete_password(id);
        Ok(())
    }

    /// 凭据文件路径（密钥环不可用时的兜底）
    fn cred_file(&self, id: &str) -> PathBuf {
        let dir = self.db_path.parent().unwrap_or_else(|| std::path::Path::new("/tmp"));
        dir.join(format!("cred_{}.bin", id))
    }

    /// 派生本地加密密钥（SHA-256 摘要，绑定应用标识）
    fn local_key() -> [u8; 32] {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(b"devhub-local-credential-fallback-v1");
        let digest = h.finalize();
        let mut key = [0u8; 32];
        key.copy_from_slice(&digest[..32]);
        key
    }

    /// 用 AES-GCM 加密后写入本地文件（非明文）
    fn write_local_cred(&self, id: &str, password: &str) -> AppResult<()> {
        use aes_gcm::aead::Aead;
        use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
        let cipher = Aes256Gcm::new_from_slice(&Self::local_key()).map_err(|e| AppError::Credential(e.to_string()))?;
        let nonce_bytes: [u8; 12] = rand::random();
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher.encrypt(nonce, password.as_bytes()).map_err(|e| AppError::Credential(e.to_string()))?;
        let mut data = nonce_bytes.to_vec();
        data.extend_from_slice(&ciphertext);
        std::fs::write(self.cred_file(id), base64::encode(data)).map_err(|e| AppError::Credential(e.to_string()))
    }

    fn read_local_cred(&self, id: &str) -> AppResult<String> {
        use aes_gcm::aead::Aead;
        use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
        let encoded = std::fs::read_to_string(self.cred_file(id)).map_err(|e| AppError::Credential(e.to_string()))?;
        let data = base64::decode(encoded.trim()).map_err(|e| AppError::Credential(e.to_string()))?;
        if data.len() < 12 { return Err(AppError::Credential("凭据文件内容无效".to_string())); }
        let (nonce_bytes, ciphertext) = data.split_at(12);
        let cipher = Aes256Gcm::new_from_slice(&Self::local_key()).map_err(|e| AppError::Credential(e.to_string()))?;
        let plaintext = cipher.decrypt(Nonce::from_slice(nonce_bytes), ciphertext).map_err(|e| AppError::Credential(e.to_string()))?;
        String::from_utf8(plaintext).map_err(|e| AppError::Credential(e.to_string()))
    }

    /// 本地加密副本始终写入。系统密钥环可能不可用；更隐蔽的是 keyring 在未启用
    /// 平台后端时会退化成仅内存的 mock store，`set_password` 返回成功但重启即丢，
    /// 只依赖它会让「保存过的连接」下次无法连接。
    pub fn set_password(&self, id: &str, password: &str) -> AppResult<()> {
        let local = self.write_local_cred(id, password);
        match Entry::new(SERVICE_NAME, id) {
            Ok(entry) => match entry.set_password(password) {
                Ok(_) => {
                    if let Err(e) = &local {
                        log_line("WARN", &format!("本地凭据副本写入失败（已存入系统密钥环）: {}", e));
                    }
                    return Ok(());
                }
                Err(e) => log_line("WARN", &format!("系统密钥环写入失败，使用本地加密存储: {}", e)),
            },
            Err(e) => log_line("WARN", &format!("系统密钥环不可用，使用本地加密存储: {}", e)),
        }
        local
    }

    /// 优先读本地副本：它总是随 set_password 更新，避免密钥环中残留旧密码导致
    /// 「改了密码却仍用旧密码连接」。
    pub fn get_password(&self, id: &str) -> AppResult<String> {
        if let Ok(pwd) = self.read_local_cred(id) {
            return Ok(pwd);
        }
        if let Ok(entry) = Entry::new(SERVICE_NAME, id) {
            if let Ok(pwd) = entry.get_password() {
                return Ok(pwd);
            }
        }
        Err(AppError::Credential("未找到已保存的凭据".to_string()))
    }

    pub fn delete_password(&self, id: &str) -> AppResult<()> {
        let mut ok = true;
        if let Ok(entry) = Entry::new(SERVICE_NAME, id) {
            if entry.delete_credential().is_err() { ok = false; }
        }
        let _ = std::fs::remove_file(self.cred_file(id));
        if ok { Ok(()) } else { Err(AppError::Credential("删除凭据失败".to_string())) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_save_and_get_password_with_fallback() {
        let storage = Storage::new().expect("初始化存储失败");
        let input = ConnectionInput {
            name: "测试连接".to_string(),
            connection_type: ConnectionType::Mysql,
            host: "127.0.0.1".to_string(),
            port: 3306,
            database: Some("devhub_demo".to_string()),
            username: Some("root".to_string()),
            password: Some("testpass123".to_string()),
            group_name: None,
        };
        let saved = storage.save_connection(&input).expect("保存连接失败");
        assert_eq!(saved.name, "测试连接");
        assert!(saved.has_password, "密码标记应为 true");

        let fetched = storage.get_password(&saved.id).expect("读取密码失败");
        assert_eq!(fetched, "testpass123", "密码应可正确读回");

        let listed = storage.list_connections().expect("列出连接失败");
        assert!(listed.iter().any(|c| c.id == saved.id && c.has_password), "列表应显示该连接含密码");

        storage.delete_connection(&saved.id).expect("删除连接失败");
        let listed_after = storage.list_connections().expect("列出连接失败");
        assert!(!listed_after.iter().any(|c| c.id == saved.id), "连接应已删除");
        println!("[测试通过] 带密码保存/读取/删除全流程（含 keyring 降级）");
    }
}
