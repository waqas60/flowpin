import { DemoButton } from "../components/DemoButton";
import { NewChart } from "../components/NewChart";
import { useFlags } from "../utils/featureFlags";
import { DashboardHeader } from "./DashboardHeader";
import { DashboardStats } from "./DashboardStats";

export function Dashboard() {
  const flags = useFlags(["new_dashboard"]);
  const header = DashboardHeader({ title: "FlowPin Overview" });
  const stats = DashboardStats({ activeUsers: 128 });
  const extraChart = flags.new_dashboard?.enabled ? NewChart({ series: [5, 15] }) : "";
  const demo = DemoButton({ label: "Launch" }) ?? "";

  return `<main>${header}${stats}${extraChart}${demo}</main>`;
}
