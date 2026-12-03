import { useEffect, useState } from "react";
import { Database, Server, Zap, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { api, errorMessage, reportError } from "../lib/api";
import { ModalOverlay } from "./ModalOverlay";
import { useAppStore } from "../store/appStore";
import type { ConnectionConfig, ConnectionInput, ConnectionType } from "../types/connection";

const TYPE_OPTIONS: { value: ConnectionType; label: string; icon: typeof Database; defaultPort: number; dbLabel: string }[] = [
  { value: "mysql", label: "MySQL", icon: Database, defaultPort: 3306, dbLabel: "数据库名" },
  { value: "postgres", label: "PostgreSQL", icon: Server, defaultPort: 5432, dbLabel: "数据库名" },
  { value: "redis", label: "Redis", icon: Zap, defaultPort: 6379, dbLabel: "数据库编号（0-15）" },
];

interface Props {
  open: boolean;
  editing: ConnectionConfig | null;
  onClose: () => void;
}

const emptyForm: ConnectionInput = {
  name: "",
  connection_type: "mysql",
  host: "127.0.0.1",
  port: 3306,
  database: "",
  username: "root",
  password: "",
  group_name: "",
};

export function ConnectionForm({ open, editing, onClose }: Props) {
  const { addConnection, editConnection, setStatus } = useAppStore();
  const [form, setForm] = useState<ConnectionInput>(emptyForm);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        name: editing.name,
        connection_type: editing.connection_type,
        host: editing.host,
        port: editing.port,
        database: editing.database ?? "",
        username: editing.username ?? "",
        password: "",
        group_name: editing.group_name ?? "",
      });
    } else {
      setForm({ ...emptyForm });
    }
    setTestResult(null);
  }, [open, editing]);

  if (!open) return null;

  const set = <K extends keyof ConnectionInput>(key: K, value: ConnectionInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
  };

  const switchType = (type: ConnectionType) => {
    const opt = TYPE_OPTIONS.find((o) => o.value === type)!;
    setForm((prev) => ({
      ...prev,
      connection_type: type,
      port: opt.defaultPort,
      username: type === "redis" ? "" : prev.username,
      database: "",
    }));
    setTestResult(null);
  };

  const validate = (): string | null => {
    if (!form.name.trim()) return "请填写连接名称";
    if (!form.host.trim()) return "请填写主机地址";
    if (!form.port || form.port < 1 || form.port > 65535) return "端口范围应为 1-65535";
    if (form.connection_type === "redis" && form.database && !/^\d+$/.test(form.database)) return "Redis 数据库编号应为数字";
    return null;
  };

  const handleTest = async () => {
    const error = validate();
    if (error) { setTestResult({ ok: false, text: error }); return; }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api.testConnection(form);
      setTestResult({ ok: true, text: `连接成功 · ${result.latency_ms}ms` });
    } catch (err) {
      reportError("testConnection", err);
      setTestResult({ ok: false, text: errorMessage(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const error = validate();
    if (error) { setTestResult({ ok: false, text: error }); return; }
    setSaving(true);
    try {
      if (editing) {
        await editConnection(editing.id, form);
      } else {
        await addConnection(form);
      }
      onClose();
    } catch (err) {
      reportError("saveConnection", err);
      setStatus(`保存失败：${errorMessage(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{editing ? "编辑连接" : "新建连接"}</h2>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>连接类型</label>
            <div className="type-selector">
              {TYPE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    className={`type-option ${form.connection_type === opt.value ? "active" : ""}`}
                    onClick={() => switchType(opt.value)}
                  >
                    <Icon size={18} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <label htmlFor="conn-name">连接名称</label>
            <input id="conn-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="例如：本地开发库" />
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="conn-host">主机地址</label>
              <input id="conn-host" value={form.host} onChange={(e) => set("host", e.target.value)} placeholder="127.0.0.1" />
            </div>
            <div className="field narrow">
              <label htmlFor="conn-port">端口</label>
              <input id="conn-port" type="number" value={form.port} onChange={(e) => set("port", Number(e.target.value))} />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="conn-db">{TYPE_OPTIONS.find((o) => o.value === form.connection_type)!.dbLabel}</label>
              <input id="conn-db" value={form.database ?? ""} onChange={(e) => set("database", e.target.value)} placeholder={form.connection_type === "redis" ? "0" : "mydb"} />
            </div>
            <div className="field">
              <label htmlFor="conn-user">{form.connection_type === "redis" ? "用户名（可选）" : "用户名"}</label>
              <input id="conn-user" value={form.username ?? ""} onChange={(e) => set("username", e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label htmlFor="conn-pass">密码</label>
            <input id="conn-pass" type="password" value={form.password ?? ""} onChange={(e) => set("password", e.target.value)} placeholder={editing ? "留空表示不修改" : "密码将加密存储"} />
          </div>

          <div className="field">
            <label htmlFor="conn-group">分组（可选）</label>
            <input id="conn-group" value={form.group_name ?? ""} onChange={(e) => set("group_name", e.target.value)} placeholder="例如：开发环境" />
          </div>

          {testResult && (
            <div className={`test-result ${testResult.ok ? "ok" : "fail"}`}>
              {testResult.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
              <span>{testResult.text}</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn ghost" onClick={onClose}>取消</button>
          <button className="btn" onClick={handleTest} disabled={testing}>
            {testing ? <Loader2 size={15} className="spin" /> : null}
            测试连接
          </button>
          <button className="btn primary" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 size={15} className="spin" /> : null}
            {editing ? "保存修改" : "保存连接"}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
