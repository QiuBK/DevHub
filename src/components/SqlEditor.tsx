import { useEffect, useRef } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import type { editor, IPosition } from "monaco-editor";
import { formatSql, statementAtOffset } from "../lib/sql";

// 本地离线加载 Monaco：不依赖 CDN，Tauri 打包后仍可用
loader.config({ monaco });

if (!monaco.languages.getLanguages().some((l) => l.id === "sql")) {
  monaco.languages.register({ id: "sql" });
}

// 让 Ctrl+/ 的注释切换在 SQL 下生效（Monaco 默认不给自定义语言配注释符号）
monaco.languages.setLanguageConfiguration("sql", {
  comments: { lineComment: "--", blockComment: ["/*", "*/"] },
  brackets: [["(", ")"]],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "'", close: "'" },
    { open: '"', close: '"' },
    { open: "`", close: "`" },
  ],
});

monaco.editor.defineTheme("devhub-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "keyword", foreground: "60A5FA", fontStyle: "bold" },
    { token: "string", foreground: "34D399" },
    { token: "number", foreground: "FBBF24" },
    { token: "comment", foreground: "6B7280", fontStyle: "italic" },
  ],
  colors: {
    "editor.background": "#181B21",
    "editor.foreground": "#E5E7EB",
    "editorLineNumber.foreground": "#4B5563",
    "editor.selectionBackground": "#1E3A5F",
  },
});

const SQL_KEYWORDS = [
  "SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "INNER JOIN", "RIGHT JOIN",
  "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "UPDATE",
  "DELETE FROM", "SET", "VALUES", "AND", "OR", "NOT NULL", "AS", "ON",
  "DISTINCT", "COUNT", "SUM", "AVG", "MIN", "MAX", "CASE", "WHEN", "THEN",
  "ELSE", "END", "LIKE", "IN", "IS NULL", "BETWEEN", "UNION ALL", "UNION",
  "CREATE TABLE", "CREATE VIEW", "ALTER TABLE", "DROP TABLE", "INDEX",
  "PRIMARY KEY", "DEFAULT", "EXPLAIN", "DESCRIBE", "SHOW TABLES", "SHOW CREATE TABLE",
];

/** 父组件通过它读取选中内容、定位光标语句并执行格式化等操作。 */
export interface SqlEditorApi {
  getValue(): string;
  setValue(value: string): void;
  getSelectionText(): string;
  hasSelection(): boolean;
  getCursorStatement(): string | null;
  insertText(text: string): void;
  format(): void;
  toggleComment(): void;
  focus(): void;
  getCursorOffset(): number;
}

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  theme: string;
  /** Ctrl/Cmd+Enter：有选中执行选中，否则执行全部 */
  onExecute: () => void;
  /** Ctrl/Cmd+Shift+Enter：只执行光标所在语句 */
  onExecuteCurrent: () => void;
  /** 选区变化：用于工具栏「已有选中文本」提示 */
  onSelectionChange?: (hasSelection: boolean) => void;
  onReady?: (api: SqlEditorApi) => void;
  /** 当前库的表名/列名，用于补全 */
  completionWords?: string[];
}

/** SQL 编辑器。作为 lazy chunk 加载，未打开 SQL 工作区时不占用首屏资源。 */
export default function SqlEditor({
  value, onChange, theme, onExecute, onExecuteCurrent, onSelectionChange, onReady, completionWords,
}: SqlEditorProps) {
  // addAction 的回调闭包在挂载时固定，用 ref 保持对最新函数的引用
  const executeRef = useRef(onExecute);
  const executeCurrentRef = useRef(onExecuteCurrent);
  const selectionRef = useRef(onSelectionChange);
  const readyRef = useRef(onReady);
  const wordsRef = useRef(completionWords ?? []);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);

  useEffect(() => { executeRef.current = onExecute; }, [onExecute]);
  useEffect(() => { executeCurrentRef.current = onExecuteCurrent; }, [onExecuteCurrent]);
  useEffect(() => { selectionRef.current = onSelectionChange; }, [onSelectionChange]);
  useEffect(() => { readyRef.current = onReady; }, [onReady]);
  useEffect(() => { wordsRef.current = completionWords ?? []; }, [completionWords]);

  return (
    <Editor
      height="100%"
      language="sql"
      theme={theme}
      value={value}
      onChange={(v) => onChange(v ?? "")}
      beforeMount={(m) => {
        m.languages.registerCompletionItemProvider("sql", {
          triggerCharacters: [" ", "."],
          provideCompletionItems: (model: editor.ITextModel, position: IPosition) => {
            const word = model.getWordUntilPosition(position);
            const range = {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn: word.startColumn,
              endColumn: word.endColumn,
            };
            const keywords = SQL_KEYWORDS.map((k) => ({
              label: k,
              kind: m.languages.CompletionItemKind.Keyword,
              insertText: k,
              detail: "SQL 关键字",
              range,
            }));
            const identifiers = [...new Set(wordsRef.current)].map((w) => ({
              label: w,
              kind: m.languages.CompletionItemKind.Field,
              insertText: w,
              detail: "数据库对象 / 字段",
              range,
            }));
            return { suggestions: [...identifiers, ...keywords] };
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
        smoothScrolling: true,
        cursorBlinking: "smooth",
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
      }}
      onMount={(ed, m) => {
        editorRef.current = ed;

        ed.onDidChangeCursorSelection((e) => {
          const sel = e.selection;
          selectionRef.current?.(!!sel && !sel.isEmpty());
        });

        ed.addAction({
          id: "devhub.executeSql",
          label: "执行 SQL（选中优先）",
          keybindings: [m.KeyMod.CtrlCmd | m.KeyCode.Enter],
          run: () => { executeRef.current(); },
        });
        ed.addAction({
          id: "devhub.executeCurrentStatement",
          label: "执行光标所在语句",
          keybindings: [m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.Enter],
          run: () => { executeCurrentRef.current(); },
        });
        ed.addAction({
          id: "devhub.formatSql",
          label: "格式化 SQL",
          keybindings: [m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.KeyF],
          run: () => {
            const current = ed.getValue();
            const formatted = formatSql(current);
            if (formatted !== current) ed.setValue(formatted);
          },
        });

        const api: SqlEditorApi = {
          getValue: () => ed.getValue(),
          setValue: (v) => { if (v !== ed.getValue()) ed.setValue(v); },
          getSelectionText: () => {
            const sel = ed.getSelection();
            return sel ? ed.getModel()?.getValueInRange(sel) ?? "" : "";
          },
          hasSelection: () => {
            const sel = ed.getSelection();
            return !!sel && !sel.isEmpty();
          },
          getCursorOffset: () => {
            const pos = ed.getPosition();
            return pos ? ed.getModel()?.getOffsetAt(pos) ?? 0 : 0;
          },
          getCursorStatement: () => {
            const model = ed.getModel();
            const pos = ed.getPosition();
            if (!model || !pos) return null;
            return statementAtOffset(model.getValue(), model.getOffsetAt(pos))?.text ?? null;
          },
          insertText: (text) => {
            const sel = ed.getSelection();
            if (!sel) return;
            ed.executeEdits("devhub", [{ range: sel, text, forceMoveMarkers: true }]);
            ed.focus();
          },
          format: () => {
            const current = ed.getValue();
            const formatted = formatSql(current);
            if (formatted !== current) ed.setValue(formatted);
          },
          toggleComment: () => ed.trigger("devhub", "editor.action.commentLine", null),
          focus: () => ed.focus(),
        };
        readyRef.current?.(api);
      }}
      loading={<div className="editor-loading">编辑器加载中...</div>}
    />
  );
}
