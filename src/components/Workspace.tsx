import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Database, Table2, Play, RefreshCw, Search, KeyRound, Clock3, Hash, Type,
  List, Braces, Loader2, FileCode2, Plus, X, Pencil, Wand2, MessageSquare,
  Scissors, ChevronDown, Copy, PanelTop, Maximize2, Minimize2,
} from "lucide-react";
import { api, errorMessage, reportError } from "../lib/api";
import { useAppStore } from "../store/appStore";
import { ObjectTree, type TreeAction } from "./ObjectTree";
import { ObjectDetail, type DetailTab } from "./ObjectDetail";
import { ResultPanel, type ResultView } from "./ResultPanel";
import { ExportDialog } from "./ExportDialog";
import type { SqlEditorApi } from "./SqlEditor";
import { addHistory, clearHistory, loadHistory } from "../lib/history";
import { defaultQueryFor, formatSql, splitStatements } from "../lib/sql";
import { copyText } from "../lib/export";
import type {
  ColumnInfo, ConnectionConfig, DbObject, HistoryEntry, IndexInfo,
  QueryResult, RedisKeyInfo, RedisValue, StatementLog,
} from "../types/connection";

// Monaco 体积较大，拆为独立 chunk，仅在进入 SQL 工作区时加载
const SqlEditor = lazy(() => import("./SqlEditor"));

const EMPTY_RESULT: QueryResult = {
  columns: [], rows: [], row_count: 0, elapsed_ms: 0,
  truncated: false, affected_rows: null, message: null,
};

interface SqlTab {
  id: string;
  title: string;
  sql: string;
  result: QueryResult | null;
  logs: StatementLog[];
  error: string | null;
  running: boolean;
  objectName: string | null;
}

let tabSeq = 0;
function newTabData(): SqlTab {
  tabSeq += 1;
  return {
    id: `tab-${Date.now()}-${tabSeq}`,
    title: `查询 ${tabSeq}`,
    sql: "",
    result: null,
    logs: [],
    error: null,
    running: false,
    objectName: null,
  };
}

export function Workspace() {
  const { selectedId, connections, activeIds, openConnection, setStatus } = useAppStore();
  const conn = connections.find((c) => c.id === selectedId);

  if (!conn) {
    return (
      <main className="workspace empty-workspace">
        <div className="empty-hero">
          <div className="empty-icon"><Database size={40} /></div>
          <h2>选择一个连接开始</h2>
          <p>从左侧连接列表中选择，或新建一个 MySQL / PostgreSQL / Redis 连接</p>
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

/* ---------------- SQL 工作区 ---------------- */

function SqlWorkspace({ conn }: { conn: ConnectionConfig }) {
  const { setStatus, theme } = useAppStore();
  const editorTheme = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    ? "devhub-dark" : "light";
  const dbType: "mysql" | "postgres" = conn.connection_type === "postgres" ? "postgres" : "mysql";

  const [tabs, setTabs] = useState<SqlTab[]>(() => [newTabData()]);
  const [activeTabId, setActiveTabId] = useState(() => tabs[0].id);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [objects, setObjects] = useState<DbObject[]>([]);
  const [loadingObjects, setLoadingObjects] = useState(false);
  const [objectFilter, setObjectFilter] = useState("");
  const [selectedObject, setSelectedObject] = useState<DbObject | null>(null);
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [indexes, setIndexes] = useState<IndexInfo[]>([]);
  const [ddl, setDdl] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("columns");
  const [resultView, setResultView] = useState<ResultView>("data");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRows, setExportRows] = useState<unknown[][]>([]);
  const [editorTall, setEditorTall] = useState(false);
  const [execMenuOpen, setExecMenuOpen] = useState(false);

  const editorApiRef = useRef<SqlEditorApi | null>(null);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  const updateTab = (id: string, patch: Partial<SqlTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const loadObjects = async () => {
    setLoadingObjects(true);
    try {
      setObjects(await api.listObjects(conn.id));
    } catch (e) {
      reportError("listObjects", e);
      setStatus(`加载数据库对象失败：${errorMessage(e)}`, "error");
    } finally {
      setLoadingObjects(false);
    }
  };

  useEffect(() => {
    const initial = newTabData();
    setTabs([initial]);
    setActiveTabId(initial.id);
    setObjects([]);
    setSelectedObject(null);
    setColumns([]);
    setIndexes([]);
    setDdl("");
    setObjectFilter("");
    setResultView("data");
    setHistory(loadHistory(conn.id));
    void loadObjects();
    // 只在连接切换时重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.id]);

  const loadObjectDetail = async (object: DbObject) => {
    setSelectedObject(object);
    setDetailLoading(true);
    const isRoutine = object.object_type === "procedure" || object.object_type === "function";
    const [cols, idxs, definition] = await Promise.allSettled([
      isRoutine ? Promise.resolve([] as ColumnInfo[]) : api.describeTable(conn.id, object.name),
      isRoutine ? Promise.resolve([] as IndexInfo[]) : api.getTableIndexes(conn.id, object.name),
      api.getObjectDdl(conn.id, object.name, object.object_type),
    ]);
    setColumns(cols.status === "fulfilled" ? cols.value : []);
    setIndexes(idxs.status === "fulfilled" ? idxs.value : []);
    setDdl(definition.status === "fulfilled" ? definition.value : "");
    if (definition.status === "rejected") {
      setStatus(`读取定义失败：${errorMessage(definition.reason)}`, "error");
    }
    setDetailLoading(false);
    if (isRoutine) setDetailTab("ddl");
    else if (detailTab === "ddl") setDetailTab("columns");
  };

  /** 执行一段 SQL（可能含多条语句），逐条调用后端并汇总消息。 */
  const execute = async (targetSql: string, source: string) => {
    const statements = splitStatements(targetSql);
    if (statements.length === 0) {
      setStatus("没有可执行的 SQL 语句", "error");
      updateTab(activeTabId, { error: "没有可执行的 SQL 语句（内容可能只有注释）", logs: [] });
      setResultView("messages");
      return;
    }

    const tabId = activeTabId;
    updateTab(tabId, { running: true, logs: [], error: null, result: null });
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
        firstError = message;
        reportError("executeSql", err);
        break; // 脚本中途失败即停止，避免后续语句在错误状态下继续执行
      }
    }

    const totalElapsed = Math.max(1, Math.round(performance.now() - totalStart));
    updateTab(tabId, { running: false, logs, error: firstError, result: lastResult });
    if (!lastResult) setResultView("messages");

    setHistory(addHistory(conn.id, {
      sql: targetSql.trim(), ok: !firstError,
      elapsed_ms: totalElapsed, row_count: lastResult?.row_count ?? 0,
    }));

    if (firstError) {
      setStatus(`${source}执行失败：${firstError}`, "error");
    } else if (statements.length > 1) {
      setStatus(`${source}：${statements.length} 条语句全部完成 · ${totalElapsed}ms`, "success");
    } else {
      setStatus(`${source}完成 · ${lastResult ? `${lastResult.row_count} 行` : logs[0]?.message ?? "成功"} · ${totalElapsed}ms`, "success");
    }
  };

  const handleExecute = () => {
    const api_ = editorApiRef.current;
    const selected = api_?.hasSelection() ? api_?.getSelectionText() ?? "" : "";
    const target = selected.trim() ? selected : activeTab.sql;
    void execute(target, selected.trim() ? "选中 SQL" : "全部 SQL");
  };

  const handleExecuteCurrent = () => {
    const statement = editorApiRef.current?.getCursorStatement();
    if (!statement) { setStatus("光标处没有可执行的语句", "error"); return; }
    void execute(statement, "当前语句");
  };

  const handleExecuteAll = () => { setExecMenuOpen(false); void execute(activeTab.sql, "全部 SQL"); };

  const handleObjectSelect = (object: DbObject) => {
    void loadObjectDetail(object);
    if (object.object_type === "procedure" || object.object_type === "function") return;

    const query = defaultQueryFor(object.name, dbType);
    updateTab(activeTabId, {
      sql: query,
      title: object.name,
      objectName: object.name,
    });
    // 选中表即执行默认查询，满足「选择表允许执行默认查询」
    void execute(query, `${object.name} 默认查询`);
  };

  const doCopy = async (text: string, label: string) => {
    const ok = await copyText(text);
    setStatus(ok ? `${label}已复制到剪贴板` : "复制失败", ok ? "success" : "error");
  };

  const handleTreeAction = async (action: TreeAction, object: DbObject) => {
    switch (action) {
      case "data":
        handleObjectSelect(object);
        break;
      case "generate": {
        const query = defaultQueryFor(object.name, dbType);
        editorApiRef.current?.insertText(query);
        editorApiRef.current?.focus();
        setStatus(`已把 ${object.name} 的查询语句插入编辑器`, "success");
        break;
      }
      case "structure":
        await loadObjectDetail(object);
        setDetailTab("columns");
        break;
      case "indexes":
        await loadObjectDetail(object);
        setDetailTab("indexes");
        break;
      case "ddl":
        await loadObjectDetail(object);
        setDetailTab("ddl");
        break;
      case "copyName":
        await doCopy(object.name, "对象名");
        break;
      case "copyDdl":
        try {
          const text = await api.getObjectDdl(conn.id, object.name, object.object_type);
          await doCopy(text, "DDL");
        } catch (e) { setStatus(`读取 DDL 失败：${errorMessage(e)}`, "error"); }
        break;
    }
  };

  const newTab = () => {
    const tab = newTabData();
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    setResultView("data");
  };

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return;
    const index = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeTabId === id) {
      setActiveTabId(next[Math.max(0, index - 1)].id);
      setResultView("data");
    }
  };

  const useSql = (sql: string) => {
    updateTab(activeTabId, { sql });
    editorApiRef.current?.setValue(sql);
    editorApiRef.current?.focus();
    setResultView("data");
    setStatus("已把历史 SQL 填入当前标签，按 Ctrl/⌘+Enter 执行", "info");
  };

  const completionWords = useMemo(() => {
    const names = objects.map((o) => o.name);
    const cols = columns.map((c) => c.name);
    return [...names, ...cols];
  }, [objects, columns]);

  // 全局快捷键：焦点不在 Monaco 内时也能新建标签/执行/刷新
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      const inEditor = !!(document.activeElement as HTMLElement | null)?.closest?.(".monaco-editor");
      if (key === "t") { e.preventDefault(); newTab(); }
      else if (key === "w") { e.preventDefault(); closeTab(activeTabId); }
      else if (key === "enter" && !inEditor) { e.preventDefault(); handleExecute(); }
      else if (key === "f5") { e.preventDefault(); void loadObjects(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId, tabs, activeTab.sql]);

  return (
    <main className="workspace">
      <div className={`table-panel ${selectedObject ? "" : "no-selection"}`}>
        <ObjectTree
          objects={objects}
          loading={loadingObjects}
          selected={selectedObject}
          filter={objectFilter}
          onFilterChange={setObjectFilter}
          onSelect={handleObjectSelect}
          onAction={handleTreeAction}
          onRefresh={() => void loadObjects()}
        />
        <ObjectDetail
          object={selectedObject}
          columns={columns}
          indexes={indexes}
          ddl={ddl}
          loading={detailLoading}
          tab={detailTab}
          onTabChange={setDetailTab}
          onCopy={(text, label) => void doCopy(text, label)}
        />
      </div>

      <div className="editor-panel">
        <div className="tab-bar">
          <div className="tab-list">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={`sql-tab ${tab.id === activeTabId ? "active" : ""}`}
                onClick={() => { setActiveTabId(tab.id); setResultView("data"); }}
                onDoubleClick={() => setEditingTabId(tab.id)}
                title="双击重命名"
              >
                {tab.running ? <Loader2 size={11} className="spin" /> : <FileCode2 size={11} />}
                {editingTabId === tab.id ? (
                  <input
                    autoFocus
                    defaultValue={tab.title}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => { updateTab(tab.id, { title: e.target.value.trim() || tab.title }); setEditingTabId(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { updateTab(tab.id, { title: e.currentTarget.value.trim() || tab.title }); setEditingTabId(null); }
                      if (e.key === "Escape") setEditingTabId(null);
                    }}
                  />
                ) : <span className="tab-title">{tab.title}</span>}
                <button
                  className="tab-close"
                  title="关闭标签 ⌘W"
                  onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
                ><X size={11} /></button>
              </div>
            ))}
          </div>
          <button className="icon-btn tiny" onClick={newTab} title="新建 SQL 标签 ⌘T"><Plus size={14} /></button>
          <div className="toolbar-spacer" />
          <span className="conn-chip" title={`${conn.name} · ${conn.host}:${conn.port}`}>
            <Database size={11} /> {conn.name}
          </span>
        </div>

        <div className="editor-toolbar">
          <div className="exec-group">
            <button
              className="btn primary small exec-main"
              onClick={handleExecute}
              disabled={activeTab.running}
              title="有选中文本时只运行选中部分，无选中时执行全部脚本（⌘↵）"
            >
              {activeTab.running ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
              执行 <kbd>⌘↵</kbd>
            </button>
            <button className="btn primary small exec-caret" onClick={() => setExecMenuOpen((v) => !v)} title="更多执行方式">
              <ChevronDown size={12} />
            </button>
            {execMenuOpen && (
              <div className="exec-menu">
                <button onClick={() => { setExecMenuOpen(false); handleExecute(); }}>
                  <Play size={12} /> 执行选中 / 全部 <em>⌘↵</em>
                </button>
                <button onClick={() => { setExecMenuOpen(false); handleExecuteCurrent(); }}>
                  <Scissors size={12} /> 仅执行光标所在语句 <em>⌘⇧↵</em>
                </button>
                <button onClick={handleExecuteAll}>
                  <List size={12} /> 强制执行全部脚本
                </button>
              </div>
            )}
          </div>
          <div className="toolbar-spacer" />
          <span className="toolbar-hint" title="有选中文本时只运行选中部分；无选中时执行全部脚本">⌘↵ 选中优先</span>
          <button className="btn tiny" onClick={() => editorApiRef.current?.format()} title="格式化 SQL ⌘⇧F"><Wand2 size={12} /> 格式化</button>
          <button className="icon-btn tiny" onClick={() => editorApiRef.current?.toggleComment()} title="注释/取消注释 ⌘/"><MessageSquare size={13} /></button>
          <button className="icon-btn tiny" onClick={() => setEditorTall((v) => !v)} title={editorTall ? "收起编辑器" : "放大编辑器"}>
            {editorTall ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button className="icon-btn tiny" onClick={() => void loadObjects()} title="刷新对象 F5"><RefreshCw size={13} className={loadingObjects ? "spin" : ""} /></button>
        </div>

        <div className={`sql-editor-container ${editorTall ? "tall" : ""}`}>
          <Suspense fallback={<div className="editor-loading">编辑器加载中...</div>}>
            <SqlEditor
              value={activeTab.sql}
              onChange={(v) => updateTab(activeTabId, { sql: v })}
              theme={editorTheme}
              onExecute={handleExecute}
              onExecuteCurrent={handleExecuteCurrent}
              onReady={(api_) => { editorApiRef.current = api_; }}
              completionWords={completionWords}
            />
          </Suspense>
        </div>

        <ResultPanel
          result={activeTab.result}
          logs={activeTab.logs}
          error={activeTab.error}
          running={activeTab.running}
          history={history}
          view={resultView}
          onViewChange={setResultView}
          onExport={(rows) => { setExportRows(rows); setExportOpen(true); }}
          onStatus={setStatus}
          onUseSql={useSql}
          onClearHistory={() => { setHistory(clearHistory(conn.id)); setStatus("查询历史已清空", "info"); }}
        />
      </div>

      <ExportDialog
        open={exportOpen}
        result={activeTab.result ?? EMPTY_RESULT}
        filteredRows={exportRows}
        tableName={activeTab.objectName ?? "query_result"}
        onClose={() => setExportOpen(false)}
        onStatus={setStatus}
      />
    </main>
  );
}

/* ---------------- Redis 工作区 ---------------- */

function RedisWorkspace({ conn }: { conn: ConnectionConfig }) {
  const { setStatus } = useAppStore();
  const [keys, setKeys] = useState<RedisKeyInfo[]>([]);
  const [pattern, setPattern] = useState("*");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [value, setValue] = useState<RedisValue | null>(null);
  const [loading, setLoading] = useState(false);

  const scan = async () => {
    setLoading(true);
    try {
      setKeys(await api.scanRedisKeys(conn.id, pattern, 500));
    } catch (e) { setStatus(`扫描 Key 失败：${errorMessage(e)}`, "error"); }
    finally { setLoading(false); }
  };

  useEffect(() => { void scan(); setSelectedKey(null); setValue(null); }, [conn.id]);

  const handleKeyClick = async (key: string) => {
    setSelectedKey(key);
    try {
      setValue(await api.getRedisValue(conn.id, key));
    } catch (e) { setStatus(`读取 Key 失败：${errorMessage(e)}`, "error"); }
  };

  return (
    <main className="workspace">
      <div className="table-panel">
        <div className="panel-header">
          <span><KeyRound size={14} /> Keys <em className="object-count">{keys.length}</em></span>
          <button className="icon-btn tiny" onClick={() => void scan()} title="刷新"><RefreshCw size={13} className={loading ? "spin" : ""} /></button>
        </div>
        <div className="redis-search">
          <Search size={13} />
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void scan()}
            placeholder="匹配模式，如 user:*"
          />
          <button className="btn tiny" onClick={() => void scan()}>查找</button>
        </div>
        <div className="table-tree redis-keys">
          {keys.length === 0 && !loading && <div className="tree-empty">没有匹配的 Key</div>}
          {keys.map((k) => (
            <div
              key={k.key}
              className={`tree-item ${selectedKey === k.key ? "active" : ""}`}
              onClick={() => void handleKeyClick(k.key)}
            >
              <TypeIcon type={k.key_type} />
              <span className="redis-key-name">{k.key}</span>
              <span className="redis-key-type">{k.key_type}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="editor-panel">
        {value ? (
          <>
            <div className="editor-toolbar">
              <KeyRound size={14} />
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
                <div className="redis-expired">该 Key 已过期或不存在，请刷新 Key 列表</div>
              ) : (
                <pre>{JSON.stringify(value.value, null, 2)}</pre>
              )}
            </div>
          </>
        ) : (
          <div className="result-empty">选择一个 Key 查看值</div>
        )}
      </div>
    </main>
  );
}

function TypeIcon({ type }: { type: string }) {
  const Icon = type === "string" ? Type : type === "hash" ? Braces : List;
  return <Icon size={12} className={`type-icon ${type}`} />;
}
