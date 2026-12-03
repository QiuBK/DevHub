use async_trait::async_trait;
use crate::error::AppResult;
use crate::models::{QueryResult, TableInfo, ColumnInfo, DbObject, IndexInfo};

/// 去掉 SQL 开头的注释与空白，用于判定语句类型。
pub fn strip_leading_comments(sql: &str) -> &str {
    let mut rest = sql.trim_start();
    loop {
        if rest.starts_with("--") || rest.starts_with('#') {
            let end = rest.find('\n').unwrap_or(rest.len());
            rest = rest[end..].trim_start();
        } else if rest.starts_with("/*") {
            let end = rest.find("*/").map(|i| i + 2).unwrap_or(rest.len());
            rest = rest[end..].trim_start();
        } else {
            return rest;
        }
    }
}

/// 判断语句是否会返回结果集。非查询语句必须走 execute()，
/// 否则 DDL / DML 在部分驱动上会「执行了但看不到任何反馈」。
pub fn is_result_query(sql: &str) -> bool {
    let upper = strip_leading_comments(sql).to_uppercase();
    const PREFIXES: [&str; 10] = [
        "SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "VALUES", "TABLE", "PRAGMA", "(",
    ];
    PREFIXES.iter().any(|p| upper.starts_with(p))
}

/// 统一连接适配器契约
/// 所有连接类型（MySQL/PostgreSQL/Redis/未来插件）实现此接口
#[async_trait]
pub trait ConnectionAdapter: Send + Sync {
    /// 适配器类型标识
    fn type_name(&self) -> &'static str;

    /// 测试连通性
    async fn test(&self) -> AppResult<u64>;

    /// 列出库/表（SQL 类，旧接口）
    async fn list_tables(&self) -> AppResult<Vec<TableInfo>> {
        Ok(vec![])
    }

    /// 列出全部数据库对象（表 / 视图 / 存储过程 / 函数）
    async fn list_objects(&self) -> AppResult<Vec<DbObject>> {
        Ok(vec![])
    }

    /// 获取表字段结构
    async fn describe_table(&self, _table: &str) -> AppResult<Vec<ColumnInfo>> {
        Ok(vec![])
    }

    /// 返回对象的 DDL / 定义文本
    async fn get_object_ddl(&self, _name: &str, _object_type: &str) -> AppResult<String> {
        Ok(String::new())
    }

    /// 返回表的索引列表
    async fn get_table_indexes(&self, _table: &str) -> AppResult<Vec<IndexInfo>> {
        Ok(vec![])
    }

    /// 预览表数据（前 N 行）
    async fn preview_table(&self, _table: &str, _limit: usize) -> AppResult<QueryResult> {
        Ok(QueryResult::empty(0))
    }

    /// 执行 SQL 查询
    async fn execute_sql(&self, _sql: &str) -> AppResult<QueryResult> {
        Ok(QueryResult::empty(0))
    }
}
