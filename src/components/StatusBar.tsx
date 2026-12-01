import { CircleCheck, CircleAlert, Info, Wifi } from "lucide-react";
import { useAppStore } from "../store/appStore";

interface Props {
  elapsed?: number | null;
  rowCount?: number | null;
}

export function StatusBar({ elapsed, rowCount }: Props) {
  const { status, connections, activeIds, selectedId } = useAppStore();
  const current = connections.find((c) => c.id === selectedId);
  const Icon = status?.kind === "success" ? CircleCheck : status?.kind === "error" ? CircleAlert : Info;

  return (
    <footer className="status-bar">
      <div className="status-left">
        <Wifi size={13} />
        <span>{current ? `${current.name} · ${current.host}:${current.port}` : "未选择连接"}</span>
        <span className="status-divider" />
        <span>{activeIds.length}/{connections.length} 在线</span>
      </div>
      <div className="status-right">
        {elapsed != null && <span>耗时 {elapsed}ms</span>}
        {rowCount != null && <span>{rowCount} 行</span>}
        {status && (
          <>
            <span className="status-divider" />
            <span className={`status-text ${status.kind}`}>
              <Icon size={13} /> {status.text}
            </span>
          </>
        )}
      </div>
    </footer>
  );
}
