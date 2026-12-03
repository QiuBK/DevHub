import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { reportError } from "./lib/api";
import "./index.css";

// 全局兜底：避免未捕获异常直接白屏，并把线索写入本地日志。
window.addEventListener("error", (event) => {
  reportError("window.error", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  reportError("unhandledrejection", event.reason);
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
