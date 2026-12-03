import { useEffect, useMemo, useState } from "react";
import { Download, Copy, CheckCircle2, X } from "lucide-react";
import { ModalOverlay } from "./ModalOverlay";
import { api, errorMessage, reportError } from "../lib/api";
import {
  EXPORT_FORMATS, copyText, defaultExportName, extensionFor, safeFileName,
  serializeResult, type ExportFormat,
} from "../lib/export";
import type { QueryResult } from "../types/connection";

interface Props {
  open: boolean;
  result: QueryResult;
  /** 当前过滤后的行，用于「仅导出可见行」 */
  filteredRows: unknown[][];
  tableName: string;
  onClose: () => void;
  onStatus: (text: string, kind?: "info" | "success" | "error") => void;
}

export function ExportDialog({ open, result, filteredRows, tableName, onClose, onStatus }: Props) {
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [scope, setScope] = useState<"all" | "filtered">("all");
  const [includeHeader, setIncludeHeader] = useState(true);
  const [fileName, setFileName] = useState("query_result");
  const [dir, setDir] = useState("");
  const [path, setPath] = useState("");
  const [pathEdited, setPathEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSavedPath(null);
    setFormat("csv");
    setScope("all");
    setIncludeHeader(true);
    setFileName(defaultExportName(tableName || "query_result"));
    setPathEdited(false);
    api.exportDefaultDir().then(setDir).catch(() => setDir(""));
  }, [open, tableName]);

  // 目录 / 文件名 / 格式变化时自动拼出完整路径；用户手动改过路径后不再覆盖。
  useEffect(() => {
    if (!open || pathEdited) return;
    const ext = extensionFor(format);
    const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
    setPath([dir.replace(/[\\/]+$/, ""), `${fileName || "query_result"}.${ext}`].filter(Boolean).join(sep));
  }, [open, dir, fileName, format, pathEdited]);

  const rows = scope === "filtered" ? filteredRows : result.rows;
  const content = useMemo(
    () => serializeResult(result, format, { rows, tableName, includeHeader }),
    [result, format, rows, tableName, includeHeader],
  );

  if (!open) return null;

  const resetSaved = () => setSavedPath(null);

  const handleExport = async () => {
    if (!content.trim()) { onStatus("没有可导出的内容", "error"); return; }
    setSaving(true);
    try {
      const saved = await api.exportData(path, content);
      setSavedPath(saved);
      onStatus(`已导出 ${rows.length} 行 → ${saved}`, "success");
    } catch (err) {
      reportError("exportData", err);
      onStatus(`导出失败：${errorMessage(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyText(text);
    onStatus(ok ? `${label}已复制到剪贴板` : "复制失败，请手动选择文本复制", ok ? "success" : "error");
  };

  return (
    <ModalOverlay onClose={onClose}>
      <div className="modal export-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2><Download size={15} /> 导出查询结果</h2>
          <button className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>导出格式</label>
            <div className="format-grid">
              {EXPORT_FORMATS.map((f) => (
                <button
                  key={f.value}
                  className={`format-option ${format === f.value ? "active" : ""}`}
                  onClick={() => { setFormat(f.value); resetSaved(); }}
                >
                  <strong>.{f.ext}</strong>
                  <span>{f.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="export-name">文件名</label>
              <input id="export-name" value={fileName}
                onChange={(e) => { setFileName(safeFileName(e.target.value)); resetSaved(); }} />
            </div>
            <div className="field narrow">
              <label htmlFor="export-scope">范围</label>
              <select id="export-scope" value={scope}
                onChange={(e) => { setScope(e.target.value as "all" | "filtered"); resetSaved(); }}>
                <option value="all">全部 {result.rows.length} 行</option>
                <option value="filtered">当前筛选 {filteredRows.length} 行</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="export-dir">导出目录（可改成桌面等任意位置）</label>
            <input id="export-dir" value={dir} onChange={(e) => { setDir(e.target.value); setPathEdited(false); resetSaved(); }} />
          </div>

          <div className="field">
            <label htmlFor="export-path">完整保存路径（可直接编辑）</label>
            <input id="export-path" value={path}
              onChange={(e) => { setPath(e.target.value); setPathEdited(true); resetSaved(); }} />
          </div>

          <label className="check-row">
            <input type="checkbox" checked={includeHeader}
              onChange={(e) => { setIncludeHeader(e.target.checked); resetSaved(); }} />
            包含表头（CSV / TSV / Markdown）
          </label>

          <div className="field">
            <label>内容预览</label>
            <pre className="export-preview">{content.slice(0, 700) || "（无内容）"}{content.length > 700 ? "\n…" : ""}</pre>
          </div>

          {savedPath && (
            <div className="export-success">
              <CheckCircle2 size={16} />
              <div><strong>导出成功</strong><span>{savedPath}</span></div>
              <button className="btn tiny" onClick={() => handleCopy(savedPath, "路径")}><Copy size={11} /> 复制路径</button>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn ghost" onClick={() => handleCopy(content, "导出内容")}><Copy size={13} /> 仅复制内容</button>
          <button className="btn" onClick={onClose}>关闭</button>
          <button className="btn primary" onClick={handleExport} disabled={saving}>
            {saving ? "导出中..." : <><Download size={13} /> 导出文件</>}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
