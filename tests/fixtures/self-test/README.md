# FlowPin Self-Test Fixtures

This directory contains realistic TypeScript/TSX fixture modules used to test FlowPin's source-code feature-flag scanner and dependency impact analyzer against `waqas60/flowpin`.

## Included Flags
- `show_demo_btn` (`components/DemoButton.tsx`, `dashboard/DashboardHeader.tsx`)
- `new_dashboard` (`dashboard/Dashboard.tsx`, `dashboard/DashboardStats.tsx`)
- `beta_checkout` (`checkout/Checkout.tsx`)
- `new_payment_ui` (`checkout/PaymentForm.tsx`, `checkout/PaymentButton.tsx`)
- `unused_feature` (`unused/UnusedFeature.tsx` — intentionally unmatched in Flagsmith)

## Dependency Graph Highlights
- `Dashboard.tsx` -> `DashboardHeader.tsx`, `DashboardStats.tsx`, `NewChart.tsx`, `DemoButton.tsx`
- `Checkout.tsx` -> `PaymentForm.tsx`, `PaymentButton.tsx`
- `helpers.ts` and `NewChart.tsx` contain zero feature flags.
