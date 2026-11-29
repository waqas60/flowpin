import { formatCurrency } from "./helper.js";

declare const flagsmith: {
  hasFeature(name: string): boolean;
};

export function renderCheckoutSummary(totalCents: number): string {
  const formatted = formatCurrency(totalCents);
  if (flagsmith.hasFeature("legacy_checkout")) {
    return `Legacy Checkout: ${formatted}`;
  }
  return `Modern Checkout: ${formatted}`;
}
