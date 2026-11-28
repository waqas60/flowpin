import { useEffect, useState, type FormEvent } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type {
  FlagsmithFeatureState,
  FlagsmithOverview,
} from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface FlagsmithSectionProps {
  selectedEnvironmentId: number | null;
  onSelectEnvironment: (envId: number) => void;
}

export function FlagsmithSection({
  selectedEnvironmentId,
  onSelectEnvironment,
}: FlagsmithSectionProps) {
  const [overview, setOverview] = useState<FlagsmithOverview | null>(null);
  const [states, setStates] = useState<FlagsmithFeatureState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [newFlagName, setNewFlagName] = useState("");
  const [newFlagDesc, setNewFlagDesc] = useState("");

  async function loadOverview() {
    setLoading(true);
    setError(null);
    try {
      const data = await flowpinApi.getFlagsmithOverview();
      setOverview(data);
      const firstEnv = data.environments[0]?.id ?? null;
      const envToLoad = selectedEnvironmentId ?? firstEnv;
      if (envToLoad && !selectedEnvironmentId) {
        onSelectEnvironment(envToLoad);
      }
      if (envToLoad) {
        const envStates = await flowpinApi.getEnvironmentStates(envToLoad);
        setStates(envStates);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Flagsmith flags");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  useEffect(() => {
    if (!selectedEnvironmentId) return;
    void flowpinApi
      .getEnvironmentStates(selectedEnvironmentId)
      .then(setStates)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load environment states")
      );
  }, [selectedEnvironmentId]);

  async function handleCreateFlag(e: FormEvent) {
    e.preventDefault();
    if (!newFlagName.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      const created = await flowpinApi.createFeatureFlag({
        name: newFlagName.trim(),
        description: newFlagDesc.trim() || undefined,
      });
      setNewFlagName("");
      setNewFlagDesc("");
      setSuccess(`Created feature flag '${created.name}'`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create feature flag");
    }
  }

  async function handleToggle(featureId: number, currentEnabled: boolean) {
    if (!selectedEnvironmentId) return;
    setError(null);
    setSuccess(null);
    try {
      await flowpinApi.toggleEnvironmentState(
        selectedEnvironmentId,
        featureId,
        !currentEnabled
      );
      const refreshed = await flowpinApi.getEnvironmentStates(selectedEnvironmentId);
      setStates(refreshed);
      setSuccess("Updated environment feature state in Flagsmith.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle feature state");
    }
  }

  const stateByFeature = new Map(states.map((s) => [s.feature, s]));

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Flagsmith Environments &amp; Feature Flags</h2>
        <button className="secondary" disabled={loading} onClick={() => void loadOverview()}>
          Refresh Flagsmith
        </button>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {success && <StatusAlert kind="success" message={success} />}
      {loading && <LoadingState label="Loading Flagsmith project and flags..." />}

      {overview && (
        <>
          <div className="row">
            <span className="badge ok">Project: {overview.project.name}</span>
            <label>
              Environment:{" "}
              <select
                value={selectedEnvironmentId ?? ""}
                onChange={(e) => onSelectEnvironment(Number(e.target.value))}
              >
                {overview.environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <form className="row" onSubmit={(e) => void handleCreateFlag(e)}>
            <input
              type="text"
              placeholder="New flag name (e.g. checkout_v2)"
              value={newFlagName}
              onChange={(e) => setNewFlagName(e.target.value)}
            />
            <input
              type="text"
              placeholder="Description (optional)"
              value={newFlagDesc}
              onChange={(e) => setNewFlagDesc(e.target.value)}
            />
            <button type="submit">Create Flag</button>
          </form>

          {overview.features.length === 0 ? (
            <EmptyState label="No feature flags found in this Flagsmith project." />
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Env Enabled</th>
                  <th>Value</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {overview.features.map((flag) => {
                  const envState = stateByFeature.get(flag.id);
                  const enabled = envState ? envState.enabled : Boolean(flag.defaultEnabled);
                  const value = envState ? envState.featureStateValue : flag.initialValue;
                  return (
                    <tr key={flag.id}>
                      <td>
                        <strong>{flag.name}</strong>
                        {flag.description && <div className="muted">{flag.description}</div>}
                      </td>
                      <td><code>{flag.type ?? "STANDARD"}</code></td>
                      <td>
                        <span className={`badge ${enabled ? "ok" : "warn"}`}>
                          {enabled ? "ENABLED" : "DISABLED"}
                        </span>
                      </td>
                      <td><code>{value === null || value === undefined ? "null" : String(value)}</code></td>
                      <td>
                        <button
                          className="secondary"
                          disabled={!selectedEnvironmentId}
                          onClick={() => void handleToggle(flag.id, enabled)}
                        >
                          {enabled ? "Disable" : "Enable"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
