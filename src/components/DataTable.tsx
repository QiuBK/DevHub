import { useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshCw, Search, X, Download, Copy, Columns,
  Loader2, LockKeyhole, ChevronDown, ArrowUp, ArrowDown,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { formatCell, copyText } from "../lib/export";
import { cellKind, columnKind, KIND_LABEL } from "../lib/cell";
import { CellKindIcon } from "./CellKindIcon";
import { ModalOverlay } from "./ModalOverlay";
import { ExportDialog } from "./ExportDialog";
import type { DbObject, QueryResult } from "../types/connection";

const EMPTY_RESULT: QueryResult = {
  columns: [], rows: [], row_count: 0, elapsed_ms: 0,
  truncated: false, affected_rows: null, message: null,
};

const TYPE_LABEL: Record<string, string> = {
  table: "表", view: "视图", procedure: "存储过程", function: "函数",
};

interface Props {
  connId: string;
  object: DbObject;
  onStatus: (text: string, kind?: "info" | "success" | "error") => void;
}

/**
 * 路线 A 的只读数据表视图：双击左侧树里的表/视图时作为独立文档标签打开。
 * 复用后端 preview_table，不引入任何写库能力。
 */
export function DataTable({ connId, object, onStatus }: Props) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [cellDetail, setCellDetail] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // 点击浮层外部或按 Escape 收起「列」菜单，避免打开导出 / 单元格弹窗后菜单残留，
  // 也避免残留菜单吞掉本该落到数据网格上的点击。
  useEffect(() => {
    if (!columnsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setColumnsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setColumnsOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [columnsOpen]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await api.previewTable(connId, object.name, 100));
    } catch (err) {
      setError(errorMessage(err));
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [connId, object.name]);

  const kinds = useMemo(
    () => (result?.columns ?? []).map((_, i) => columnKind(result?.rows ?? [], i)),
    [result],
  );

  const visibleColumns = useMemo(
    () => (result?.columns ?? []).map((name, i) => ({ name, i })).filter((c) => !hidden.has(c.i)),
    [result, hidden],
  );

  const rows = useMemo(() => {
    if (!result) return [];
    const q = filter.trim().toLowerCase();
    let list = q
      ? result.rows.filter((row) => row.some((cell) => formatCell(cell).toLowerCase().includes(q)))
      : result.rows.slice();
    if (sort) {
      list = list.slice().sort((a, b) => {
        const av = a[sort.col], bv = b[sort.col];
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        let cmp: number;
        if (cellKind(av) === "number" && cellKind(bv) === "number") cmp = Number(av) - Number(bv);
        else cmp = formatCell(av).localeCompare(formatCell(bv), undefined, { numeric: true });
        return sort.dir === "asc" ? cmp : -cmp;
      });
    }
    return list;
  }, [result, filter, sort]);

  const toggleSort = (col: number) => {
    setSort((prev) => prev?.col === col
      ? (prev.dir === "asc" ? { col, dir: "desc" } : null)
      : { col, dir: "asc" });
  };

  const copyRows = async () => {
    if (!result) return;
    const head = result.columns.filter((_, i) => !hidden.has(i)).join("\t");
    const body = rows.map((row) => row.filter((_, i) => !hidden.has(i)).map(formatCell).join("\t")).join("\n");
    const ok = await copyText(`${head}\n${body}`);
    onStatus(ok ? `已复制 ${rows.length} 行` : "复制失败", ok ? "success" : "error");
  };

  return (
    <div className="data-table-view">
      <div className="datatable-toolbar">
        <span className={`object-type-badge ${object.object_type}`}>{TYPE_LABEL[object.object_type] ?? object.object_type}</span>
        <strong className="datatable-title">{object.name}</strong>
        <span className="readonly-badge"><LockKeyhole size={11} /> 只读</span>
        <span className="result-meta">
          {result ? `${result.row_count} 行 · ${result.elapsed_ms}ms · 最多 100 行` : "—"}
        </span>
        <div className="toolbar-spacer" />
        <div className="result-filter">
          <Search size={12} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="筛选行..." aria-label="筛选数据行" />
          {filter && <button className="icon-btn tiny" onClick={() => setFilter("")}><X size={11} /></button>}
        </div>
        <div className="column-picker" ref={pickerRef}>
          <button className="btn tiny" onClick={() => setColumnsOpen((v) => !v)}>
            <Columns size={11} /> 列 <ChevronDown size={10} />
          </button>
          {columnsOpen && (
            <div className="column-menu" onClick={(e) => e.stopPropagation()}>
              <div className="column-menu-title">显示的列（右键列头可快速隐藏）</div>
              {(result?.columns ?? []).map((name, i) => (
                <label key={i} className="column-option">
                  <input
                    type="checkbox"
                    checked={!hidden.has(i)}
                    onChange={() => setHidden((prev) => {
                      const next = new Set(prev);
                      if (next.has(i)) next.delete(i); else next.add(i);
                      return next;
                    })}
                  />
                  <span>{name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <button className="btn tiny" onClick={() => void copyRows()} title="复制可见行（TSV）"><Copy size={11} /> 复制</button>
        <button className="btn tiny" onClick={() => setExportOpen(true)} title="导出到文件"><Download size={11} /> 导出</button>
        <button className="icon-btn tiny" onClick={() => void load()} title="刷新数据 F5"><RefreshCw size={13} className={loading ? "spin" : ""} /></button>
      </div>

      {error && <div className="notice-bar error"><X size={12} /> {error}</div>}

      <div className="table-scroll datatable-scroll">
        {loading && !result ? (
          <div className="result-empty"><Loader2 size={16} className="spin" /> 正在读取 {object.name} ...</div>
        ) : !result || result.columns.length === 0 ? (
          <div className="result-empty">{error ? "读取失败" : "没有返回数据"}</div>
        ) : visibleColumns.length === 0 ? (
          <div className="result-empty">所有列都被隐藏了，请在「列」中恢复</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th className="row-num">#</th>
                {visibleColumns.map(({ name, i }) => (
                  <th
                    key={i}
                    className="sortable"
                    title={`${name} · ${KIND_LABEL[kinds[i]]} · 点击排序，右键隐藏`}
                    onClick={() => toggleSort(i)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setHidden((prev) => new Set(prev).add(i));
                    }}
                  >
                    <CellKindIcon kind={kinds[i]} />
                    {name}
                    {sort?.col === i && (sort.dir === "asc" ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  <td className="row-num">{ri + 1}</td>
                  {visibleColumns.map(({ i }) => {
                    const value = row[i];
                    const text = formatCell(value);
                    return (
                      <td
                        key={i}
                        className={`cell-${cellKind(value)}`}
                        title={text}
                        onClick={() => setCellDetail(text)}
                      >{text}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {result && rows.length === 0 && !loading && <div className="result-empty">没有匹配的行</div>}
      </div>

      <div className="notice-bar info readonly-hint">
        <LockKeyhole size={12} />
        <span>只读模式 · 本版不含行编辑与事务提交；单击单元格查看完整内容，双击左侧对象可重新打开数据表</span>
        <span className="readonly-hint-right">{filter ? `${rows.length}/${result?.row_count ?? 0} 行` : ""}</span>
      </div>

      {cellDetail !== null && (
        <ModalOverlay onClose={() => setCellDetail(null)}>
          <div className="modal cell-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h2>单元格内容</h2><button className="icon-btn" onClick={() => setCellDetail(null)}><X size={15} /></button></div>
            <div className="modal-body"><pre className="cell-value">{cellDetail}</pre></div>
            <div className="modal-footer">
              <button className="btn" onClick={async () => { await copyText(cellDetail); onStatus("已复制单元格内容", "success"); }}><Copy size={13} /> 复制</button>
              <button className="btn primary" onClick={() => setCellDetail(null)}>关闭</button>
            </div>
          </div>
        </ModalOverlay>
      )}

      <ExportDialog
        open={exportOpen}
        result={result ?? EMPTY_RESULT}
        filteredRows={rows}
        tableName={object.name}
        onClose={() => setExportOpen(false)}
        onStatus={onStatus}
      />
    </div>
  );
}
