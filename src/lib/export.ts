import type { QueryResult } from "../types/connection";

export type ExportFormat = "csv" | "tsv" | "json" | "markdown" | "sql";

export const EXPORT_FORMATS: { value: ExportFormat; label: string; ext: string; hint: string }[] = [
  { value: "csv", label: "CSV", ext: "csv", hint: "Excel / 表格软件，含 BOM 与表头" },
  { value: "tsv", label: "TSV", ext: "tsv", hint: "制表符分隔，适合粘贴到表格" },
  { value: "json", label: "JSON", ext: "json", hint: "对象数组，保留数据类型" },
  { value: "markdown", label: "Markdown", ext: "md", hint: "文档表格" },
  { value: "sql", label: "SQL INSERT", ext: "sql", hint: "可重新导入的 INSERT 语句" },
];

export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function csvField(value: unknown, delimiter: string): string {
  if (value === null || value === undefined) return "";
  const text = formatCell(value);
  if (text.includes(delimiter) || text.includes('"') || text.includes("\n") || text.includes("\r")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const text = formatCell(value).replace(/'/g, "''");
  return `'${text}'`;
}

function quoteIdentForSql(name: string): string {
  return `\`${name.replace(/`/g, "``")}\``;
}

export interface SerializeOptions {
  /** SQL INSERT 的目标表名 */
  tableName?: string;
  /** 仅导出过滤/分页后的行 */
  rows?: unknown[][];
  /** 导出结果是否包含表头 */
  includeHeader?: boolean;
}

export function serializeResult(result: QueryResult, format: ExportFormat, opts: SerializeOptions = {}): string {
  const rows = opts.rows ?? result.rows;
  const includeHeader = opts.includeHeader ?? true;
  const header = result.columns;

  switch (format) {
    case "csv":
    case "tsv": {
      const delimiter = format === "csv" ? "," : "\t";
      const lines: string[] = [];
      if (includeHeader) lines.push(header.map((c) => csvField(c, delimiter)).join(delimiter));
      for (const row of rows) lines.push(row.map((c) => csvField(c, delimiter)).join(delimiter));
      const body = lines.join("\r\n");
      // CSV 加 BOM，Excel 打开中文不乱码
      return format === "csv" ? `\uFEFF${body}` : body;
    }
    case "json": {
      const objects = rows.map((row) => {
        const obj: Record<string, unknown> = {};
        header.forEach((c, i) => { obj[c || `column_${i + 1}`] = row[i] ?? null; });
        return obj;
      });
      return JSON.stringify(objects, null, 2);
    }
    case "markdown": {
      const cell = (v: unknown) => formatCell(v).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
      const lines: string[] = [];
      if (header.length === 0) return "";
      lines.push(`| ${header.map(cell).join(" | ")} |`);
      lines.push(`| ${header.map(() => "---").join(" | ")} |`);
      for (const row of rows) lines.push(`| ${row.map(cell).join(" | ")} |`);
      return lines.join("\n");
    }
    case "sql": {
      if (header.length === 0 || rows.length === 0) return "-- 没有可导出的行";
      const table = quoteIdentForSql(opts.tableName?.trim() || "exported_result");
      const cols = header.map((c) => quoteIdentForSql(c || "column")).join(", ");
      const values = rows.map((row) => `  (${row.map(sqlLiteral).join(", ")})`).join(",\n");
      return `INSERT INTO ${table} (${cols}) VALUES\n${values};\n`;
    }
    default:
      return "";
  }
}

export function extensionFor(format: ExportFormat): string {
  return EXPORT_FORMATS.find((f) => f.value === format)?.ext ?? "txt";
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return cleaned || "query_result";
}

/** 生成带时间戳的默认文件名（不含扩展名）。 */
export function defaultExportName(base: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${safeFileName(base)}_${stamp}`;
}

/** 浏览器/Tauri WebView 剪贴板写入，失败时返回 false 由调用方提示。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 继续尝试降级方案 */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
