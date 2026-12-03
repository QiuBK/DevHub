import { useEffect, useMemo, useRef, useState } from "react";
import { Database, Search, Plug, CornerDownLeft } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { errorMessage } from "../lib/api";
import { ModalOverlay } from "./ModalOverlay";

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, connections, openConnection, selectConnection, activeIds, setStatus } = useAppStore();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (paletteOpen) {
      setQuery("");
      setHighlight(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [paletteOpen]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return connections.filter((c) =>
      !q || `${c.name} ${c.host} ${c.database ?? ""} ${c.connection_type}`.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [connections, query]);

  if (!paletteOpen) return null;

  const activate = async (index: number) => {
    const conn = results[index];
    if (!conn) return;
    setPaletteOpen(false);
    try {
      if (!activeIds.includes(conn.id)) await openConnection(conn.id);
      else selectConnection(conn.id);
    } catch (err) {
      setStatus(`连接失败：${errorMessage(err)}`, "error");
    }
  };

  return (
    <ModalOverlay className="palette-overlay" onClose={() => setPaletteOpen(false)}>
      <div className="command-palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
              if (e.key === "Enter") { e.preventDefault(); activate(highlight); }
              if (e.key === "Escape") setPaletteOpen(false);
            }}
            placeholder="搜索连接或输入命令..."
            aria-label="命令面板搜索"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-results">
          {results.length === 0 && <div className="palette-empty">没有匹配的连接</div>}
          {results.map((conn, i) => (
            <div
              key={conn.id}
              className={`palette-item ${i === highlight ? "active" : ""}`}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => activate(i)}
            >
              <Database size={16} />
              <div className="palette-item-text">
                <strong>{conn.name}</strong>
                <span>{conn.connection_type} · {conn.host}:{conn.port}</span>
              </div>
              {activeIds.includes(conn.id) ? <Plug size={14} className="online-icon" /> : null}
              {i === highlight && <CornerDownLeft size={14} className="enter-icon" />}
            </div>
          ))}
        </div>
        <div className="palette-footer">
          <span>↑↓ 选择</span><span>↵ 打开</span><span>ESC 关闭</span>
        </div>
      </div>
    </ModalOverlay>
  );
}
