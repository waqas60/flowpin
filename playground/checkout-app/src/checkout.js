import flagsmith from "./flagsmith.js";

export function renderCheckout() {
  if (flagsmith.hasFeature("legacy_checkout")) {
    return "legacy checkout page";
  } else {
    return "new checkout page";
  }
}
