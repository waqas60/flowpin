import { renderCheckoutSummary } from "./checkout.js";
import { getPricingTierLabel } from "./pricing.js";

export function renderStorefront(totalCents: number): string {
  return `${getPricingTierLabel()} | ${renderCheckoutSummary(totalCents)}`;
}
