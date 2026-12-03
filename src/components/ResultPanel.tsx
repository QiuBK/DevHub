import { useMemo, useState } from "react";
import {
  Download, Copy, Search, ChevronLeft, ChevronRight, CircleCheck, CircleAlert,
  Clock3, History, Trash2, List, Table2, X, Loader2,
} from "lucide-react";
import { ModalOverlay } from "./ModalOverlay";
import { CellKindIcon } from "./CellKindIcon";
import { formatCell, copyText, serializeResult } from "../lib/export";
import { cellKind, columnKind, KIND_LABEL } from "../lib/cell";
import type { HistoryEntry, QueryResult, StatementLog } from "../types/connection";

export type ResultView = "data" | "messages" | "history";

interface Props {
  result: QueryResult | null;
  logs: StatementLog[];
  error: string | null;
  running: boolean;
  history: HistoryEntry[];
  view: ResultView;
  onViewChange: (view: ResultView) => void;
  onExport: (filteredRows: unknown[][]) => void;
  onStatus: (text: string, kind?: "info" | "success" | "error") => void;
  onUseSql: (sql: string) => void;
  onClearHistory: () => void;
}

const PAGE_SIZES = [50, 100, 500, 0] as const;

export function ResultPanel({
  result, logs, error, running, history, view, onViewChange,
  onExport, onStatus, onUseSql, onClearHistory,
}: Props) {
  const [filter, setFilter] = useState("");
  const [pageSize, setPageSize] = useState<number>(100);
  const [page, setPage] = useState(0);
  const [cellDetail, setCellDetail] = useState<string | null>(null);

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return result.rows;
    return result.rows.filter((row) => row.some((cell) => formatCell(cell).toLowerCase().includes(q)));
  }, [result, filter]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = pageSize === 0
    ? filteredRows
    : filteredRows.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const startIndex = pageSize === 0 ? 0 : safePage * pageSize;

  const kinds = useMemo(
    () => (result?.columns ?? []).map((_, i) => columnKind(result?.rows ?? [], i)),
    [result],
  );

  const doCopy = async (format: "csv" | "json") => {
    if (!result) return;
    const text = serializeResult(result, format, { rows: filteredRows, includeHeader: true });
    const ok = await copyText(text);
    onStatus(ok ? `已复制 ${filteredRows.length} 行为 ${format.toUpperCase()}` : "复制失败", ok ? "success" : "error");
  };

  return (
    <div className="result-panel">
      <div className="result-toolbar">
        <div className="result-views">
          <button className={view === "data" ? "active" : ""} onClick={() => onViewChange("data")}>
            <Table2 size={12} /> 结果 {result ? <em>{result.row_count}</em> : null}
          </button>
          <button className={view === "messages" ? "active" : ""} onClick={() => onViewChange("messages")}>
            <List size={12} /> 消息 {logs.length ? <em>{logs.length}</em> : null}
          </button>
          <button className={view === "history" ? "active" : ""} onClick={() => onViewChange("history")}>
            <History size={12} /> 历史 {history.length ? <em>{history.length}</em> : null}
          </button>
        </div>
        <div className="result-actions">
          {result && (
            <>
              <span className="result-meta">
                {result.row_count} 行 · {result.elapsed_ms}ms{result.truncated ? " · 已截断" : ""}
              </span>
              <button className="btn tiny" onClick={() => doCopy("csv")} title="复制为 CSV"><Copy size={11} /> CSV</button>
              <button className="btn tiny" onClick={() => doCopy("json")} title="复制为 JSON"><Copy size={11} /> JSON</button>
              <button className="btn tiny primary" onClick={() => onExport(filteredRows)} title="导出到文件"><Download size={11} /> 导出</button>
            </>
          )}
        </div>
      </div>

      {error && view !== "history" && <div className="notice-bar error"><CircleAlert size={12} /> {error}</div>}

      {view === "data" && (
        <>
          <div className="result-subbar">
            <div className="result-filter">
              <Search size={12} />
              <input value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} placeholder="筛选结果行..." aria-label="筛选结果行" />
              {filter && <button className="icon-btn tiny" onClick={() => setFilter("")}><X size={11} /></button>}
            </div>
            <span className="result-meta">{filter ? `${filteredRows.length}/${result?.row_count ?? 0} 行` : ""}</span>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} aria-label="每页行数">
              {PAGE_SIZES.map((s) => <option key={s} value={s}>{s === 0 ? "全部" : `${s} 行/页`}</option>)}
            </select>
            <div className="pager">
              <button className="icon-btn tiny" disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}><ChevronLeft size={13} /></button>
              <span>{safePage + 1}/{totalPages}</span>
              <button className="icon-btn tiny" disabled={safePage >= totalPages - 1} onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}><ChevronRight size={13} /></button>
            </div>
          </div>

          {running ? (
            <div className="result-empty"><Loader2 size={16} className="spin" /> 执行中...</div>
          ) : !result || result.columns.length === 0 ? (
            <div className="result-empty">
              {logs.length > 0
                ? `执行完成${logs.length > 1 ? `（${logs.length} 条语句）` : ""}，无结果集；切到「消息」查看影响行数`
                : "执行查询后在这里显示结果"}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="row-num">#</th>
                    {result.columns.map((c, i) => (
                      <th key={i} title={`${c} · ${KIND_LABEL[kinds[i]]}`}>
                        <CellKindIcon kind={kinds[i]} /> {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, ri) => (
                    <tr key={startIndex + ri}>
                      <td className="row-num">{startIndex + ri + 1}</td>
                      {row.map((cell, ci) => {
                        const text = formatCell(cell);
                        return (
                          <td key={ci} className={`cell-${cellKind(cell)}`} title={text}
                            onClick={() => setCellDetail(text)}>{text}</td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {visibleRows.length === 0 && <div className="result-empty">没有匹配的行</div>}
            </div>
          )}
        </>
      )}

      {view === "messages" && (
        <div className="message-list">
          {logs.length === 0 && !running && <div className="result-empty">还没有执行记录</div>}
          {running && <div className="message-row"><Loader2 size={13} className="spin" /> 正在执行...</div>}
          {logs.map((log, i) => (
            <div className={`message-row ${log.ok ? "ok" : "fail"}`} key={i}>
              <div className="message-head">
                {log.ok ? <CircleCheck size={13} /> : <CircleAlert size={13} />}
                <strong>#{i + 1}</strong>
                <span className="message-sql" title={log.sql}>{log.sql.replace(/\s+/g, " ").slice(0, 110)}</span>
                <span className="message-time"><Clock3 size={11} /> {log.elapsed_ms}ms</span>
              </div>
              <div className="message-body">
                <span>{log.message || (log.ok ? "执行成功" : "执行失败")}</span>
                {/* 后端 message 已包含「返回 N 行 / 影响 N 行」，仅在未涵盖时才补充，避免重复 */}
                {log.affected_rows != null && !log.message.includes("影响") && <span>影响 {log.affected_rows} 行</span>}
                {log.row_count > 0 && !log.message.includes("返回") && <span>返回 {log.row_count} 行</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === "history" && (
        <div className="history-list">
          <div className="history-toolbar">
            <span>最近 {history.length} 条（按连接保存）</span>
            <button className="btn tiny" onClick={onClearHistory}><Trash2 size={11} /> 清空</button>
          </div>
          {history.length === 0 && <div className="result-empty">暂无查询历史</div>}
          {history.map((entry) => (
            <button className="history-item" key={entry.id} onClick={() => onUseSql(entry.sql)} title="点击填入当前标签">
              <span className={`history-dot ${entry.ok ? "ok" : "fail"}`} />
              <span className="history-sql">{entry.sql.replace(/\s+/g, " ").slice(0, 160)}</span>
              <span className="history-meta">
                {new Date(entry.at).toLocaleTimeString()} · {entry.elapsed_ms}ms · {entry.row_count} 行
              </span>
            </button>
          ))}
        </div>
      )}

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
    </div>
  );
}
