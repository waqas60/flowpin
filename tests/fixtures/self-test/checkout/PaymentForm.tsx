import { flagsmith } from "../utils/featureFlags";
import { formatCurrency } from "../utils/helpers";
import { PaymentButton } from "./PaymentButton";

export function PaymentForm({ amountCents }: { amountCents: number }) {
  const paymentTheme = flagsmith.getValue("new_payment_ui") ?? "classic";
  const button = PaymentButton({});
  return `<form data-theme="${paymentTheme}"><span>${formatCurrency(amountCents)}</span>${button}</form>`;
}
