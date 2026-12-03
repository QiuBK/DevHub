import { create } from "zustand";
import { api, errorMessage } from "../lib/api";
import type { ColumnInfo, DbObject, IndexInfo, RedisKeyInfo } from "../types/connection";

/**
 * 连接树（Explorer）状态仓库。
 *
 * 左侧连接树在主区之外，双击对象要打开主区标签，因此把「树数据 + 选中对象 +
 * 打开文档请求」放在共享 store 里，避免把 Workspace 的多文档状态硬塞进 Sidebar，
 * 也避免用全局 DOM 事件当总线。
 */
export type InfoTab = "columns" | "indexes" | "ddl";

export interface ExplorerDetail {
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  ddl: string;
  loading: boolean;
  tab: InfoTab;
  error: string | null;
}

export interface OpenDocRequest {
  seq: number;
  connId: string;
  kind: "table" | "info";
  object: DbObject;
}

export interface SqlInsertRequest {
  seq: number;
  text: string;
}

export const EMPTY_DETAIL: ExplorerDetail = {
  columns: [], indexes: [], ddl: "", loading: false, tab: "columns", error: null,
};

let seq = 0;

interface ExplorerState {
  objects: Record<string, DbObject[]>;
  loading: Record<string, boolean>;
  redisKeys: Record<string, RedisKeyInfo[]>;
  filter: string;
  expanded: Record<string, boolean>;
  selected: { connId: string; object: DbObject } | null;
  selectedRedisKey: { connId: string; key: string } | null;
  detail: ExplorerDetail;
  openRequest: OpenDocRequest | null;
  insertRequest: SqlInsertRequest | null;

  setFilter: (value: string) => void;
  toggle: (key: string) => void;
  setExpanded: (key: string, value: boolean) => void;
  ensureObjects: (connId: string) => Promise<void>;
  refreshObjects: (connId: string) => Promise<void>;
  ensureRedisKeys: (connId: string) => Promise<void>;
  refreshRedisKeys: (connId: string) => Promise<void>;
  select: (connId: string, object: DbObject) => Promise<void>;
  selectRedisKey: (connId: string, key: string) => void;
  setDetailTab: (tab: InfoTab) => void;
  requestOpen: (connId: string, kind: "table" | "info", object: DbObject) => void;
  requestInsert: (text: string) => void;
  consumeOpenRequest: () => void;
  consumeInsertRequest: () => void;
}

export const useExplorerStore = create<ExplorerState>((set, get) => ({
  objects: {},
  loading: {},
  redisKeys: {},
  filter: "",
  expanded: {},
  selected: null,
  selectedRedisKey: null,
  detail: { ...EMPTY_DETAIL },
  openRequest: null,
  insertRequest: null,

  setFilter: (filter) => set({ filter }),
  toggle: (key) => set((s) => ({ expanded: { ...s.expanded, [key]: !s.expanded[key] } })),
  setExpanded: (key, value) => set((s) => ({ expanded: { ...s.expanded, [key]: value } })),

  ensureObjects: async (connId) => {
    if (Object.prototype.hasOwnProperty.call(get().objects, connId)) return;
    await get().refreshObjects(connId);
  },

  refreshObjects: async (connId) => {
    set((s) => ({ loading: { ...s.loading, [connId]: true } }));
    try {
      const list = await api.listObjects(connId);
      set((s) => ({ objects: { ...s.objects, [connId]: list } }));
    } catch (err) {
      set((s) => ({ objects: { ...s.objects, [connId]: s.objects[connId] ?? [] } }));
      console.error("[DevHub] 加载数据库对象失败", errorMessage(err));
    } finally {
      set((s) => ({ loading: { ...s.loading, [connId]: false } }));
    }
  },

  ensureRedisKeys: async (connId) => {
    if (Object.prototype.hasOwnProperty.call(get().redisKeys, connId)) return;
    await get().refreshRedisKeys(connId);
  },

  refreshRedisKeys: async (connId) => {
    try {
      const keys = await api.scanRedisKeys(connId, "*", 500);
      set((s) => ({ redisKeys: { ...s.redisKeys, [connId]: keys } }));
    } catch (err) {
      console.error("[DevHub] 扫描 Redis Key 失败", errorMessage(err));
    }
  },

  select: async (connId, object) => {
    set((s) => ({
      selected: { connId, object },
      detail: { ...EMPTY_DETAIL, loading: true, tab: s.detail.tab === "ddl" ? "ddl" : "columns" },
    }));
    const isRoutine = object.object_type === "procedure" || object.object_type === "function";
    const [cols, idxs, ddl] = await Promise.allSettled([
      isRoutine ? Promise.resolve([] as ColumnInfo[]) : api.describeTable(connId, object.name),
      isRoutine ? Promise.resolve([] as IndexInfo[]) : api.getTableIndexes(connId, object.name),
      api.getObjectDdl(connId, object.name, object.object_type),
    ]);
    set({
      detail: {
        columns: cols.status === "fulfilled" ? cols.value : [],
        indexes: idxs.status === "fulfilled" ? idxs.value : [],
        ddl: ddl.status === "fulfilled" ? ddl.value : "",
        loading: false,
        tab: isRoutine ? "ddl" : get().detail.tab,
        error: ddl.status === "rejected" ? `读取定义失败：${errorMessage(ddl.reason)}` : null,
      },
    });
  },

  selectRedisKey: (connId, key) => set({ selectedRedisKey: { connId, key } }),
  setDetailTab: (tab) => set((s) => ({ detail: { ...s.detail, tab } })),

  requestOpen: (connId, kind, object) => {
    seq += 1;
    set({ openRequest: { seq, connId, kind, object } });
  },
  requestInsert: (text) => {
    seq += 1;
    set({ insertRequest: { seq, text } });
  },
  // 请求是事件而非状态：处理完必须清空，否则切换连接导致组件重挂载时会被重放。
  consumeOpenRequest: () => set({ openRequest: null }),
  consumeInsertRequest: () => set({ insertRequest: null }),
}));
