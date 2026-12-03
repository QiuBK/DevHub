import { KeyRound, ListTree, FileCode2, Copy, Loader2, Info, Link2, Network } from "lucide-react";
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
  /** true = 主区「对象信息」文档标签（更宽的布局与更多信息列） */
  wide?: boolean;
}

export function ObjectDetail({ object, columns, indexes, ddl, loading, tab, onTabChange, onCopy, wide = false }: Props) {
  if (!object) {
    return (
      <div className={`object-detail empty-detail ${wide ? "wide" : ""}`}>
        <Info size={15} />
        <span>在左侧连接树中选择一个对象，或右键打开「对象信息」</span>
      </div>
    );
  }

  const isRoutine = object.object_type === "procedure" || object.object_type === "function";
  const rootClass = `object-detail ${wide ? "wide" : ""}`;

  return (
    <div className={rootClass}>
      {wide && (
        <div className="info-hero">
          <span className={`object-type-badge ${object.object_type}`}>{TYPE_LABEL[object.object_type] ?? object.object_type}</span>
          <strong>{object.name}</strong>
          {object.schema_name && <span className="info-schema">{object.schema_name}</span>}
          {object.row_count != null && <span className="result-meta">约 {object.row_count} 行</span>}
          {loading && <Loader2 size={12} className="spin" />}
        </div>
      )}
      {!wide && (
        <div className="detail-header">
          <div className="detail-title" title={object.name}>
            <span className={`object-type-badge ${object.object_type}`}>{TYPE_LABEL[object.object_type] ?? object.object_type}</span>
            <strong>{object.name}</strong>
          </div>
          {loading && <Loader2 size={12} className="spin" />}
        </div>
      )}

      <div className="detail-tabs">
        <button className={tab === "ddl" ? "active" : ""} onClick={() => onTabChange("ddl")}>
          <FileCode2 size={12} /> {isRoutine ? "定义" : "DDL"}
        </button>
        <button className={tab === "columns" ? "active" : ""} onClick={() => onTabChange("columns")} disabled={isRoutine} title={isRoutine ? "例程没有字段列表" : "字段"}>
          <ListTree size={12} /> 字段 <em>{columns.length}</em>
        </button>
        <button className={tab === "indexes" ? "active" : ""} onClick={() => onTabChange("indexes")} disabled={isRoutine} title={isRoutine ? "例程没有索引" : "索引"}>
          <KeyRound size={12} /> 索引 <em>{indexes.length}</em>
        </button>
        {wide && <button disabled title="暂未实现"><Link2 size={12} /> 外键</button>}
        {wide && <button disabled title="暂未实现"><Network size={12} /> 依赖</button>}
      </div>

      <div className="detail-body">
        {tab === "columns" && !isRoutine && (
          columns.length === 0 ? <div className="detail-empty">没有字段信息</div> : (
            <table className={`detail-table ${wide ? "wide" : ""}`}>
              <thead>
                <tr>
                  <th>#</th><th>字段</th><th>类型</th><th>可空</th><th>主键</th>
                  <th>默认值</th>{wide && <th>额外属性</th>}<th>说明</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((c) => (
                  <tr key={`${c.ordinal}-${c.name}`}>
                    <td className="mono">{c.ordinal}</td>
                    <td className="detail-col-name" title={c.name}>
                      {c.is_primary_key && <KeyRound size={10} className="pk" />}{c.name}
                    </td>
                    <td className="mono" title={c.data_type}>{c.data_type}</td>
                    <td>{c.nullable ? "✓" : "—"}</td>
                    <td>{c.is_primary_key ? "✓" : "—"}</td>
                    <td className="mono" title={c.default_value ?? ""}>{c.default_value ?? "—"}</td>
                    {wide && <td className="mono" title={c.extra ?? ""}>{c.extra ?? "—"}</td>}
                    <td title={c.comment ?? ""}>{c.comment ?? "—"}</td>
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
                  {wide && idx.definition && <pre className="index-def">{idx.definition}</pre>}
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
