import { checkFeature } from "../utils/featureFlags";
import { PaymentButton } from "./PaymentButton";
import { PaymentForm } from "./PaymentForm";

export function Checkout({ totalCents }: { totalCents: number }) {
  const isBeta = checkFeature("beta_checkout");
  if (isBeta) {
    return `<section class="beta">${PaymentForm({ amountCents: totalCents })}</section>`;
  }

  return `<section class="standard">${PaymentButton({ onLabel: "Pay Standard" })}</section>`;
}
