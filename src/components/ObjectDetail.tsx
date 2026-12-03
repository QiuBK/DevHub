import { KeyRound, ListTree, FileCode2, Copy, Loader2, Info } from "lucide-react";
import type { ColumnInfo, DbObject, IndexInfo } from "../types/connection";

export type DetailTab = "columns" | "indexes" | "ddl";

const TYPE_LABEL: Record<string, string> = {
  table: "表", view: "视图", procedure: "存储过程", function: "函数",
};

interface Props {
  object: DbObject | null;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  ddl: string;
  loading: boolean;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onCopy: (text: string, label: string) => void;
}

export function ObjectDetail({ object, columns, indexes, ddl, loading, tab, onTabChange, onCopy }: Props) {
  if (!object) {
    return (
      <div className="object-detail empty-detail">
        <Info size={15} />
        <span>选择左侧对象查看字段、索引与 DDL</span>
      </div>
    );
  }

  const isRoutine = object.object_type === "procedure" || object.object_type === "function";

  return (
    <div className="object-detail">
      <div className="detail-header">
        <div className="detail-title" title={object.name}>
          <span className={`object-type-badge ${object.object_type}`}>{TYPE_LABEL[object.object_type] ?? object.object_type}</span>
          <strong>{object.name}</strong>
        </div>
        {loading && <Loader2 size={12} className="spin" />}
      </div>
      <div className="detail-tabs">
        <button className={tab === "columns" ? "active" : ""} onClick={() => onTabChange("columns")} disabled={isRoutine} title={isRoutine ? "例程没有字段列表" : "字段"}>
          <ListTree size={12} /> 字段 <em>{columns.length}</em>
        </button>
        <button className={tab === "indexes" ? "active" : ""} onClick={() => onTabChange("indexes")} disabled={isRoutine} title={isRoutine ? "例程没有索引" : "索引"}>
          <KeyRound size={12} /> 索引 <em>{indexes.length}</em>
        </button>
        <button className={tab === "ddl" ? "active" : ""} onClick={() => onTabChange("ddl")}>
          <FileCode2 size={12} /> {isRoutine ? "定义" : "DDL"}
        </button>
      </div>

      <div className="detail-body">
        {tab === "columns" && !isRoutine && (
          columns.length === 0 ? <div className="detail-empty">没有字段信息</div> : (
            <table className="detail-table">
              <thead><tr><th>字段</th><th>类型</th><th>空</th><th>默认值</th><th>说明</th></tr></thead>
              <tbody>
                {columns.map((c) => (
                  <tr key={`${c.ordinal}-${c.name}`}>
                    <td className="detail-col-name" title={c.name}>
                      {c.is_primary_key && <KeyRound size={10} className="pk" />}
                      {c.name}
                    </td>
                    <td className="mono" title={c.data_type}>{c.data_type}</td>
                    <td>{c.nullable ? "✓" : "—"}</td>
                    <td className="mono" title={c.default_value ?? ""}>{c.default_value ?? "—"}</td>
                    <td title={[c.extra, c.comment].filter(Boolean).join(" · ")}>{c.comment ?? c.extra ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "indexes" && !isRoutine && (
          indexes.length === 0 ? <div className="detail-empty">没有索引</div> : (
            <div className="index-list">
              {indexes.map((idx) => (
                <div className="index-item" key={idx.name} title={idx.definition ?? ""}>
                  <div className="index-head">
                    <KeyRound size={11} />
                    <strong>{idx.name}</strong>
                    {idx.primary && <span className="mini-badge primary">PRIMARY</span>}
                    {!idx.primary && idx.unique && <span className="mini-badge unique">UNIQUE</span>}
                    <span className="mini-badge">{idx.index_type}</span>
                  </div>
                  <div className="index-cols">{idx.columns.join(", ") || "—"}</div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === "ddl" && (
          <div className="ddl-view">
            <button className="btn tiny ddl-copy" onClick={() => onCopy(ddl, "DDL")}><Copy size={11} /> 复制</button>
            {ddl ? <pre>{ddl}</pre> : <div className="detail-empty">{loading ? "加载中..." : "没有可用的定义"}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
