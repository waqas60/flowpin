import { getFeatureValue } from "../utils/featureFlags";

export function PaymentButton({ onLabel }: { onLabel?: string }) {
  const variant = getFeatureValue("new_payment_ui");
  const text = onLabel ?? (variant === "v2" ? "Pay Now (Fast)" : "Submit Payment");
  return `<button type="submit">${text}</button>`;
}
