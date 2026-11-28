export function formatCurrency(amountCents: number): string {
  return `$${(amountCents / 100).toFixed(2)}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}
