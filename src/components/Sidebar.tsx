import { useEffect, useMemo, useState } from "react";
import {
  Database, Server, Zap, Plus, Search, ChevronRight, Folder, Table2, Eye, Boxes,
  Braces,   KeyRound, RefreshCw, Loader2, Settings2, Trash2, Plug, PlugZap, ListTree,
} from "lucide-react";
import { useAppStore } from "../store/appStore";
import { useExplorerStore } from "../store/explorerStore";
import { api, errorMessage } from "../lib/api";
import { defaultQueryFor } from "../lib/sql";
import { copyText } from "../lib/export";
import type { ConnectionConfig, ConnectionType, DbObject, ObjectType } from "../types/connection";

const TYPE_META: Record<ConnectionType, { label: string; icon: typeof Database; color: string }> = {
  mysql: { label: "MySQL", icon: Database, color: "#00758f" },
  postgres: { label: "PostgreSQL", icon: Server, color: "#336791" },
  redis: { label: "Redis", icon: Zap, color: "#dc382d" },
};

const GROUPS: { type: ObjectType; label: string; icon: typeof Table2 }[] = [
  { type: "table", label: "表", icon: Table2 },
  { type: "view", label: "视图", icon: Eye },
  { type: "procedure", label: "存储过程", icon: Boxes },
  { type: "function", label: "函数", icon: Braces },
];

type MenuItem = { action: string; label: string; hint: string };
const MENU_ITEMS: MenuItem[] = [
  { action: "data", label: "打开数据表", hint: "双击同效" },
  { action: "info", label: "对象信息", hint: "DDL / 字段 / 索引" },
  { action: "generate", label: "生成 SELECT 到查询标签", hint: "只填入，不执行" },
  { action: "copyName", label: "复制对象名", hint: "" },
  { action: "copyDdl", label: "复制 DDL / 定义", hint: "" },
  { action: "refresh", label: "刷新对象列表", hint: "" },
];

interface Props {
  onNew: () => void;
  onEdit: (conn: ConnectionConfig) => void;
}

export function Sidebar({ onNew, onEdit }: Props) {
  const {
    connections, activeIds, selectedId, selectConnection,
    openConnection, closeConnection, removeConnection, setStatus,
  } = useAppStore();
  const {
    objects, loading, redisKeys, filter, expanded, setFilter, toggle, setExpanded,
    ensureObjects, refreshObjects, ensureRedisKeys, refreshRedisKeys, select, selectRedisKey,
    selected, selectedRedisKey, requestOpen, requestInsert,
  } = useExplorerStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; connId: string; object: DbObject } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    document.addEventListener("click", close);
    document.addEventListener("contextmenu", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("contextmenu", close);
    };
  }, [menu]);

  const q = filter.trim().toLowerCase();

  /** 连接名匹配，或其下对象/Key 匹配时都保留该连接 */
  const visibleConnections = useMemo(() => {
    if (!q) return connections;
    return connections.filter((c) => {
      if (`${c.name} ${c.host} ${c.database ?? ""}`.toLowerCase().includes(q)) return true;
      if ((objects[c.id] ?? []).some((o) => o.name.toLowerCase().includes(q))) return true;
      if ((redisKeys[c.id] ?? []).some((k) => k.key.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [connections, q, objects, redisKeys]);

  const handleConnClick = async (conn: ConnectionConfig) => {
    const wasActive = activeIds.includes(conn.id);
    setBusyId(conn.id);
    try {
      if (!wasActive) await openConnection(conn.id);
      else selectConnection(conn.id);
      setExpanded(`conn:${conn.id}`, true);
      if (conn.connection_type === "redis") void ensureRedisKeys(conn.id);
      else void ensureObjects(conn.id);
    } catch (err) {
      setStatus(`连接失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleObjectClick = (connId: string, object: DbObject) => {
    void select(connId, object);
  };

  const handleObjectDoubleClick = (connId: string, object: DbObject) => {
    void select(connId, object);
    const isRoutine = object.object_type === "procedure" || object.object_type === "function";
    requestOpen(connId, isRoutine ? "info" : "table", object);
  };

  const handleMenu = async (item: MenuItem, connId: string, object: DbObject, conn: ConnectionConfig) => {
    switch (item.action) {
      case "data": requestOpen(connId, "table", object); break;
      case "info": requestOpen(connId, "info", object); break;
      case "generate": {
        const dbType = conn.connection_type === "postgres" ? "postgres" : "mysql";
        requestInsert(defaultQueryFor(object.name, dbType));
        setStatus(`已把 ${object.name} 的 SELECT 送入查询标签`, "success");
        break;
      }
      case "copyName":
        setStatus((await copyText(object.name)) ? "对象名已复制" : "复制失败", "info");
        break;
      case "copyDdl":
        try {
          const ddl = await api.getObjectDdl(connId, object.name, object.object_type);
          const ok = await copyText(ddl);
          setStatus(ok ? "DDL 已复制" : "复制失败", ok ? "success" : "error");
        } catch (err) {
          setStatus(`读取 DDL 失败：${errorMessage(err)}`, "error");
        }
        break;
      case "refresh": void refreshObjects(connId); break;
    }
  };

  /** 渲染某个连接下的库/模式 → 分组 → 对象 */
  const renderSqlTree = (conn: ConnectionConfig) => {
    const list = objects[conn.id] ?? [];
    const isLoading = !!loading[conn.id];
    const fallbackSchema = conn.database ?? "public";
    const schemas = [...new Set(list.map((o) => o.schema_name ?? fallbackSchema))].sort();
    if (schemas.length === 0) schemas.push(fallbackSchema);

    return schemas.map((schema) => {
      const schemaKey = `schema:${conn.id}:${schema}`;
      const schemaOpen = expanded[schemaKey] !== false;
      const schemaItems = list.filter((o) => (o.schema_name ?? fallbackSchema) === schema);
      return (
        <div className="tree-node" key={schemaKey}>
          <div className="tree-row schema-row" onClick={() => toggle(schemaKey)}>
            <ChevronRight size={11} className={schemaOpen ? "rotated" : ""} />
            <Folder size={12} className="node-icon schema" />
            <span className="tree-label">{schema}</span>
            <span className="tree-count">{schemaItems.length}</span>
          </div>
          {schemaOpen && (
            <div className="tree-children">
              {isLoading && list.length === 0 && (
                <div className="tree-empty small"><Loader2 size={12} className="spin" /> 加载对象...</div>
              )}
              {GROUPS.map((group) => {
                const items = schemaItems
                  .filter((o) => o.object_type === group.type)
                  .filter((o) => !q || o.name.toLowerCase().includes(q))
                  .sort((a, b) => a.name.localeCompare(b.name));
                if (items.length === 0 && q) return null;
                const groupKey = `group:${conn.id}:${schema}:${group.type}`;
                const groupOpen = expanded[groupKey] !== false;
                const Icon = group.icon;
                return (
                  <div className="tree-node" key={groupKey}>
                    <div className="tree-row group-row" onClick={() => toggle(groupKey)}>
                      <ChevronRight size={11} className={groupOpen ? "rotated" : ""} />
                      <Icon size={12} className={`node-icon ${group.type}`} />
                      <span className="tree-label">{group.label}</span>
                      <span className="tree-count">{items.length}</span>
                    </div>
                    {groupOpen && items.map((object) => {
                      const active = selected?.connId === conn.id && selected.object.name === object.name;
                      return (
                        <div
                          key={`${group.type}:${object.name}`}
                          className={`tree-row object-row ${active ? "active" : ""}`}
                          onClick={() => handleObjectClick(conn.id, object)}
                          onDoubleClick={() => handleObjectDoubleClick(conn.id, object)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setMenu({ x: e.clientX, y: e.clientY, connId: conn.id, object });
                          }}
                          title={`${object.name} · 单击选中，双击打开数据表，右键更多操作`}
                        >
                          <Icon size={12} className={`node-icon ${group.type}`} />
                          <span className="tree-label">{object.name}</span>
                          <button
                            className="icon-btn tiny object-more"
                            title="更多操作"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setMenu({ x: rect.left, y: rect.bottom + 4, connId: conn.id, object });
                            }}
                          >···</button>
                        </div>
                      );
                    })}
                    {groupOpen && items.length === 0 && !isLoading && (
                      <div className="tree-empty small">无 {group.label}</div>
                    )}
                  </div>
                );
              })}
              <button className="tree-refresh" onClick={() => void refreshObjects(conn.id)}>
                <RefreshCw size={11} className={isLoading ? "spin" : ""} /> 刷新对象列表
              </button>
            </div>
          )}
        </div>
      );
    });
  };

  const renderRedisTree = (conn: ConnectionConfig) => {
    const keys = (redisKeys[conn.id] ?? []).filter((k) => !q || k.key.toLowerCase().includes(q));
    const dbKey = `redisdb:${conn.id}:0`;
    const dbOpen = expanded[dbKey] !== false;
    return (
      <div className="tree-node">
        <div className="tree-row schema-row" onClick={() => toggle(dbKey)}>
          <ChevronRight size={11} className={dbOpen ? "rotated" : ""} />
          <Folder size={12} className="node-icon schema" />
          <span className="tree-label">db0</span>
          <span className="tree-count">{keys.length}</span>
        </div>
        {dbOpen && (
          <div className="tree-children">
            {keys.map((k) => {
              const active = selectedRedisKey?.connId === conn.id && selectedRedisKey.key === k.key;
              return (
                <div
                  key={k.key}
                  className={`tree-row object-row ${active ? "active" : ""}`}
                  onClick={() => selectRedisKey(conn.id, k.key)}
                  title={`${k.key} · ${k.key_type}`}
                >
                  <KeyRound size={12} className="node-icon redis" />
                  <span className="tree-label">{k.key}</span>
                  <span className="tree-type">{k.key_type}</span>
                </div>
              );
            })}
            {keys.length === 0 && <div className="tree-empty small">没有匹配的 Key</div>}
            <button className="tree-refresh" onClick={() => void refreshRedisKeys(conn.id)}>
              <RefreshCw size={11} /> 刷新 Key 列表
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-heading"><ListTree size={14} /> 资源管理器</span>
        <button className="icon-btn" onClick={onNew} title="新建连接"><Plus size={18} /></button>
      </div>

      <div className="search-box">
        <Search size={14} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="搜索连接 / 对象 / Key..."
          aria-label="搜索连接与数据库对象"
        />
        {filter && <button className="icon-btn tiny" onClick={() => setFilter("")} title="清除">✕</button>}
      </div>

      <div className="tree-scroll">
        {visibleConnections.map((conn) => {
          const meta = TYPE_META[conn.connection_type];
          const Icon = meta.icon;
          const online = activeIds.includes(conn.id);
          const connKey = `conn:${conn.id}`;
          const isOpen = !!expanded[connKey];
          const isSelected = selectedId === conn.id;
          return (
            <div className="tree-conn" key={conn.id}>
              <div
                className={`tree-row conn-row ${isSelected ? "selected" : ""}`}
                onClick={() => void handleConnClick(conn)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && void handleConnClick(conn)}
              >
                <button
                  className="tree-toggle"
                  title={isOpen ? "折叠" : "展开"}
                  onClick={(e) => { e.stopPropagation(); toggle(connKey); }}
                ><ChevronRight size={12} className={isOpen ? "rotated" : ""} /></button>
                <span className={`status-dot ${online ? "online" : ""}`} />
                <Icon size={13} style={{ color: meta.color, flexShrink: 0 }} />
                <div className="conn-info">
                  <div className="tree-label">{conn.name}</div>
                  <div className="conn-meta">{conn.host}:{conn.port}{conn.database ? `/${conn.database}` : ""}</div>
                </div>
                <div className="conn-actions">
                  {busyId === conn.id ? <span className="spinner" /> : online ? (
                    <button className="icon-btn tiny" title="断开连接" onClick={(e) => { e.stopPropagation(); closeConnection(conn.id); }}><PlugZap size={13} /></button>
                  ) : <Plug size={12} className="conn-idle-icon" />}
                  <button className="icon-btn tiny" title="编辑连接" onClick={(e) => { e.stopPropagation(); onEdit(conn); }}><Settings2 size={13} /></button>
                  <button className="icon-btn tiny danger" title="删除连接" onClick={async (e) => {
                    e.stopPropagation();
                    if (confirm(`确定删除连接「${conn.name}」？`)) await removeConnection(conn.id);
                  }}><Trash2 size={13} /></button>
                </div>
              </div>
              {isOpen && (
                <div className="tree-children conn-children">
                  {!online ? (
                    <div className="tree-empty small">连接未激活，点击上方连接</div>
                  ) : conn.connection_type === "redis" ? renderRedisTree(conn) : renderSqlTree(conn)}
                </div>
              )}
            </div>
          );
        })}
        {connections.length === 0 && (
          <div className="empty-sidebar">
            <p>还没有连接</p>
            <button className="btn primary small" onClick={onNew}><Plus size={14} /> 新建连接</button>
          </div>
        )}
        {connections.length > 0 && visibleConnections.length === 0 && (
          <div className="tree-empty">没有匹配的连接或对象</div>
        )}
      </div>

      <div className="sidebar-footer">
        <span>{connections.length} 个连接 · {activeIds.length} 个在线</span>
        <span className="footer-hint">双击表打开数据</span>
      </div>

      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <div className="context-menu-title">{menu.object.name}</div>
          {MENU_ITEMS.map((item) => {
            const isRoutine = menu.object.object_type === "procedure" || menu.object.object_type === "function";
            const disabled = item.action === "data" && isRoutine;
            const conn = connections.find((c) => c.id === menu.connId);
            return (
              <button
                key={item.action}
                className="context-menu-item"
                disabled={disabled}
                onClick={() => {
                  setMenu(null);
                  if (conn) void handleMenu(item, menu.connId, menu.object, conn);
                }}
              >
                <span>{item.label}</span>
                {item.hint && <em>{item.hint}</em>}
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
