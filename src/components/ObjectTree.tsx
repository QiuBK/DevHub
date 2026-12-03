import { useEffect, useMemo, useState } from "react";
import { Table2, Eye, Braces, Boxes, Search, RefreshCw, ChevronRight, Loader2 } from "lucide-react";
import type { DbObject, ObjectType } from "../types/connection";

export type TreeAction = "data" | "generate" | "structure" | "indexes" | "ddl" | "copyName" | "copyDdl";

const GROUPS: { type: ObjectType; label: string; icon: typeof Table2 }[] = [
  { type: "table", label: "表", icon: Table2 },
  { type: "view", label: "视图", icon: Eye },
  { type: "procedure", label: "存储过程", icon: Boxes },
  { type: "function", label: "函数", icon: Braces },
];

const MENU_ITEMS: { action: TreeAction; label: string; hint: string }[] = [
  { action: "data", label: "查看数据（执行默认查询）", hint: "SELECT * ... LIMIT 100" },
  { action: "generate", label: "生成 SELECT 到编辑器", hint: "只填入，不执行" },
  { action: "structure", label: "查看字段", hint: "列 / 类型 / 默认值" },
  { action: "indexes", label: "查看索引", hint: "主键 / 唯一索引" },
  { action: "ddl", label: "查看 DDL / 定义", hint: "完整建表语句" },
  { action: "copyName", label: "复制对象名", hint: "" },
  { action: "copyDdl", label: "复制 DDL", hint: "" },
];

interface Props {
  objects: DbObject[];
  loading: boolean;
  selected: DbObject | null;
  filter: string;
  onFilterChange: (value: string) => void;
  onSelect: (object: DbObject) => void;
  onAction: (action: TreeAction, object: DbObject) => void;
  onRefresh: () => void;
}

export function ObjectTree({ objects, loading, selected, filter, onFilterChange, onSelect, onAction, onRefresh }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number; object: DbObject } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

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

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q ? objects.filter((o) => o.name.toLowerCase().includes(q)) : objects;
    return GROUPS.map((group) => ({
      ...group,
      items: filtered
        .filter((o) => o.object_type === group.type)
        .sort((a, b) => a.name.localeCompare(b.name)),
    })).filter((g) => g.items.length > 0);
  }, [objects, filter]);

  return (
    <div className="object-tree-wrap">
      <div className="panel-header">
        <span><Table2 size={14} /> 数据库对象 <em className="object-count">{objects.length}</em></span>
        <button className="icon-btn tiny" onClick={onRefresh} title="刷新对象列表">
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
      </div>
      <div className="object-search">
        <Search size={13} />
        <input value={filter} onChange={(e) => onFilterChange(e.target.value)} placeholder="筛选表 / 视图..." aria-label="筛选数据库对象" />
        {filter && <button className="icon-btn tiny" onClick={() => onFilterChange("")} title="清除">✕</button>}
      </div>

      <div className="table-tree">
        {loading && objects.length === 0 && (
          <div className="tree-empty"><Loader2 size={14} className="spin" /> 加载中...</div>
        )}
        {!loading && grouped.length === 0 && (
          <div className="tree-empty">{filter ? "没有匹配的对象" : "没有可用对象"}</div>
        )}
        {grouped.map((group) => {
          const Icon = group.icon;
          const isCollapsed = collapsed[group.type];
          return (
            <div className="object-group" key={group.type}>
              <div
                className="object-group-title"
                onClick={() => setCollapsed((p) => ({ ...p, [group.type]: !p[group.type] }))}
              >
                <ChevronRight size={11} className={isCollapsed ? "" : "rotated"} />
                <Icon size={12} />
                <span>{group.label}</span>
                <span className="group-count">{group.items.length}</span>
              </div>
              {!isCollapsed && group.items.map((object) => (
                <div
                  key={`${object.object_type}:${object.name}`}
                  className={`tree-item object-item ${selected?.name === object.name && selected?.object_type === object.object_type ? "active" : ""}`}
                  onClick={() => onSelect(object)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    // 必须阻断冒泡：useEffect 在 document 上监听 contextmenu 用于关闭菜单，
                    // 否则同一次右键事件会冒泡上去把刚打开的菜单立刻关掉。
                    e.stopPropagation();
                    setMenu({ x: e.clientX, y: e.clientY, object });
                  }}
                  title={`${object.name} · 单击查看数据，右键更多操作`}
                >
                  <Icon size={13} className={`object-icon ${group.type}`} />
                  <span className="object-name">{object.name}</span>
                  <button
                    className="icon-btn tiny object-more"
                    title="更多操作"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenu({ x: rect.left, y: rect.bottom + 4, object });
                    }}
                  >···</button>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <div className="context-menu-title">{menu.object.name}</div>
          {MENU_ITEMS.map((item) => {
            const disabled = (item.action === "indexes" || item.action === "structure")
              && (menu.object.object_type === "procedure" || menu.object.object_type === "function");
            return (
              <button
                key={item.action}
                className="context-menu-item"
                disabled={disabled}
                onClick={() => { onAction(item.action, menu.object); setMenu(null); }}
              >
                <span>{item.label}</span>
                {item.hint && <em>{item.hint}</em>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
