import { isMac } from "../lib/platform";

/** 逻辑键 → [mac 符号, 其他平台文本] */
const KEY_MAP: Record<string, [string, string]> = {
  Mod: ["⌘", "Ctrl"],
  Shift: ["⇧", "Shift"],
  Alt: ["⌥", "Alt"],
  Enter: ["↵", "Enter"],
  Esc: ["⎋", "Esc"],
  Tab: ["⇥", "Tab"],
  Space: ["␣", "Space"],
};

interface Props {
  /** 例：["Mod", "K"] → macOS「⌘K」/ Windows「Ctrl+K」 */
  keys: string[];
  className?: string;
}

/** 统一的快捷键标签，避免在 Windows 上误显示 ⌘。 */
export function Kbd({ keys, className }: Props) {
  const parts = keys.map((k) => {
    const [mac, other] = KEY_MAP[k] ?? [k, k];
    return isMac ? mac : other;
  });
  const text = isMac ? parts.join("") : parts.join("+");
  const spoken = keys.join(" + ");
  return <kbd className={className} title={`${spoken}${isMac ? "（macOS）" : "（Windows / Linux）"}`}>{text}</kbd>;
}
