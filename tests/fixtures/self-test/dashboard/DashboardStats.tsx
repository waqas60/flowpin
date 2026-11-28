import { NewChart } from "../components/NewChart";
import { hasFeature } from "../utils/featureFlags";
import { formatCount } from "../utils/helpers";

export function DashboardStats({ activeUsers }: { activeUsers: number }) {
  const showEnhancedStats = hasFeature("new_dashboard");
  const chart = NewChart({ series: [10, 20, 30] });
  const label = showEnhancedStats ? "Live Analytics" : "Basic Stats";
  return `<section><h2>${label}</h2><p>${formatCount(activeUsers)}</p>${chart}</section>`;
}
