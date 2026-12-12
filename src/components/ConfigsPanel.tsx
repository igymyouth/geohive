import { useCallback, useEffect, useState } from "react";
import type { CmsConfigRecord } from "../lib/types";

interface Props {
  isCoreAdmin: boolean;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function ConfigsPanel({ isCoreAdmin, onBanner }: Props) {
  const [configs, setConfigs] = useState<CmsConfigRecord[]>([]);
  const [cfgKey, setCfgKey] = useState("");
  const [cfgScope, setCfgScope] = useState<CmsConfigRecord["scope"]>("igymweb");
  const [cfgJson, setCfgJson] = useState("{}");
  const [cfgDesc, setCfgDesc] = useState("");
  const [cfgVersion, setCfgVersion] = useState<number | undefined>(undefined);

  const loadConfigs = useCallback(async () => {
    const res = await fetch("/api/configs");
    if (res.ok) {
      const data = (await res.json()) as { configs: CmsConfigRecord[] };
      setConfigs(data.configs || []);
    }
  }, []);

  useEffect(() => {
    loadConfigs();
  }, [loadConfigs]);

  const handleSaveConfig = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key: cfgKey,
        scope: cfgScope,
        valueJson: cfgJson,
        description: cfgDesc,
        expectedVersion: cfgVersion,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save config." });
      return;
    }
    onBanner({ kind: "ok", text: `Saved config "${cfgKey}".` });
    setCfgVersion(undefined);
    await loadConfigs();
  };

  return (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Stored Config Keys</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Scope</th>
                    <th>Ver</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {configs.map((c) => (
                    <tr key={c.key}>
                      <td>
                        <strong className="mono">{c.key}</strong>
                        <div style={{ fontSize: "0.8rem", color: "var(--ink-soft)" }}>{c.description}</div>
                      </td>
                      <td className="mono">{c.scope}</td>
                      <td className="mono">v{c.version}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setCfgKey(c.key);
                            setCfgScope(c.scope);
                            setCfgJson(JSON.stringify(JSON.parse(c.value_json), null, 2));
                            setCfgDesc(c.description);
                            setCfgVersion(c.version);
                          }}
                        >
                          Load
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="card">
            <h3 style={{ marginTop: 0 }}>
              {isCoreAdmin ? "Edit / Create Config" : "Config Inspector (Read-Only)"}
            </h3>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="cfg-key">Config Key</label>
                <input
                  id="cfg-key"
                  required
                  disabled={!isCoreAdmin}
                  value={cfgKey}
                  onChange={(e) => {
                    setCfgKey(e.target.value);
                    setCfgVersion(undefined);
                  }}
                  placeholder="igymweb.feature_flags"
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-scope">Scope</label>
                <select
                  id="cfg-scope"
                  disabled={!isCoreAdmin}
                  value={cfgScope}
                  onChange={(e) => setCfgScope(e.target.value as CmsConfigRecord["scope"])}
                >
                  <option value="igymweb">igymweb</option>
                  <option value="geohive">geohive</option>
                  <option value="global">global</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="cfg-desc">Description</label>
              <input
                id="cfg-desc"
                disabled={!isCoreAdmin}
                value={cfgDesc}
                onChange={(e) => setCfgDesc(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-json">JSON Payload</label>
              <textarea
                id="cfg-json"
                className="mono"
                style={{ minHeight: "180px", fontSize: "0.85rem" }}
                disabled={!isCoreAdmin}
                value={cfgJson}
                onChange={(e) => setCfgJson(e.target.value)}
              />
            </div>
            {isCoreAdmin && (
              <button type="submit" className="btn btn-primary">
                Save Config
              </button>
            )}
          </form>
        </div>
  );
}
