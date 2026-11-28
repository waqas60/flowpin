import { DemoButton } from "../components/DemoButton";
import { isFeatureEnabled } from "../utils/featureFlags";

export function DashboardHeader({ title }: { title: string }) {
  const showDemo = isFeatureEnabled("show_demo_btn");
  const action = showDemo ? DemoButton({ label: "Interactive Demo" }) : "";
  return `<header><h1>${title}</h1>${action ?? ""}</header>`;
}
