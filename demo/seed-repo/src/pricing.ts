declare const flagsmith: {
  hasFeature(name: string): boolean;
};

export function getPricingTierLabel(): string {
  if (flagsmith.hasFeature("new_pricing_ui")) {
    return "2026 Tiered Pricing";
  }
  return "Standard Pricing";
}
