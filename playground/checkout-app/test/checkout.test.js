import test from "node:test";
import assert from "node:assert/strict";
import { renderCheckout } from "../src/checkout.js";
import { getPaymentFlow } from "../src/payment.js";

test("renders legacy checkout branch", () => {
  assert.equal(renderCheckout(), "legacy checkout page");
});

test("uses legacy payment flow", () => {
  assert.equal(getPaymentFlow(), "legacy payment");
});
