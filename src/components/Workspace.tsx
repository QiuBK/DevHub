import { useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import type { editor, IPosition } from "monaco-editor";
import {
  Database, Table2, Play, RefreshCw, Search, ChevronRight, KeyRound,
  Clock3, Hash, Type, List, Braces, Loader2, FileCode2,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAppStore } from "../store/appStore";
import type {
  ColumnInfo, ConnectionConfig, QueryResult, RedisKeyInfo, RedisValue, TableInfo,
} from "../types/connection";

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
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [sql, setSql] = useState("SELECT * FROM ");
  const [running, setRunning] = useState(false);
  const [loadingTables, setLoadingTables] = useState(false);

  const loadTables = async () => {
    setLoadingTables(true);
    try {
      setTables(await api.listTables(conn.id));
    } catch (e) { setStatus(`加载表失败：${errorMessage(e)}`, "error"); }
    finally { setLoadingTables(false); }
  };

  useEffect(() => { loadTables(); setSelectedTable(null); setResult(null); setColumns([]); }, [conn.id]);

  const handleTableClick = async (table: string) => {
    setSelectedTable(table);
    setSql(`SELECT * FROM ${table} LIMIT 100;`);
    try {
      setColumns(await api.describeTable(conn.id, table));
      const data = await api.previewTable(conn.id, table, 100);
      setResult(data);
      setStatus(`已加载 ${table} · ${data.row_count} 行`, "success");
    } catch (e) { setStatus(`预览失败：${errorMessage(e)}`, "error"); }
  };

  const handleExecute = async () => {
    if (!sql.trim()) return;
    setRunning(true);
    try {
      const data = await api.executeSql(conn.id, sql.trim());
      setResult(data);
      setStatus(`查询完成 · ${data.row_count} 行 · ${data.elapsed_ms}ms`, "success");
    } catch (e) { setStatus(`查询失败：${errorMessage(e)}`, "error"); }
    finally { setRunning(false); }
  };

  // Monaco addAction 的回调闭包在挂载时固定，用 ref 保持对最新函数的引用
  const executeRef = useRef(handleExecute);
  useEffect(() => { executeRef.current = handleExecute; }, [handleExecute]);

  return (
    <main className="workspace">
      <div className="table-panel">
        <div className="panel-header">
          <span><Table2 size={14} /> 数据库对象</span>
          <button className="icon-btn tiny" onClick={loadTables} title="刷新"><RefreshCw size={13} className={loadingTables ? "spin" : ""} /></button>
        </div>
        <div className="table-tree">
          {tables.length === 0 && !loadingTables && <div className="tree-empty">没有表</div>}
          {tables.map((t) => (
            <div
              key={t.name}
              className={`tree-item ${selectedTable === t.name ? "active" : ""}`}
              onClick={() => handleTableClick(t.name)}
            >
              <ChevronRight size={12} />
              <Table2 size={13} />
              <span>{t.name}</span>
            </div>
          ))}
        </div>
        {selectedTable && columns.length > 0 && (
          <div className="column-tree">
            <div className="column-tree-title">{selectedTable} 字段</div>
            {columns.map((c) => (
              <div key={c.name} className="column-item">
                {c.is_primary_key ? <KeyRound size={11} className="pk" /> : <Hash size={11} />}
                <span className="column-name">{c.name}</span>
                <span className="column-type">{c.data_type}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="editor-panel">
        <div className="editor-toolbar">
          <FileCode2 size={14} />
          <span>SQL 编辑器</span>
          <div className="toolbar-spacer" />
          <button className="btn primary small" onClick={handleExecute} disabled={running}>
            {running ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
            执行
          </button>
        </div>
        <div className="sql-editor-container">
          <Editor
            height="100%"
            language="sql"
            theme={editorTheme}
            value={sql}
            onChange={(value) => setSql(value ?? "")}
            beforeMount={(monaco) => {
              monaco.languages.registerCompletionItemProvider("sql", {
                provideCompletionItems: (model: editor.ITextModel, position: IPosition) => {
                  const word = model.getWordUntilPosition(position);
                  const range = {
                    startLineNumber: position.lineNumber,
                    endLineNumber: position.lineNumber,
                    startColumn: word.startColumn,
                    endColumn: word.endColumn,
                  };
                  const keywords = ["SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "INNER JOIN",
                    "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "INSERT INTO", "UPDATE", "DELETE FROM",
                    "SET", "VALUES", "AND", "OR", "NOT NULL", "AS", "DISTINCT", "COUNT", "SUM", "AVG"];
                  return {
                    suggestions: keywords.map((k) => ({
                      label: k,
                      kind: monaco.languages.CompletionItemKind.Keyword,
                      insertText: k,
                      range,
                    })),
                  };
                },
              });
            }}
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              lineNumbers: "on",
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              wordWrap: "on",
              padding: { top: 10, bottom: 10 },
              renderLineHighlight: "line",
              suggestOnTriggerCharacters: true,
              quickSuggestions: true,
            }}
            onMount={(editor, monaco) => {
              editor.addAction({
                id: "devhub.executeSql",
                label: "执行 SQL",
                keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
                run: () => { executeRef.current(); },
              });
            }}
            loading={<div className="editor-loading">编辑器加载中...</div>}
          />
        </div>
        <div className="result-panel">
          {result ? (
            <>
              <div className="result-toolbar">
                <span>查询结果</span>
                <span className="result-meta">{result.row_count} 行 · {result.elapsed_ms}ms{result.truncated ? " · 已截断" : ""}</span>
              </div>
              <ResultTable result={result} />
            </>
          ) : (
            <div className="result-empty">执行查询后显示结果</div>
          )}
        </div>
      </div>
    </main>
  );
}

function ResultTable({ result }: { result: QueryResult }) {
  if (result.columns.length === 0) {
    return <div className="result-empty">查询成功，无返回数据</div>;
  }
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr><th className="row-num">#</th>{result.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((row, ri) => (
            <tr key={ri}>
              <td className="row-num">{ri + 1}</td>
              {row.map((cell, ci) => (
                <td key={ci} title={formatCell(cell)}>{formatCell(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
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

  useEffect(() => { scan(); setSelectedKey(null); setValue(null); }, [conn.id]);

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
          <span><KeyRound size={14} /> Keys</span>
          <button className="icon-btn tiny" onClick={scan} title="刷新"><RefreshCw size={13} className={loading ? "spin" : ""} /></button>
        </div>
        <div className="redis-search">
          <Search size={13} />
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && scan()}
            placeholder="匹配模式，如 user:*"
          />
          <button className="btn tiny" onClick={scan}>查找</button>
        </div>
        <div className="table-tree redis-keys">
          {keys.length === 0 && !loading && <div className="tree-empty">没有匹配的 Key</div>}
          {keys.map((k) => (
            <div
              key={k.key}
              className={`tree-item ${selectedKey === k.key ? "active" : ""}`}
              onClick={() => handleKeyClick(k.key)}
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
