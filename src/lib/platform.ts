/** 平台判定：快捷键符号在 macOS 显示 ⌘/⇧/↵，其余平台显示 Ctrl/Shift/Enter。 */
const nav = typeof navigator === "undefined" ? null : navigator;
const dataPlatform = (nav as (Navigator & { userAgentData?: { platform?: string } }) | null)?.userAgentData?.platform;
const rawPlatform = dataPlatform ?? (nav as (Navigator & { platform?: string }) | null)?.platform ?? "";

export const isMac = /Mac|iPhone|iPad|iPod/i.test(rawPlatform)
  || (typeof navigator !== "undefined" && /Mac OS X/.test(navigator.userAgent));

/** 把「F5」这类功能键写成平台无关文本；组合键请用 Kbd 组件。 */
export function kbdLabel(key: string): string {
  const map: Record<string, string> = { Mod: isMac ? "⌘" : "Ctrl", Shift: isMac ? "⇧" : "Shift", Enter: isMac ? "↵" : "Enter" };
  return map[key] ?? key;
}
