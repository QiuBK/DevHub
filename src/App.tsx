import { useEffect, useState } from "react";
import { Moon, Sun, Monitor, Command } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { Workspace } from "./components/Workspace";
import { StatusBar } from "./components/StatusBar";
import { ConnectionForm } from "./components/ConnectionForm";
import { CommandPalette } from "./components/CommandPalette";
import { Kbd } from "./components/Kbd";
import { useAppStore, type ThemeMode } from "./store/appStore";
import type { ConnectionConfig } from "./types/connection";

export default function App() {
  const { loadConnections, theme, setTheme, setPaletteOpen } = useAppStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ConnectionConfig | null>(null);

  useEffect(() => { loadConnections(); }, [loadConnections]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditing(null);
        setFormOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPaletteOpen]);

  useEffect(() => {
    const apply = () => {
      const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  const cycleTheme = () => {
    const order: ThemeMode[] = ["system", "light", "dark"];
    setTheme(order[(order.indexOf(theme) + 1) % order.length]);
  };

  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">DevHub</span>
          <span className="topbar-subtitle">开发者连接工作台</span>
        </div>
        <div className="topbar-right">
          <button className="btn ghost small" onClick={() => setPaletteOpen(true)}>
            <Command size={13} /> 命令面板 <Kbd keys={["Mod", "K"]} />
          </button>
          <button className="icon-btn" onClick={cycleTheme} title={`主题：${theme}`}>
            <ThemeIcon size={17} />
          </button>
        </div>
      </div>

      <div className="app-body">
        <Sidebar
          onNew={() => { setEditing(null); setFormOpen(true); }}
          onEdit={(conn) => { setEditing(conn); setFormOpen(true); }}
        />
        <Workspace />
      </div>

      <StatusBar />

      <ConnectionForm open={formOpen} editing={editing} onClose={() => setFormOpen(false)} />
      <CommandPalette />
    </div>
  );
}
