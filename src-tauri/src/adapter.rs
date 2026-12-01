use async_trait::async_trait;
use crate::error::AppResult;
use crate::models::{QueryResult, TableInfo, ColumnInfo};

/// 统一连接适配器契约
/// 所有连接类型（MySQL/PostgreSQL/Redis/未来插件）实现此接口
#[async_trait]
pub trait ConnectionAdapter: Send + Sync {
    /// 适配器类型标识
    fn type_name(&self) -> &'static str;

    /// 测试连通性
    async fn test(&self) -> AppResult<u64>;

    /// 列出库/表（SQL 类）
    async fn list_tables(&self) -> AppResult<Vec<TableInfo>> {
        Ok(vec![])
    }

    /// 获取表字段结构
    async fn describe_table(&self, _table: &str) -> AppResult<Vec<ColumnInfo>> {
        Ok(vec![])
    }

    /// 预览表数据（前 N 行）
    async fn preview_table(&self, _table: &str, _limit: usize) -> AppResult<QueryResult> {
        Ok(QueryResult { columns: vec![], rows: vec![], row_count: 0, elapsed_ms: 0, truncated: false })
    }

    /// 执行 SQL 查询
    async fn execute_sql(&self, _sql: &str) -> AppResult<QueryResult> {
        Ok(QueryResult { columns: vec![], rows: vec![], row_count: 0, elapsed_ms: 0, truncated: false })
    }
}
