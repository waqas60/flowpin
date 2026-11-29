import { useEffect, useState, type FormEvent } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type {
  FlagsmithConnectionStatus,
  FlagsmithFeatureState,
  FlagsmithOverview,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface FlagsmithSectionProps {
  selectedEnvironmentId: number | null;
  onSelectEnvironment: (environmentId: number) => void;
  onStatusChange?: (status: FlagsmithConnectionStatus) => void;
  onNotify?: (kind: "ok" | "err", message: string) => void;
}

export function FlagsmithSection({
  selectedEnvironmentId,
  onSelectEnvironment,
  onStatusChange,
  onNotify,
}: FlagsmithSectionProps) {
  const [connStatus, setConnStatus] = useState<FlagsmithConnectionStatus | null>(null);
  const [overview, setOverview] = useState<FlagsmithOverview | null>(null);
  const [states, setStates] = useState<FlagsmithFeatureState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const [apiUrl, setApiUrl] = useState("https://api.flagsmith.com");
  const [apiToken, setApiToken] = useState("");
  const [projectId, setProjectId] = useState("");

  async function loadFlagsmithData() {
    setLoading(true);
    setError(null);
    try {
      const status = await flowpinApi.getFlagsmithStatus();
      setConnStatus(status);
      onStatusChange?.(status);

      if (!status.connected) {
        setOverview(null);
        setStates([]);
        return;
      }

      const data = await flowpinApi.getFlagsmithOverview();
      setOverview(data);

      const firstEnv = data.environments[0]?.id ?? null;
      const activeEnv = selectedEnvironmentId ?? firstEnv;
      if (activeEnv !== null) {
        onSelectEnvironment(activeEnv);
        const envStates = await flowpinApi.getEnvironmentStates(activeEnv);
        setStates(envStates);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Flagsmith data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFlagsmithData();
  }, []);

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await flowpinApi.connectFlagsmith({
        apiUrl: apiUrl.trim(),
        apiToken: apiToken.trim(),
        projectId: Number(projectId),
      });
      setApiToken("");
      onNotify?.("ok", "Flagsmith project connected and encrypted");
      await loadFlagsmithData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to verify Flagsmith credentials";
      setError(msg);
      onNotify?.("err", msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnect() {
    setConfirmDisconnect(false);
    setLoading(true);
    try {
      await flowpinApi.disconnectFlagsmith();
      onNotify?.("ok", "Flagsmith integration disconnected");
      await loadFlagsmithData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to disconnect Flagsmith";
      setError(msg);
      onNotify?.("err", msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleEnvironmentChange(envId: number) {
    onSelectEnvironment(envId);
    setLoading(true);
    try {
      const envStates = await flowpinApi.getEnvironmentStates(envId);
      setStates(envStates);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load environment states");
    } finally {
      setLoading(false);
    }
  }

  const stateMap = new Map(states.map((s) => [s.feature, s]));

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row" style={{ marginBottom: 0 }}>
          <h2>Flagsmith Integration</h2>
          <span className={`badge ${connStatus?.connected ? "ok" : "warn"}`}>
            {connStatus?.connected
              ? `Connected: ${connStatus.projectName ?? `Project #${connStatus.projectId}`}`
              : "Disconnected"}
          </span>
        </div>

        {connStatus?.connected && (
          <div className="row" style={{ marginBottom: 0 }}>
            <button className="secondary" disabled={loading} onClick={() => void loadFlagsmithData()}>
              Sync Flags
            </button>
            <button className="secondary" disabled={loading} onClick={() => setConfirmDisconnect(true)}>
              Disconnect
            </button>
          </div>
        )}
      </div>

      {connStatus?.lastSyncedAt && (
        <p className="muted" style={{ marginTop: "0.25rem" }}>
          Last synchronized: {new Date(connStatus.lastSyncedAt).toLocaleString()}
        </p>
      )}

      {error && <StatusAlert kind="error" message={error} />}
      {loading && <LoadingState label="Communicating with Flagsmith..." />}

      {!connStatus?.connected && (
        <form onSubmit={(e) => void handleConnect(e)} style={{ marginTop: "0.75rem" }}>
          <div className="row">
            <input
              type="url"
              required
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://api.flagsmith.com"
              style={{ minWidth: "220px" }}
            />
            <input
              type="number"
              required
              min={1}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              placeholder="Project ID (e.g. 56106)"
              style={{ width: "180px" }}
            />
            <input
              type="password"
              required
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              placeholder="Flagsmith Organisation API Token"
              style={{ minWidth: "240px" }}
            />
            <button type="submit" disabled={loading}>
              Connect Flagsmith
            </button>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            Your API token is verified on the server, encrypted, and never exposed in the browser.
          </p>
        </form>
      )}

      {connStatus?.connected && overview && (
        <>
          <div className="row" style={{ marginTop: "0.5rem" }}>
            <label>
              Environment:{" "}
              <select
                value={selectedEnvironmentId ?? ""}
                onChange={(e) => void handleEnvironmentChange(Number(e.target.value))}
              >
                {overview.environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {overview.features.length === 0 ? (
            <EmptyState label="No feature flags found in this Flagsmith project." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Feature Flag</th>
                    <th>Type</th>
                    <th>Evaluation Status</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.features.map((f) => {
                    const state = stateMap.get(f.id);
                    const enabled = state ? state.enabled : f.defaultEnabled;
                    const value = state ? state.featureStateValue : f.initialValue;
                    return (
                      <tr key={f.id}>
                        <td><code>{f.name}</code></td>
                        <td>{f.type ?? "STANDARD"}</td>
                        <td>
                          <span className={`badge ${enabled ? "ok" : "warn"}`}>
                            {enabled ? "Enabled" : "Disabled"}
                          </span>
                        </td>
                        <td><code>{value === null ? "-" : String(value)}</code></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect Flagsmith"
        message="This removes your encrypted Flagsmith API token from FlowPin. You can reconnect at any time."
        confirmLabel="Disconnect"
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </section>
  );
}
