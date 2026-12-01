use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("数据库连接失败: {0}")]
    ConnectionFailed(String),
    #[error("认证失败: {0}")]
    AuthenticationFailed(String),
    #[error("查询执行失败: {0}")]
    QueryFailed(String),
    #[error("连接不存在: {0}")]
    ConnectionNotFound(String),
    #[error("配置错误: {0}")]
    Config(String),
    #[error("凭据存储错误: {0}")]
    Credential(String),
    #[error("不支持的连接类型: {0}")]
    UnsupportedType(String),
    #[error("内部错误: {0}")]
    Internal(String),
}

impl serde::Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
