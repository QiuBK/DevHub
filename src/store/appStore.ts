import { create } from "zustand";
import { api, errorMessage, reportError } from "../lib/api";
import type { ConnectionConfig, ConnectionInput } from "../types/connection";

export type ThemeMode = "light" | "dark" | "system";

export interface StatusMessage {
  text: string;
  kind: "info" | "success" | "error";
  at: number;
}

interface AppState {
  connections: ConnectionConfig[];
  activeIds: string[];
  selectedId: string | null;
  theme: ThemeMode;
  paletteOpen: boolean;
  status: StatusMessage | null;
  loading: boolean;

  loadConnections: () => Promise<void>;
  refreshActive: () => Promise<void>;
  addConnection: (input: ConnectionInput) => Promise<ConnectionConfig>;
  editConnection: (id: string, input: ConnectionInput) => Promise<void>;
  removeConnection: (id: string) => Promise<void>;
  openConnection: (id: string) => Promise<void>;
  closeConnection: (id: string) => Promise<void>;
  selectConnection: (id: string | null) => void;
  setTheme: (theme: ThemeMode) => void;
  setPaletteOpen: (open: boolean) => void;
  setStatus: (text: string, kind?: StatusMessage["kind"]) => void;
  clearStatus: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  activeIds: [],
  selectedId: null,
  theme: "system",
  paletteOpen: false,
  status: null,
  loading: false,

  loadConnections: async () => {
    set({ loading: true });
    try {
      const [connections, activeIds] = await Promise.all([
        api.listConnections(),
        api.activeConnections(),
      ]);
      set({ connections, activeIds });
    } catch (err) {
      reportError("loadConnections", err);
      get().setStatus(`加载连接失败：${errorMessage(err)}`, "error");
    } finally {
      set({ loading: false });
    }
  },

  refreshActive: async () => {
    try {
      set({ activeIds: await api.activeConnections() });
    } catch {
      /* 忽略 */
    }
  },

  addConnection: async (input) => {
    const created = await api.saveConnection(input);
    await get().loadConnections();
    get().setStatus(`连接「${created.name}」已保存`, "success");
    return created;
  },

  editConnection: async (id, input) => {
    await api.updateConnection(id, input);
    await get().loadConnections();
    get().setStatus("连接已更新", "success");
  },

  removeConnection: async (id) => {
    await api.deleteConnection(id);
    if (get().selectedId === id) set({ selectedId: null });
    await get().loadConnections();
    get().setStatus("连接已删除", "success");
  },

  openConnection: async (id) => {
    const result = await api.connect(id);
    await get().refreshActive();
    set({ selectedId: id });
    get().setStatus(result.message, "success");
  },

  closeConnection: async (id) => {
    await api.disconnect(id);
    await get().refreshActive();
    get().setStatus("连接已断开", "info");
  },

  selectConnection: (id) => set({ selectedId: id }),
  setTheme: (theme) => set({ theme }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setStatus: (text, kind = "info") => set({ status: { text, kind, at: Date.now() } }),
  clearStatus: () => set({ status: null }),
}));
