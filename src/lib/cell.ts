/** 结果网格的数据类型推断：用于列头图标与单元格着色。 */
export type CellKind = "null" | "number" | "boolean" | "date" | "object" | "text";

export function cellKind(value: unknown): CellKind {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "object") return "object";
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?/.test(s)) return "date";
  if (/^-?\d+(\.\d+)?$/.test(s) && s.length < 20) return "number";
  if (/^(true|false|t|f)$/i.test(s)) return "boolean";
  return "text";
}

/** 用前 50 行的非空值投票，推断整列类型（避免单行 NULL 把整列判成文本）。 */
export function columnKind(rows: unknown[][], columnIndex: number): CellKind {
  const counts = new Map<CellKind, number>();
  for (const row of rows.slice(0, 50)) {
    const kind = cellKind(row[columnIndex]);
    if (kind === "null") continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  let best: CellKind = "text";
  let max = 0;
  counts.forEach((count, kind) => {
    if (count > max) { max = count; best = kind; }
  });
  return best;
}

/** 列的显示名（供图标 title 用） */
export const KIND_LABEL: Record<CellKind, string> = {
  null: "空值", number: "数值", boolean: "布尔", date: "日期时间", object: "JSON / 对象", text: "文本",
};
