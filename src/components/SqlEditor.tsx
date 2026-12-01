import { useEffect, useRef } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import type { editor, IPosition } from "monaco-editor";

// 本地离线加载 Monaco：不依赖 CDN，Tauri 打包后仍可用
loader.config({ monaco });

if (!monaco.languages.getLanguages().some((l) => l.id === "sql")) {
  monaco.languages.register({ id: "sql" });
}

// 自定义暗色主题，匹配 DevHub 配色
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
  "SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "INNER JOIN",
  "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "INSERT INTO", "UPDATE",
  "DELETE FROM", "SET", "VALUES", "AND", "OR", "NOT NULL", "AS",
  "DISTINCT", "COUNT", "SUM", "AVG",
];

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  theme: string;
  onExecute: () => void;
}

/** SQL 编辑器。作为 lazy chunk 加载，未打开 SQL 工作区时不占用首屏资源。 */
export default function SqlEditor({ value, onChange, theme, onExecute }: SqlEditorProps) {
  // addAction 的回调闭包在挂载时固定，用 ref 保持对最新函数的引用
  const executeRef = useRef(onExecute);
  useEffect(() => { executeRef.current = onExecute; }, [onExecute]);

  return (
    <Editor
      height="100%"
      language="sql"
      theme={theme}
      value={value}
      onChange={(v) => onChange(v ?? "")}
      beforeMount={(m) => {
        m.languages.registerCompletionItemProvider("sql", {
          provideCompletionItems: (model: editor.ITextModel, position: IPosition) => {
            const word = model.getWordUntilPosition(position);
            const range = {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn: word.startColumn,
              endColumn: word.endColumn,
            };
            return {
              suggestions: SQL_KEYWORDS.map((k) => ({
                label: k,
                kind: m.languages.CompletionItemKind.Keyword,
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
      onMount={(ed, m) => {
        ed.addAction({
          id: "devhub.executeSql",
          label: "执行 SQL",
          keybindings: [m.KeyMod.CtrlCmd | m.KeyCode.Enter],
          run: () => { executeRef.current(); },
        });
      }}
      loading={<div className="editor-loading">编辑器加载中...</div>}
    />
  );
}
