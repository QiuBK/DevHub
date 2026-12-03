import type { HistoryEntry } from "../types/connection";

const MAX_ENTRIES = 100;
const keyFor = (connId: string) => `devhub.queryHistory.${connId}`;

export function loadHistory(connId: string): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(keyFor(connId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function addHistory(connId: string, entry: Omit<HistoryEntry, "id" | "at">): HistoryEntry[] {
  const full: HistoryEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
  };
  // 同一条 SQL 连续重复执行时只更新时间，避免历史被刷屏
  const existing = loadHistory(connId);
  const deduped = existing.filter((e) => e.sql.trim() !== entry.sql.trim());
  const next = [full, ...deduped].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(keyFor(connId), JSON.stringify(next));
  } catch { /* 存储不可用时不阻断查询 */ }
  return next;
}

export function clearHistory(connId: string): HistoryEntry[] {
  try { localStorage.removeItem(keyFor(connId)); } catch { /* ignore */ }
  return [];
}
