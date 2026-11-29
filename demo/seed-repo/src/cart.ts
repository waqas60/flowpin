declare function hasFeature(name: string): boolean;

export function getCartButtonLabel(itemCount: number): string {
  if (hasFeature("legacy_checkout")) {
    return `Proceed (${itemCount})`;
  }
  return `Continue to Checkout (${itemCount})`;
}
