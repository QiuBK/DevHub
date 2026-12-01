import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

// 配置 Monaco 使用本地核心包（离线可用，不依赖 CDN）
loader.config({ monaco });

// 注册 SQL 语言基础高亮（若 monaco 未内置）
if (!monaco.languages.getLanguages().some((l: { id: string }) => l.id === "sql")) {
  monaco.languages.register({ id: "sql" });
}

// 自定义 DevHub 暗色主题，匹配应用配色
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

export { monaco };
