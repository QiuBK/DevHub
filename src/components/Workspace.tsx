import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Database, Play, RefreshCw, KeyRound, Clock3,
  Loader2, FileCode2, Plus, X, Wand2, MessageSquare, Scissors, ChevronDown,
  Copy, Maximize2, Minimize2, Pin, Table2, Info, ListTree, CircleCheck,
  CircleAlert, Layers,
} from "lucide-react";
import { api, errorMessage, reportError } from "../lib/api";
import { useAppStore } from "../store/appStore";
import { useExplorerStore } from "../store/explorerStore";
import { DataTable } from "./DataTable";
import { ObjectDetail, type DetailTab } from "./ObjectDetail";
import { ResultPanel, type ResultView } from "./ResultPanel";
import { ExportDialog } from "./ExportDialog";
import { Kbd } from "./Kbd";
import type { SqlEditorApi } from "./SqlEditor";
import { addHistory, clearHistory, loadHistory } from "../lib/history";
import { splitStatements } from "../lib/sql";
import { copyText } from "../lib/export";
import type {
  ConnectionConfig, DbObject, HistoryEntry, QueryResult, RedisValue,
  StatementLog,
} from "../types/connection";

// Monaco 体积较大，拆为独立 chunk，仅在打开 SQL 查询标签时加载
const SqlEditor = lazy(() => import("./SqlEditor"));

const EMPTY_RESULT: QueryResult = {
  columns: [], rows: [], row_count: 0, elapsed_ms: 0,
  truncated: false, affected_rows: null, message: null,
};

type DocKind = "sql" | "table" | "info";

interface Doc {
  id: string;
  kind: DocKind;
  title: string;
  pinned: boolean;
  // SQL 文档
  sql: string;
  result: QueryResult | null;
  logs: StatementLog[];
  error: string | null;
  running: boolean;
  objectName: string | null;
  // 数据表 / 对象信息文档
  object: DbObject | null;
}

let docSeq = 0;
function newSqlDoc(): Doc {
  docSeq += 1;
  return {
    id: `doc-${Date.now()}-${docSeq}`,
    kind: "sql", title: `查询 ${docSeq}`, pinned: false,
    sql: "", result: null, logs: [], error: null, running: false,
    objectName: null, object: null,
  };
}

const KIND_LABEL: Record<DocKind, string> = { sql: "查询", table: "数据表", info: "对象信息" };

/**
 * 按连接缓存已打开的文档标签。Workspace 会在 SQL / Redis 工作区之间切换组件，
 * 若状态只放在 SqlWorkspace 内部，来回切换连接就会丢掉所有标签。
 */
const docCache = new Map<string, { docs: Doc[]; activeId: string }>();

export function Workspace() {
  const { selectedId, connections, activeIds, openConnection, setStatus } = useAppStore();
  const conn = connections.find((c) => c.id === selectedId);

  if (!conn) {
    return (
      <main className="workspace empty-workspace">
        <div className="empty-hero">
          <div className="empty-icon"><Database size={40} /></div>
          <h2>选择一个连接开始</h2>
          <p>在左侧连接树中展开连接，双击表打开数据表，或新建查询编写 SQL</p>
        </div>
      </main>
    );
  }

  if (!activeIds.includes(conn.id)) {
    return (
      <main className="workspace empty-workspace">
        <div className="empty-hero">
          <div className="empty-icon"><Database size={40} /></div>
          <h2>{conn.name}</h2>
          <p>{conn.host}:{conn.port} · 连接未激活</p>
          <button
            className="btn primary"
            onClick={async () => {
              try { await openConnection(conn.id); } catch (e) { setStatus(errorMessage(e), "error"); }
            }}
          >连接</button>
        </div>
      </main>
    );
  }

  if (conn.connection_type === "redis") return <RedisWorkspace conn={conn} />;
  return <SqlWorkspace conn={conn} />;
}

/* ---------------- SQL 工作区：多文档标签 ---------------- */

function SqlWorkspace({ conn }: { conn: ConnectionConfig }) {
  const { setStatus, theme } = useAppStore();
  const {
    objects, detail, selected, openRequest, insertRequest, refreshObjects, ensureObjects,
    setDetailTab, consumeOpenRequest, consumeInsertRequest,
  } = useExplorerStore();
  const editorTheme = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    ? "devhub-dark" : "light";

  const [docs, setDocs] = useState<Doc[]>(() => docCache.get(conn.id)?.docs ?? [newSqlDoc()]);
  const [activeDocId, setActiveDocId] = useState(() => {
    const cached = docCache.get(conn.id);
    return cached?.activeId ?? docCache.get(conn.id)?.docs[0].id ?? docs[0].id;
  });
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [resultView, setResultView] = useState<ResultView>("data");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRows, setExportRows] = useState<unknown[][]>([]);
  const [editorTall, setEditorTall] = useState(false);
  const [execMenuOpen, setExecMenuOpen] = useState(false);
  const [continueOnError, setContinueOnError] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [docMenu, setDocMenu] = useState<{ x: number; y: number; id: string } | null>(null);

  const editorApiRef = useRef<SqlEditorApi | null>(null);
  const docsRef = useRef(docs);
  useEffect(() => { docsRef.current = docs; }, [docs]);
  const activeDocIdRef = useRef(activeDocId);
  useEffect(() => { activeDocIdRef.current = activeDocId; }, [activeDocId]);

  const activeDoc = docs.find((d) => d.id === activeDocId) ?? docs[0];
  const activeSqlDoc = activeDoc.kind === "sql" ? activeDoc : null;

  const updateDoc = (id: string, patch: Partial<Doc>) => {
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  useEffect(() => {
    setResultView("data");
    setHistory(loadHistory(conn.id));
    void ensureObjects(conn.id);
    // 只在连接切换时重置临时 UI 状态；文档标签由 docCache 保留
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.id]);

  useEffect(() => {
    docCache.set(conn.id, { docs, activeId: activeDocId });
  }, [conn.id, docs, activeDocId]);

  // 点击空白处 / 按 Escape 收起浮层
  useEffect(() => {
    if (!execMenuOpen && !docMenu) return;
    const close = () => { setExecMenuOpen(false); setDocMenu(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [execMenuOpen, docMenu]);

  /** 左侧连接树双击 / 右键 → 打开对应文档标签 */
  useEffect(() => {
    if (!openRequest) return;
    if (openRequest.connId !== conn.id) { consumeOpenRequest(); return; }
    const existing = docsRef.current.find(
      (d) => d.kind === openRequest.kind && d.object?.name === openRequest.object.name,
    );
    if (existing) { setActiveDocId(existing.id); consumeOpenRequest(); return; }
    docSeq += 1;
    const created: Doc = {
      id: `doc-${Date.now()}-${docSeq}`,
      kind: openRequest.kind,
      title: openRequest.object.name,
      pinned: false,
      sql: "", result: null, logs: [], error: null, running: false,
      objectName: openRequest.object.name,
      object: openRequest.object,
    };
    setDocs((prev) => [...prev, created]);
    setActiveDocId(created.id);
    consumeOpenRequest();
  }, [openRequest, conn.id, consumeOpenRequest]);

  /** 右键「生成 SELECT」→ 送入查询标签 */
  useEffect(() => {
    if (!insertRequest) return;
    let target = docsRef.current.find((d) => d.id === activeDocIdRef.current && d.kind === "sql")
      ?? docsRef.current.find((d) => d.kind === "sql" && !d.pinned);
    if (!target) {
      target = newSqlDoc();
      setDocs((prev) => [...prev, target!]);
    }
    setActiveDocId(target.id);
    const nextSql = target.sql.trim() ? `${target.sql.trim()}\n\n${insertRequest.text}` : insertRequest.text;
    updateDoc(target.id, { sql: nextSql });
    consumeInsertRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertRequest, consumeInsertRequest]);

  /** 执行一段 SQL（可能含多条语句），逐条调用后端并汇总消息。 */
  const execute = async (targetSql: string, source: string) => {
    const statements = splitStatements(targetSql);
    if (statements.length === 0) {
      setStatus("没有可执行的 SQL 语句", "error");
      setResultView("messages");
      return;
    }

    // 把结果写到合适的 SQL 文档：非 SQL 文档时复用/新建查询标签；
    // 已固定的结果标签不被覆盖，自动派生一个新标签承载本次结果。
    let tabId = activeDocIdRef.current;
    const current = docsRef.current.find((d) => d.id === tabId) ?? docsRef.current[0];
    if (current.kind !== "sql" || current.pinned) {
      const reusable = current.kind === "sql" && current.pinned
        ? null
        : docsRef.current.find((d) => d.kind === "sql" && !d.pinned);
      const created: Doc = reusable ?? { ...newSqlDoc(), sql: targetSql };
      if (!reusable) setDocs((prev) => [...prev, created]);
      tabId = created.id;
      docsRef.current = reusable ? docsRef.current : [...docsRef.current, created];
      activeDocIdRef.current = tabId;
      setActiveDocId(tabId);
    }

    updateDoc(tabId, { running: true, logs: [], error: null, result: null });
    setResultView("data");

    const logs: StatementLog[] = [];
    let lastResult: QueryResult | null = null;
    let firstError: string | null = null;
    const totalStart = performance.now();

    for (const statement of statements) {
      const started = performance.now();
      try {
        const data = await api.executeSql(conn.id, statement.text);
        const elapsed = Math.max(1, Math.round(performance.now() - started));
        logs.push({
          sql: statement.text, ok: true,
          message: data.message ?? "执行成功",
          elapsed_ms: elapsed,
          row_count: data.row_count,
          affected_rows: data.affected_rows,
        });
        if (data.columns.length > 0) lastResult = data;
      } catch (err) {
        const message = errorMessage(err);
        logs.push({
          sql: statement.text, ok: false, message,
          elapsed_ms: Math.max(1, Math.round(performance.now() - started)),
          row_count: 0, affected_rows: null,
        });
        // 只保留首条错误，避免「遇错继续」时后续失败把首因覆盖掉
        if (!firstError) firstError = message;
        reportError("executeSql", err);
        if (!continueOnError) break;
      }
    }

    const failed = logs.filter((l) => !l.ok).length;
    const totalElapsed = Math.max(1, Math.round(performance.now() - totalStart));
    updateDoc(tabId, { running: false, logs, error: firstError, result: lastResult });
    if (!lastResult) setResultView("messages");

    setHistory(addHistory(conn.id, {
      sql: targetSql.trim(), ok: failed === 0,
      elapsed_ms: totalElapsed, row_count: lastResult?.row_count ?? 0,
    }));

    if (failed > 0) {
      // 部分成功时不再笼统报「全部执行失败」，明确说明失败条数与是否继续
      setStatus(
        `${source}：${logs.length} 条语句中 ${failed} 条失败 · ${totalElapsed}ms` +
        (continueOnError && logs.length > 1 ? "（遇错已继续）" : "（已中断）"),
        "error",
      );
    } else if (statements.length > 1) {
      setStatus(`${source}：${statements.length} 条语句全部完成 · ${totalElapsed}ms`, "success");
    } else {
      setStatus(`${source}完成 · ${lastResult ? `${lastResult.row_count} 行` : logs[0]?.message ?? "成功"} · ${totalElapsed}ms`, "success");
    }
  };

  const currentSql = () => (activeDoc.kind === "sql" ? activeDoc.sql : "");
  const selectionText = () => {
    const api_ = editorApiRef.current;
    return api_?.hasSelection() ? api_?.getSelectionText() ?? "" : "";
  };

  const handleExecute = () => {
    const selected = selectionText();
    void execute(selected.trim() ? selected : currentSql(), selected.trim() ? "选中 SQL" : "全部 SQL");
  };
  const handleExecuteSelected = () => {
    setExecMenuOpen(false);
    const selected = selectionText();
    if (!selected.trim()) { setStatus("没有选中文本", "error"); return; }
    void execute(selected, "选中 SQL");
  };
  const handleExecuteCurrent = () => {
    setExecMenuOpen(false);
    const statement = editorApiRef.current?.getCursorStatement();
    if (!statement) { setStatus("光标处没有可执行的语句", "error"); return; }
    void execute(statement, "当前语句");
  };
  const handleExecuteAll = () => {
    setExecMenuOpen(false);
    void execute(currentSql(), "全部 SQL");
  };
  const handleExplain = () => {
    setExecMenuOpen(false);
    const selected = selectionText();
    const first = splitStatements(selected.trim() || currentSql())[0];
    if (!first) { setStatus("没有可解释的语句", "error"); return; }
    void execute(`EXPLAIN ${first.text}`, "执行计划");
  };

  const newQuery = () => {
    const doc = newSqlDoc();
    setDocs((prev) => [...prev, doc]);
    setActiveDocId(doc.id);
    setResultView("data");
  };

  const closeDoc = (id: string) => {
    const list = docsRef.current;
    if (list.length <= 1) return;
    const index = list.findIndex((d) => d.id === id);
    const next = list.filter((d) => d.id !== id);
    setDocs(next);
    docsRef.current = next;
    if (activeDocIdRef.current === id) {
      const fallback = next[Math.max(0, index - 1)].id;
      activeDocIdRef.current = fallback;
      setActiveDocId(fallback);
      setResultView("data");
    }
  };

  const closeOtherDocs = (id: string) => {
    const keep = docsRef.current.find((d) => d.id === id);
    if (!keep) return;
    setDocs([keep]);
    docsRef.current = [keep];
    activeDocIdRef.current = id;
    setActiveDocId(id);
  };

  const togglePin = (id: string) => {
    const target = docsRef.current.find((d) => d.id === id);
    if (!target) return;
    updateDoc(id, { pinned: !target.pinned });
    setStatus(target.pinned ? "已取消固定结果" : "已固定结果，下次执行将新建标签", "info");
  };

  const doCopy = async (text: string, label: string) => {
    const ok = await copyText(text);
    setStatus(ok ? `${label}已复制到剪贴板` : "复制失败", ok ? "success" : "error");
  };

  const useSql = (sql: string) => {
    let target = docsRef.current.find((d) => d.id === activeDocIdRef.current && d.kind === "sql")
      ?? docsRef.current.find((d) => d.kind === "sql" && !d.pinned);
    if (!target) {
      target = newSqlDoc();
      setDocs((prev) => [...prev, target!]);
    }
    activeDocIdRef.current = target.id;
    setActiveDocId(target.id);
    updateDoc(target.id, { sql });
    setResultView("data");
    setStatus("已把历史 SQL 填入查询标签", "info");
  };

  const completionWords = useMemo(() => {
    const names = (objects[conn.id] ?? []).map((o) => o.name);
    return [...names, ...detail.columns.map((c) => c.name)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objects, detail.columns, conn.id]);

  // 全局快捷键：焦点不在 Monaco 内时也能新建标签/执行/刷新
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const inEditor = !!(document.activeElement as HTMLElement | null)?.closest?.(".monaco-editor");

      if (!mod && e.key === "F5") {
        e.preventDefault();
        if (activeDoc.kind === "sql") handleExecute();
        else setStatus("F5 用于运行 SQL；刷新数据表请点击工具栏的刷新按钮", "info");
        return;
      }
      if (!mod) return;
      if (key === "q") { e.preventDefault(); newQuery(); }
      else if (key === "t") { e.preventDefault(); newQuery(); }
      else if (key === "w") { e.preventDefault(); closeDoc(activeDocIdRef.current); }
      else if (key === "r" && e.shiftKey) { e.preventDefault(); void refreshObjects(conn.id); }
      else if (key === "enter" && !inEditor) { e.preventDefault(); handleExecute(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc, conn.id, continueOnError]);

  const renderDocIcon = (doc: Doc) => {
    if (doc.kind === "table") return <Table2 size={11} />;
    if (doc.kind === "info") return <Info size={11} />;
    return doc.running ? <Loader2 size={11} className="spin" /> : <FileCode2 size={11} />;
  };

  /** 对象信息标签跟随左侧当前选中对象，标题与内容保持一致 */
  const infoObject = selected?.connId === conn.id ? selected.object : activeDoc.object;

  return (
    <main className="workspace">
      <div className="editor-panel">
        <div className="tab-bar">
          <div className="tab-list">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className={`doc-tab ${doc.kind} ${doc.id === activeDocId ? "active" : ""}`}
                onClick={() => { activeDocIdRef.current = doc.id; setActiveDocId(doc.id); setResultView("data"); }}
                onDoubleClick={() => setEditingDocId(doc.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDocMenu({ x: e.clientX, y: e.clientY, id: doc.id });
                }}
                title={`${KIND_LABEL[doc.kind]} · 双击重命名，右键更多操作`}
              >
                {renderDocIcon(doc)}
                {editingDocId === doc.id ? (
                  <input
                    autoFocus
                    defaultValue={doc.title}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => { updateDoc(doc.id, { title: e.target.value.trim() || doc.title }); setEditingDocId(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { updateDoc(doc.id, { title: e.currentTarget.value.trim() || doc.title }); setEditingDocId(null); }
                      if (e.key === "Escape") setEditingDocId(null);
                    }}
                  />
                ) : (
                  <span className="tab-title">
                    {doc.kind === "info" && selected?.connId === conn.id ? selected.object.name : doc.title}
                  </span>
                )}
                {doc.pinned && <Pin size={10} className="tab-pin" />}
                <button
                  className="tab-close"
                  title="关闭标签 ⌘W / Ctrl+W"
                  onClick={(e) => { e.stopPropagation(); closeDoc(doc.id); }}
                ><X size={11} /></button>
              </div>
            ))}
          </div>
          <button className="icon-btn tiny tab-add" onClick={newQuery} title="新建查询 ⌘Q / Ctrl+Q"><Plus size={14} /></button>
          <div className="toolbar-spacer" />
          <span className="conn-chip" title={`${conn.name} · ${conn.host}:${conn.port}`}>
            <Database size={11} /> {conn.name}
          </span>
        </div>

        {activeDoc.kind === "sql" && (
          <>
            <div className="editor-toolbar">
              <div className="exec-group">
                <button
                  className="btn primary small exec-main"
                  onClick={handleExecute}
                  disabled={activeSqlDoc?.running}
                  title="运行：有选中文本时只运行选中部分，否则运行全部脚本"
                >
                  {activeSqlDoc?.running ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
                  运行 <Kbd keys={["Mod", "Enter"]} />
                </button>
                <button className="btn primary small exec-caret" onClick={(e) => { e.stopPropagation(); setExecMenuOpen((v) => !v); }} title="运行方式">
                  <ChevronDown size={12} />
                </button>
                {execMenuOpen && (
                  <div className="exec-menu" onClick={(e) => e.stopPropagation()}>
                    <div className="exec-menu-title">运行方式</div>
                    <button onClick={handleExecute}><Play size={12} /> 运行（选中优先）<em><Kbd keys={["Mod", "Enter"]} /></em></button>
                    <button onClick={handleExecuteSelected}><Scissors size={12} /> 运行已选择的<em>仅选中</em></button>
                    <button onClick={handleExecuteCurrent}><ListTree size={12} /> 运行当前语句<em><Kbd keys={["Mod", "Shift", "Enter"]} /></em></button>
                    <button onClick={handleExecuteAll}><Layers size={12} /> 运行全部脚本<em>忽略选区</em></button>
                    <div className="exec-menu-sep" />
                    <button onClick={() => setContinueOnError((v) => !v)}>
                      {continueOnError ? <CircleCheck size={12} /> : <CircleAlert size={12} />}
                      遇到错误时继续<em>{continueOnError ? "已开启" : "已关闭"}</em>
                    </button>
                    <button onClick={handleExplain}><Info size={12} /> 解释（EXPLAIN）</button>
                    <button onClick={() => { setExecMenuOpen(false); editorApiRef.current?.format(); }}>
                      <Wand2 size={12} /> 美化 SQL<em><Kbd keys={["Mod", "Shift", "F"]} /></em>
                    </button>
                  </div>
                )}
              </div>
              <div className="toolbar-spacer" />
              {hasSelection
                ? <span className="toolbar-hint selected">已选中文本</span>
                : <span className="toolbar-hint" title="有选中文本时只运行选中部分；无选中时运行全部脚本">选中优先</span>}
              <button className="btn tiny" onClick={() => editorApiRef.current?.format()} title="格式化 SQL"><Wand2 size={12} /> 格式化</button>
              <button className="icon-btn tiny" onClick={() => editorApiRef.current?.toggleComment()} title="注释/取消注释"><MessageSquare size={13} /></button>
              <button className="icon-btn tiny" onClick={() => setEditorTall((v) => !v)} title={editorTall ? "收起编辑器" : "放大编辑器"}>
                {editorTall ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
              <button className="icon-btn tiny" onClick={() => void refreshObjects(conn.id)} title="刷新对象 Ctrl+Shift+R"><RefreshCw size={13} /></button>
            </div>

            <div className={`sql-editor-container ${editorTall ? "tall" : ""}`}>
              <Suspense fallback={<div className="editor-loading">编辑器加载中...</div>}>
                <SqlEditor
                  value={activeSqlDoc?.sql ?? ""}
                  onChange={(v) => updateDoc(activeDoc.id, { sql: v })}
                  theme={editorTheme}
                  onExecute={handleExecute}
                  onExecuteCurrent={handleExecuteCurrent}
                  onSelectionChange={setHasSelection}
                  onReady={(api_) => { editorApiRef.current = api_; }}
                  completionWords={completionWords}
                />
              </Suspense>
            </div>

            <ResultPanel
              result={activeSqlDoc?.result ?? null}
              logs={activeSqlDoc?.logs ?? []}
              error={activeSqlDoc?.error ?? null}
              running={activeSqlDoc?.running ?? false}
              history={history}
              view={resultView}
              onViewChange={setResultView}
              onExport={(rows) => { setExportRows(rows); setExportOpen(true); }}
              onStatus={setStatus}
              onUseSql={useSql}
              onClearHistory={() => { setHistory(clearHistory(conn.id)); setStatus("查询历史已清空", "info"); }}
            />
          </>
        )}

        {activeDoc.kind === "table" && activeDoc.object && (
          <DataTable connId={conn.id} object={activeDoc.object} onStatus={setStatus} />
        )}

        {activeDoc.kind === "info" && (
          <ObjectDetail
            wide
            object={infoObject}
            columns={detail.columns}
            indexes={detail.indexes}
            ddl={detail.ddl}
            loading={detail.loading}
            tab={detail.tab as DetailTab}
            onTabChange={(tab) => setDetailTab(tab)}
            onCopy={(text, label) => void doCopy(text, label)}
          />
        )}
      </div>

      <ExportDialog
        open={exportOpen}
        result={activeSqlDoc?.result ?? EMPTY_RESULT}
        filteredRows={exportRows}
        tableName={activeSqlDoc?.objectName ?? "query_result"}
        onClose={() => setExportOpen(false)}
        onStatus={setStatus}
      />

      {docMenu && (
        <div className="context-menu" style={{ left: docMenu.x, top: docMenu.y }} onClick={(e) => e.stopPropagation()}>
          <div className="context-menu-title">{docs.find((d) => d.id === docMenu.id)?.title ?? "标签"}</div>
          <button className="context-menu-item" onClick={() => { setEditingDocId(docMenu.id); setDocMenu(null); }}><span>重命名标签</span></button>
          <button className="context-menu-item" onClick={() => { togglePin(docMenu.id); setDocMenu(null); }}><span>固定 / 取消固定结果</span></button>
          <button className="context-menu-item" onClick={() => { closeOtherDocs(docMenu.id); setDocMenu(null); }}><span>关闭其他标签</span></button>
          <button className="context-menu-item" onClick={() => { closeDoc(docMenu.id); setDocMenu(null); }}><span>关闭标签</span></button>
        </div>
      )}
    </main>
  );
}

/* ---------------- Redis 工作区 ---------------- */

function RedisWorkspace({ conn }: { conn: ConnectionConfig }) {
  const { setStatus } = useAppStore();
  const { selectedRedisKey, redisKeys, ensureRedisKeys } = useExplorerStore();
  const [value, setValue] = useState<RedisValue | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { void ensureRedisKeys(conn.id); }, [conn.id]);

  const key = selectedRedisKey?.connId === conn.id ? selectedRedisKey.key : null;

  useEffect(() => {
    if (!key) { setValue(null); return; }
    setLoading(true);
    api.getRedisValue(conn.id, key)
      .then(setValue)
      .catch((e) => { setStatus(`读取 Key 失败：${errorMessage(e)}`, "error"); setValue(null); })
      .finally(() => setLoading(false));
  }, [conn.id, key, setStatus]);

  return (
    <main className="workspace">
      <div className="editor-panel">
        <div className="tab-bar">
          <div className="tab-list">
            <div className="doc-tab active redis-tab">
              <KeyRound size={11} />
              <span className="tab-title">{key ?? "Key 详情"}</span>
            </div>
          </div>
          <div className="toolbar-spacer" />
          <span className="conn-chip"><Database size={11} /> {conn.name} · {(redisKeys[conn.id] ?? []).length} keys</span>
        </div>

        {value ? (
          <>
            <div className="editor-toolbar">
              <span className="value-key">{value.key}</span>
              <span className="type-badge">{value.key_type}</span>
              {value.ttl >= 0 && <span className="ttl-badge"><Clock3 size={12} /> TTL {value.ttl}s</span>}
              {value.ttl === -1 && <span className="ttl-badge">永久</span>}
              {value.ttl === -2 && <span className="ttl-badge expired"><Clock3 size={12} /> 已过期或不存在</span>}
              <div className="toolbar-spacer" />
              <button
                className="btn tiny"
                onClick={async () => {
                  const ok = await copyText(JSON.stringify(value.value, null, 2));
                  setStatus(ok ? "值已复制为 JSON" : "复制失败", ok ? "success" : "error");
                }}
              ><Copy size={11} /> 复制值</button>
            </div>
            <div className="redis-value-view">
              {value.ttl === -2 ? (
                <div className="redis-expired">该 Key 已过期或不存在，请在左侧树中刷新 Key 列表</div>
              ) : (
                <pre>{JSON.stringify(value.value, null, 2)}</pre>
              )}
            </div>
          </>
        ) : (
          <div className="result-empty">
            {loading ? <Loader2 size={16} className="spin" /> : "在左侧连接树里展开 db0，选择一个 Key 查看值"}
          </div>
        )}
      </div>
    </main>
  );
}

