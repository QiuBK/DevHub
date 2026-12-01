import { useMemo, useState } from "react";
import { Database, Plus, Search, Server, Zap, Plug, PlugZap, Trash2, Settings2 } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { errorMessage } from "../lib/api";
import type { ConnectionConfig, ConnectionType } from "../types/connection";

const TYPE_META: Record<ConnectionType, { label: string; icon: typeof Database; color: string }> = {
  mysql: { label: "MySQL", icon: Database, color: "#00758f" },
  postgres: { label: "PostgreSQL", icon: Server, color: "#336791" },
  redis: { label: "Redis", icon: Zap, color: "#dc382d" },
};

interface Props {
  onNew: () => void;
  onEdit: (conn: ConnectionConfig) => void;
}

export function Sidebar({ onNew, onEdit }: Props) {
  const {
    connections, activeIds, selectedId, selectConnection,
    openConnection, closeConnection, removeConnection, setStatus,
  } = useAppStore();
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const groups = useMemo(() => {
    const filtered = connections.filter((c) =>
      `${c.name} ${c.host} ${c.database ?? ""}`.toLowerCase().includes(search.toLowerCase())
    );
    const result: Record<ConnectionType, ConnectionConfig[]> = { mysql: [], postgres: [], redis: [] };
    filtered.forEach((c) => result[c.connection_type].push(c));
    return result;
  }, [connections, search]);

  const handleClick = async (conn: ConnectionConfig) => {
    if (selectedId === conn.id && activeIds.includes(conn.id)) {
      selectConnection(conn.id);
      return;
    }
    setBusyId(conn.id);
    try {
      if (!activeIds.includes(conn.id)) {
        await openConnection(conn.id);
      } else {
        selectConnection(conn.id);
      }
    } catch (err) {
      setStatus(`连接失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-mark">D</span>
          <span className="brand-name">DevHub</span>
        </div>
        <button className="icon-btn" onClick={onNew} title="新建连接"><Plus size={18} /></button>
      </div>

      <div className="search-box">
        <Search size={14} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索连接..."
          aria-label="搜索连接"
        />
      </div>

      <div className="connection-list">
        {(Object.keys(groups) as ConnectionType[]).map((type) => {
          const items = groups[type];
          if (items.length === 0) return null;
          const meta = TYPE_META[type];
          const Icon = meta.icon;
          return (
            <div className="conn-group" key={type}>
              <div className="group-title">
                <Icon size={13} style={{ color: meta.color }} />
                <span>{meta.label}</span>
                <span className="group-count">{items.length}</span>
              </div>
              {items.map((conn) => {
                const online = activeIds.includes(conn.id);
                const selected = selectedId === conn.id;
                return (
                  <div
                    key={conn.id}
                    className={`conn-item ${selected ? "selected" : ""}`}
                    onClick={() => handleClick(conn)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && handleClick(conn)}
                  >
                    <span className={`status-dot ${online ? "online" : ""}`} />
                    <div className="conn-info">
                      <div className="conn-name">{conn.name}</div>
                      <div className="conn-meta">{conn.host}:{conn.port}{conn.database ? `/${conn.database}` : ""}</div>
                    </div>
                    <div className="conn-actions">
                      {busyId === conn.id ? (
                        <span className="spinner" />
                      ) : online ? (
                        <button
                          className="icon-btn tiny"
                          title="断开连接"
                          onClick={(e) => { e.stopPropagation(); closeConnection(conn.id); }}
                        ><PlugZap size={13} /></button>
                      ) : (
                        <Plug size={13} className="conn-idle-icon" />
                      )}
                      <button
                        className="icon-btn tiny"
                        title="编辑连接"
                        onClick={(e) => { e.stopPropagation(); onEdit(conn); }}
                      ><Settings2 size={13} /></button>
                      <button
                        className="icon-btn tiny danger"
                        title="删除连接"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (confirm(`确定删除连接「${conn.name}」？`)) await removeConnection(conn.id);
                        }}
                      ><Trash2 size={13} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {connections.length === 0 && (
          <div className="empty-sidebar">
            <p>还没有连接</p>
            <button className="btn primary small" onClick={onNew}><Plus size={14} /> 新建连接</button>
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <span>{connections.length} 个连接 · {activeIds.length} 个在线</span>
      </div>
    </aside>
  );
}
