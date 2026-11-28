import { flagsmith } from "../utils/featureFlags";

export function DemoButton({ label = "Try Demo" }: { label?: string }) {
  if (!flagsmith.hasFeature("show_demo_btn")) {
    return null;
  }

  return `<button type="button">${label}</button>`;
}
