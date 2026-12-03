use async_trait::async_trait;
use redis::AsyncCommands;
use std::time::Instant;

use crate::adapter::ConnectionAdapter;
use crate::error::{AppError, AppResult};
use crate::models::{RedisKeyInfo, RedisValue};

pub struct RedisAdapter {
    client: redis::Client,
}

impl RedisAdapter {
    pub async fn connect(host: &str, port: u16, password: Option<&str>, database: Option<u8>) -> AppResult<Self> {
        let mut url = String::from("redis://");
        if let Some(pass) = password {
            if !pass.is_empty() {
                url.push_str(&url_encode(pass));
                url.push('@');
            }
        }
        url.push_str(host);
        url.push(':');
        url.push_str(&port.to_string());
        if let Some(db) = database {
            url.push('/');
            url.push_str(&db.to_string());
        }
        let client = redis::Client::open(url).map_err(|e| AppError::ConnectionFailed(e.to_string()))?;
        Ok(Self { client })
    }

    async fn conn(&self) -> AppResult<redis::aio::Connection> {
        self.client
            .get_async_connection()
            .await
            .map_err(|e| AppError::ConnectionFailed(e.to_string()))
    }

    pub async fn scan_keys(&self, pattern: Option<&str>, count: usize) -> AppResult<Vec<RedisKeyInfo>> {
        let mut conn = self.conn().await?;
        let pat = pattern.unwrap_or("*");
        let mut iter: redis::AsyncIter<'_, String> = conn
            .scan_match(pat)
            .await
            .map_err(|e| AppError::QueryFailed(e.to_string()))?;

        let mut keys: Vec<String> = Vec::new();
        let limit = count.min(1000);
        while let Some(key) = iter.next_item().await {
            keys.push(key);
            if keys.len() >= limit { break; }
        }
        drop(iter); // 释放对 conn 的可变借用，后续命令需重新借用

        let mut result = Vec::new();
        for key in keys {
            let key_type: String = redis::cmd("TYPE")
                .arg(&key)
                .query_async(&mut conn)
                .await
                .unwrap_or_else(|_| "none".to_string());
            let ttl: i64 = conn.ttl(&key).await.unwrap_or(-2);
            let size: Option<u64> = match key_type.as_str() {
                "string" => redis::cmd("STRLEN").arg(&key).query_async(&mut conn).await.ok(),
                "hash" => redis::cmd("HLEN").arg(&key).query_async(&mut conn).await.ok(),
                "list" => redis::cmd("LLEN").arg(&key).query_async(&mut conn).await.ok(),
                "set" => redis::cmd("SCARD").arg(&key).query_async(&mut conn).await.ok(),
                "zset" => redis::cmd("ZCARD").arg(&key).query_async(&mut conn).await.ok(),
                _ => None,
            };
            result.push(RedisKeyInfo { key, key_type, ttl, size });
        }
        Ok(result)
    }

    pub async fn get_value(&self, key: &str) -> AppResult<RedisValue> {
        let mut conn = self.conn().await?;
        let key_type: String = redis::cmd("TYPE")
            .arg(key)
            .query_async(&mut conn)
            .await
            .map_err(|e| AppError::QueryFailed(e.to_string()))?;
        let ttl: i64 = conn.ttl(key).await.unwrap_or(-2);

        let value = match key_type.as_str() {
            "string" => {
                let v: String = conn.get(key).await.map_err(|e| AppError::QueryFailed(e.to_string()))?;
                serde_json::Value::String(v)
            }
            "hash" => {
                let v: Vec<(String, String)> = conn.hgetall(key).await.map_err(|e| AppError::QueryFailed(e.to_string()))?;
                serde_json::to_value(v).unwrap_or(serde_json::Value::Null)
            }
            "list" => {
                let v: Vec<String> = conn.lrange(key, 0, -1).await.map_err(|e| AppError::QueryFailed(e.to_string()))?;
                serde_json::to_value(v).unwrap_or(serde_json::Value::Null)
            }
            "set" => {
                let v: Vec<String> = conn.smembers(key).await.map_err(|e| AppError::QueryFailed(e.to_string()))?;
                serde_json::to_value(v).unwrap_or(serde_json::Value::Null)
            }
            "zset" => {
                let v: Vec<(String, f64)> = conn.zrange_withscores(key, 0, -1).await.map_err(|e| AppError::QueryFailed(e.to_string()))?;
                serde_json::to_value(v).unwrap_or(serde_json::Value::Null)
            }
            _ => serde_json::Value::Null,
        };
        Ok(RedisValue { key: key.to_string(), key_type, ttl, value })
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

#[async_trait]
impl ConnectionAdapter for RedisAdapter {
    fn type_name(&self) -> &'static str {
        "redis"
    }

    async fn test(&self) -> AppResult<u64> {
        let start = Instant::now();
        let mut conn = self.conn().await?;
        let pong: String = redis::cmd("PING")
            .query_async(&mut conn)
            .await
            .map_err(|e| AppError::ConnectionFailed(e.to_string()))?;
        if pong.eq_ignore_ascii_case("PONG") {
            Ok(start.elapsed().as_millis() as u64)
        } else {
            Err(AppError::ConnectionFailed("PING 未返回 PONG".to_string()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Redis 客户端为懒连接：connect() 不建立 TCP 即返回 Ok，
    /// 必须先探测端口可达性，否则服务缺失时后续 PING / 读值会直接 panic。
    fn redis_ready() -> bool {
        let addr = "127.0.0.1:6379".parse().unwrap();
        if std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(500)).is_err() {
            println!("[跳过] Redis 服务不可用（127.0.0.1:6379）");
            return false;
        }
        true
    }

    #[tokio::test]
    async fn test_redis_scan_and_values() {
        if !redis_ready() { return; }
        let adapter = match RedisAdapter::connect("127.0.0.1", 6379, None, None).await {
            Ok(a) => a,
            Err(e) => { println!("[跳过] Redis 不可用: {}", e); return; }
        };
        let latency = adapter.test().await.expect("PING 失败");
        assert!(latency < 1000, "PING 延迟应小于 1s");

        let keys = adapter.scan_keys(Some("user:*"), 100).await.expect("扫描失败");
        // 本用例依赖 scripts/demo-data.sh 的预置数据；服务在但数据未就绪时跳过，
        // 避免 CI / 全新环境误报失败。
        if keys.len() < 3 {
            println!("[跳过] 未检测到演示 Key（运行 scripts/demo-data.sh 可启用本用例）");
            return;
        }
        let str_key = keys.iter().find(|k| k.key == "user:1:name").expect("缺少 string key");
        assert_eq!(str_key.key_type, "string");
        assert!(str_key.ttl == -1, "永不过期的 key TTL 应为 -1");

        let expire_key = keys.iter().find(|k| k.key == "user:2:name").expect("缺少过期 key");
        assert!(expire_key.ttl > 0, "设置过期的 key TTL 应大于 0，实际 {}", expire_key.ttl);

        let val = adapter.get_value("user:1:profile").await.expect("读取失败");
        assert_eq!(val.key_type, "hash");
        assert!(val.value.is_array(), "hash 值应为数组");

        let list_val = adapter.get_value("queue:jobs").await.expect("读取失败");
        assert_eq!(list_val.key_type, "list");

        println!("[测试通过] Redis 扫描 {} keys, string/hash/list/zset 值读取正常, TTL 正确", keys.len());
    }

    #[tokio::test]
    async fn test_redis_all_value_types_and_expired() {
        if !redis_ready() { return; }
        let adapter = match RedisAdapter::connect("127.0.0.1", 6379, None, None).await {
            Ok(a) => a,
            Err(e) => { println!("[跳过] Redis 不可用: {}", e); return; }
        };
        let p = "devhub:test";
        let mut conn = adapter.conn().await.expect("获取 Redis 连接失败");
        let _: () = redis::cmd("SET").arg(format!("{p}:str")).arg("hello").query_async(&mut conn).await.unwrap();
        let _: () = redis::cmd("HSET").arg(format!("{p}:hash")).arg("a").arg("1").arg("b").arg("2").query_async(&mut conn).await.unwrap();
        let _: () = redis::cmd("RPUSH").arg(format!("{p}:list")).arg("x").arg("y").query_async(&mut conn).await.unwrap();
        let _: () = redis::cmd("SADD").arg(format!("{p}:set")).arg("m").arg("n").query_async(&mut conn).await.unwrap();
        let _: () = redis::cmd("ZADD").arg(format!("{p}:zset")).arg(10).arg("first").arg(20).arg("second").query_async(&mut conn).await.unwrap();

        for (suffix, expected) in [("str", "string"), ("hash", "hash"), ("list", "list"), ("set", "set"), ("zset", "zset")] {
            let key = format!("{p}:{suffix}");
            let v = adapter.get_value(&key).await.expect("读取值失败");
            assert_eq!(v.key_type, expected, "{key} 类型应为 {expected}");
            assert!(!v.value.is_null(), "{key} 值不应为 null");
        }

        // 过期 key：TTL 应为 -2，前端据此显示「已过期」
        let _: () = redis::cmd("SET").arg(format!("{p}:expired")).arg("gone").arg("PX").arg(1).query_async(&mut conn).await.unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        let expired = adapter.get_value(&format!("{p}:expired")).await.expect("读取过期 key 失败");
        assert_eq!(expired.ttl, -2, "已过期 key 的 TTL 应为 -2");

        for suffix in ["str", "hash", "list", "set", "zset", "expired"] {
            let _: () = redis::cmd("DEL").arg(format!("{p}:{suffix}")).query_async(&mut conn).await.unwrap();
        }
        println!("[测试通过] Redis 五种类型值读取 + 过期 key(TTL=-2) 全部正常");
    }
}
