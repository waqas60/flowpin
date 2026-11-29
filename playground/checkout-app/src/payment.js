import flagsmith from "./flagsmith.js";

export function getPaymentFlow() {
  if (flagsmith.hasFeature("legacy_checkout")) {
    return "legacy payment";
  }
  return "standard payment";
}
