import { Hash, Type, Calendar, ToggleLeft, Braces, CircleSlash } from "lucide-react";
import type { CellKind } from "../lib/cell";

const MAP: Record<CellKind, typeof Hash> = {
  number: Hash, text: Type, boolean: ToggleLeft, date: Calendar, object: Braces, null: CircleSlash,
};

/** 结果网格列头的数据类型图标。 */
export function CellKindIcon({ kind, size = 11 }: { kind: CellKind; size?: number }) {
  const Icon = MAP[kind] ?? Type;
  return <Icon size={size} className={`col-kind col-${kind}`} />;
}
