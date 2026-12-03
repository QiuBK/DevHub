/** SQL 文本处理工具：分句、定位光标语句、格式化、生成默认查询。 */

export interface SqlStatement {
  text: string;
  /** 在原始文本中的起止偏移（含分号） */
  start: number;
  end: number;
}

/** 去掉语句开头的注释与空白。 */
export function stripLeadingComments(sql: string): string {
  let rest = sql.trimStart();
  for (;;) {
    if (rest.startsWith("--") || rest.startsWith("#")) {
      const end = rest.indexOf("\n");
      rest = end === -1 ? "" : rest.slice(end + 1).trimStart();
    } else if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/");
      rest = end === -1 ? "" : rest.slice(end + 2).trimStart();
    } else {
      return rest;
    }
  }
}

/**
 * 按分号拆分 SQL 脚本。
 * 会正确跳过单/双引号、反引号、行注释、块注释以及 PostgreSQL 的 $tag$...$tag$ 字符串，
 * 避免把字符串里的分号误判成语句边界。
 */
export function splitStatements(sql: string): SqlStatement[] {
  const result: SqlStatement[] = [];
  let start = 0;
  let i = 0;
  let quote: "'" | '"' | "`" | null = null;
  let lineComment = false;
  let blockComment = false;
  let dollarTag: string | null = null;

  const push = (end: number) => {
    const raw = sql.slice(start, end);
    const text = raw.trim();
    // 纯注释 / 空片段不送给驱动执行
    if (text && stripLeadingComments(text).length > 0) {
      result.push({ text, start: start + raw.indexOf(text), end });
    }
    start = end + 1;
  };

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (lineComment) {
      if (ch === "\n") lineComment = false;
      i += 1;
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") { blockComment = false; i += 2; } else { i += 1; }
      continue;
    }
    if (dollarTag !== null) {
      const tag = dollarTag;
      if (sql.startsWith(tag, i)) { dollarTag = null; i += tag.length; } else { i += 1; }
      continue;
    }
    if (quote !== null) {
      if (ch === "\\" && quote === "'" && i + 1 < sql.length) { i += 2; continue; }
      if (ch === quote) {
        if (next === quote) { i += 2; continue; } // '' / "" / `` 转义
        quote = null;
      }
      i += 1;
      continue;
    }

    // 未处于字符串/注释中
    if (ch === "-" && next === "-") { lineComment = true; i += 2; continue; }
    if (ch === "#") { lineComment = true; i += 1; continue; }
    if (ch === "/" && next === "*") { blockComment = true; i += 2; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; i += 1; continue; }
    if (ch === "$") {
      const match = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i));
      if (match) { dollarTag = match[0]; i += match[0].length; continue; }
    }
    if (ch === ";") { push(i); i += 1; continue; }
    i += 1;
  }

  const tail = sql.slice(start).trim();
  if (tail && stripLeadingComments(tail).length > 0) {
    result.push({ text: tail, start: start + sql.slice(start).indexOf(tail), end: sql.length });
  }
  return result;
}

/** 根据光标偏移，找出光标所在的单条语句。 */
export function statementAtOffset(sql: string, offset: number): SqlStatement | null {
  const statements = splitStatements(sql);
  return (
    statements.find((s) => offset >= s.start && offset <= s.end) ??
    statements.find((s) => offset < s.start) ??
    statements[statements.length - 1] ??
    null
  );
}

/** 判断语句是否有结果集（用于展示图标/预估）。 */
export function isResultQuery(sql: string): boolean {
  const upper = stripLeadingComments(sql).toUpperCase();
  return ["SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "VALUES", "TABLE", "PRAGMA", "("]
    .some((p) => upper.startsWith(p));
}

const KEYWORDS = [
  "SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET",
  "INSERT INTO", "UPDATE", "DELETE FROM", "SET", "VALUES", "AND", "OR", "NOT", "NULL",
  "AS", "DISTINCT", "COUNT", "SUM", "AVG", "MIN", "MAX", "JOIN", "LEFT JOIN",
  "RIGHT JOIN", "INNER JOIN", "OUTER JOIN", "ON", "UNION ALL", "UNION", "CREATE TABLE",
  "CREATE VIEW", "ALTER TABLE", "DROP TABLE", "DROP VIEW", "INDEX", "PRIMARY KEY",
  "DEFAULT", "CASE", "WHEN", "THEN", "ELSE", "END", "LIKE", "IN", "IS", "BETWEEN",
];

const LINE_BREAK_BEFORE = [
  "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET",
  "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "OUTER JOIN", "JOIN", "UNION ALL", "UNION",
  "VALUES", "SET",
];

/**
 * 轻量 SQL 格式化：大写关键字、主要子句换行。
 * 字符串字面量先遮罩再还原，避免把 'select' 这类内容改坏。
 */
export function formatSql(sql: string): string {
  const statements = splitStatements(sql);
  if (statements.length === 0) return sql;

  return statements
    .map((stmt) => {
      const literals: string[] = [];
      const masked = stmt.text.replace(
        /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`/g,
        (m) => {
          literals.push(m);
          return `\u0001${literals.length - 1}\u0001`;
        },
      );

      let out = masked;
      for (const keyword of KEYWORDS) {
        const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
        out = out.replace(new RegExp(`\\b${escaped}\\b`, "gi"), keyword);
      }
      // 统一空白，再在主要子句前换行
      out = out.replace(/[ \t]+/g, " ").trim();
      for (const keyword of LINE_BREAK_BEFORE) {
        const escaped = keyword.replace(/ /g, "\\s+");
        out = out.replace(new RegExp(`\\s+${escaped}\\b`, "g"), `\n  ${keyword}`);
      }
      out = out.replace(/\s*;\s*$/, "");
      out = out.replace(/\u0001(\d+)\u0001/g, (_, idx) => literals[Number(idx)] ?? "");
      return `${out};`;
    })
    .join("\n\n");
}

export function quoteIdent(name: string, type: "mysql" | "postgres"): string {
  return type === "mysql"
    ? `\`${name.replace(/`/g, "``")}\``
    : `"${name.replace(/"/g, '""')}"`;
}

/** 点击表/视图时生成的默认查询。 */
export function defaultQueryFor(name: string, type: "mysql" | "postgres", limit = 100): string {
  const quoted = type === "postgres" ? `public.${quoteIdent(name, "postgres")}` : quoteIdent(name, "mysql");
  return `SELECT * FROM ${quoted} LIMIT ${limit};`;
}
