# BloomGuard project checklist

Baseline v1 uses the workflows documented in [README](README.md) and the agreed backlog through `fab01f7`. The original PRD was unavailable for this review. This is a working scope for the project, subject to reconciliation with that document.

Run `npm run progress` for current totals. Each ID counts once, regardless of effort. Active scope excludes held items. Full scope includes them. These percentages measure completed milestones, not time remaining or readiness to launch.

## Next milestone

**E03 production readiness.** Demo backup exception recorded. [Provider checks](READINESS.md) are paused. Razorpay Test Mode checkout and refund passed. See [test results](PAYMENTS.md). The test alert remains on hold. F06 document rules are implemented. Legal sign-off is on hold. Keep [special cases](FOLLOW_UPS.md) separate.

## Implemented workflows

The evidence column identifies where to check the implementation. Existing verification scripts are references, not a claim that every script ran at baseline.

### Customer experience

- [x] C01 Customers can register, sign in and access their own records. Suspended accounts are denied. Evidence — `server/src/demo.integration.mjs`.
- [x] C02 Customers can filter published products and compare eligible supplier offers on a detail page. Evidence — `server/src/verify-catalogue.mjs` and `server/src/verify-offers.js`.
- [x] C03 Signed-in carts persist quantity changes and enforce order limits. Evidence — `server/src/verify-cart.js`.
- [x] C04 Customers can manage delivery addresses and retain the original delivery details on an order. Evidence — `server/src/verify-orders.js`.
- [x] C05 Checkout handles price and availability changes, splits unpaid orders by supplier and prevents duplicates on retry. Evidence — `tests/checkout.spec.js` and `server/src/demo.integration.mjs`.
- [x] C06 Customers can view order history and cancel their own unpaid orders with a reason. Evidence — `server/src/verify-operations.js`.

### Administration and product guidance

- [x] A01 Admins can manage product publication, supplier offers, inventory batches and expiry checks. Evidence — `server/src/verify-admin.js` and `server/src/verify-offers.js`.
- [x] A02 Supplier review controls offer eligibility by category, approval and expiry. Evidence — `server/src/verify-suppliers.js`.
- [x] A03 Admins can save and replace private supplier documents. Customers cannot retrieve them. Evidence — `80d18a6` and `server/src/demo.integration.mjs`.
- [x] A04 Admins can publish advisory rules and customers can request matching recommendations or see a no-match result. Evidence — `server/src/verify-advisory.js`.
- [x] A05 Admins can publish articles and FAQs while drafts stay private. Evidence — `server/src/verify-content.js`.

### Delivery and reporting

- [x] D01 Admins can progress an already confirmed, batch-assigned shipment through packing, tracking and delivery. Evidence — `server/src/verify-operations.js`. New unpaid orders stop before this step.
- [x] D02 Customers can report a delivered item with private evidence, optional category-specific condition and validated pack count. Admins can review it and customers can see the outcome. Evidence — `80d18a6`, `fab01f7`, `tests/quality.test.mjs` and `server/src/demo.integration.mjs`.

### Engineering

- [x] E01 Automated checks cover builds, production dependency advisories, unit checks, database writes and browser checkout. Evidence — `.github/workflows/regression.yml` and `35854fe`.
- [x] E02 Release checks — GitHub requires the GitHub Actions `release-gate` on `main`, with no bypass actors. The check requires successful checkout and database jobs.
  - [Main regression](https://github.com/amarnadh-core/BloomGuard/actions/runs/51965655529) passed. [Test PR #1](https://github.com/amarnadh-core/BloomGuard/pull/1) was ready and conflict-free. The [deliberate regression](https://github.com/amarnadh-core/BloomGuard/actions/runs/51965959028) failed checkout, passed database and failed the required gate. GitHub returned `mergeable_state: blocked`. Closed unmerged and removed the fixture branch. [Ruleset](https://github.com/amarnadh-core/BloomGuard/rules/30564768).

### Demo fulfilment

- [x] F01 Demo batch allocation — assign eligible stock to a fictional order, enforce expiry and available quantity, prevent duplicate allocation on retry and verify that real unpaid orders remain blocked. Evidence — `tests/delivery.demo.spec.js` and `tests/demo-allocation.mjs` on desktop and mobile.
- [x] F02 Demo delivery walkthrough — exercise two supplier shipments independently through tracking and delivery, submit a quality report, verify the review from both accounts and clean up fixtures in an automated browser check. Evidence — `tests/delivery.demo.spec.js` and `tests/demo-allocation.mjs` on desktop and mobile.


- [x] F03 Shipping — demo approved. Charge once per supplier shipment at ₹50. Delivery-partner pricing is deferred.

  - Evidence — `tests/order-review.test.mjs`, `tests/checkout.spec.js`, `tests/checkout.demo.spec.js` and `server/src/demo.integration.mjs`. The browser checks include history, price changes and legacy orders.


- [x] F04 Tax — illustrative 5% per product line and shipment fee, rounded half up in paise. Saved totals and refreshed checkout verified in `tests/order-review.test.mjs`, `tests/checkout.demo.spec.js` and `server/src/demo.integration.mjs`.
- [x] F05 Claims — demo reports close 48 hours after each shipment arrives. Customers see the decision and next step. Evidence — `tests/quality.test.mjs`, `tests/delivery.demo.spec.js` and `server/src/demo.integration.mjs`.

Production follow-up for F03–F05 includes delivery-partner rates, approved tax treatment, and final claim rules and outcomes.

### Catalogue expansion

- [x] A06 Register product categories in admin and use them for supplier approvals, supplier review, storefront search and filtering. Evidence — `tests/product-library.spec.js`, `tests/checkout.spec.js` and `server/src/demo.integration.mjs`.
- [x] A07 Upload, describe, replace and remove a product photo. Display it on the product card and detail page, with a fallback for products without photos. Evidence — `tests/product-library.spec.js`, `tests/checkout.spec.js` and `server/src/demo.integration.mjs`.
  - Live demo checked — an authenticated customer filtered Inspection Tools and opened [Folding Hand Lens (Demo)](https://bloom-guard-web.vercel.app/products/6b2faf569c6c67934a12f02e). The card and detail page loaded the same photo. Demo offer ₹249, 15 packs at publication. Photo by Simon Speed, [CC0 via Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MagnifyerPartOpen.JPG).

### Advisory governance

- [x] F07 Advisory governance — record sources and approval history for compatibility and reference changes, and verify retired entries are excluded.
  - Passed in a disposable local replica set and signed-in Edge session. The second draft preserved the active record. Activation replaced it, and final retirement removed the public reference and match with an eligible supplier. Both sources and six dated events stayed visible to the admin. Customer history access returned 403. Evidence — `server/src/verify-advisory.js` and `npm run test:advisory`.

## Open work
- [ ] F06 Supplier compliance — obtain category-specific legal sign-off, enforce required document types and test missing and expired documents.
  - Demo update — admin review queue with supplier and reference search, category coverage, missing evidence, expiry alerts and supporting-file checks. Existing approvals are preserved until renewal. Evidence — `tests/supplier-review.test.mjs`, `tests/supplier-review.spec.js`, `server/src/demo.integration.mjs`. Legal sign-off remains on hold.
  - [x] Admins can set required document titles per category under Suppliers → Document requirements. Approval and renewal require a current approved file for every listed type. Existing approvals retain their terms until renewal. Verified with isolated API fixtures and desktop and mobile browser checks.
  - [ ] Legal sign-off on category requirements. On hold by owner request.
- [ ] E03 Production readiness — record access and secret reviews, recovery from backup, alert delivery, rollback rehearsal and signed-in smoke checks for both deployments.
  - [x] Local recovery rehearsal — two runs passed. [Runbook and evidence](RECOVERY.md). The second restore matched 14 collections, 21 documents and 27 indexes. Signed-in API checks passed in 2.47 seconds from recovery start. Damaged archive rejected. No gateway or production data used.
  - [x] Demo only — owner confirmed Free tier with backups inactive. Skip a hosted restore on this temporary database.
  - [ ] Before launch, verify [backup and restore](RECOVERY.md) on the final database against agreed recovery targets.
  - [x] Keep the new backend connection to `bloomguard_demo`. Storefront, customer orders and admin checks passed after redeployment.
  - [x] Verified the live frontend API address and browser origin settings.
  - [ ] Finish [access review](READINESS.md). Confirm the app role, local credential rotation and provider settings.
  - [ ] Test alert delivery and acknowledgement. On hold until the owner resumes testing.
  - [x] Signed-in customer and admin checks passed against the demo frontend and API. See [live evidence](READINESS.md).
  - [x] [Isolated rollback and roll-forward](READINESS.md) passed with both roles and the same fictional orders.

## Razorpay Test Mode verified

Owner resumed payment development. [Razorpay test setup](PAYMENTS.md) is verified on the deployed demo for checkout and full pre-packing refunds. Demo fixtures must never confirm a real payment.

- [x] P01 Gateway checkout — verify success, failure and cancellation in a provider sandbox using the saved order total.
  - [x] Vercel demo · 2026-12-29. Saved ₹313.95 (31,395 paise). Razorpay Test Mode decline left stock at 15. Retrying the same gateway order succeeded. A separate dismissal preserved the unpaid order until the buyer cancelled it. No charge or allocation on that order.
  - [x] Saved order amount, hosted checkout handoff, dismissal and retry passed with local doubles on desktop and mobile.
- [x] P02 Payment confirmation — verify signed notifications, reject invalid events and handle retries without duplicate stock allocation or dispatch.
  - [x] Signed FAILED and CAPTURED webhooks reached the demo. Browser verification returned 200. Invalid signature returned 400. Stock moved 15 → 14 once, then stayed at 14 after refresh. Replayed events and concurrent callback handling passed in the isolated simulator.
  - [x] Local simulator covered signatures, retries, webhook and callback races, stock allocation and late capture. Signed events verified on the deployed demo.
- [ ] P03 Financial aftercare — approve paid cancellation and refund rules, reconcile test transactions and verify customer and admin histories.
  - [x] Admin requested a full pre-packing test refund. Razorpay issued a refund ID and the signed REFUNDED webhook completed cancellation. Buyer and admin histories matched the payment and refund references, ₹313.95 total and ₹313.95 refunded. Stock returned to 15 and stayed there after reconciliation. Dispatch stayed blocked.
  - [ ] Paid cancellation and full refund policy approval remains open. Only test-mode funds were used.
  - [x] Implemented test-mode full refunds before packing, payment timelines and status refresh. Final business policy remains open.

## Update rules

1. Update this file in the same change as each milestone. Check a row only when its acceptance criteria pass and add the test, commit or review record. Keep partial work unchecked and record the gap.
2. Reopen a failed milestone using its existing ID. Keep the original ID when improving an existing feature. Record proposed scope separately until agreed.
3. Run `npm run progress` and append a dated entry when a count, hold or scope changes. Include both totals, the IDs changed and the reason. Record a new baseline version when scope changes. Preserve earlier entries.
4. Report the result with the next open ID. Keep production gates visible even when the count is high.

## Progress history

| Baseline | Change | Active | Full | Held |
| --- | --- | --- | --- | --- |
| v1 · fab01f7 | Initial inventory through browser-tested quality reports | 14/23 (60.9%) | 14/26 (53.8%) | P01–P03 |
| v1 · delivery walkthrough | F01 and F02 passed with isolated fixtures, concurrent retries and two browser sizes | 16/23 (69.6%) | 16/26 (61.5%) | P01–P03 |
| v1 · shipping | F03 accepted for demo, partner pricing deferred | 17/23 (73.9%) | 17/26 (65.4%) | P01–P03 |
| v1 · demo tax and claims | F04 and F05 passed for demo use | 19/23 (82.6%) | 19/26 (73.1%) | P01–P03 |
| v2 · 2026-12-26 | Owner added A06 and A07 to the baseline. Both passed locally. Additional scenarios tracked separately. | 21/25 (84.0%) | 21/28 (75.0%) | P01–P03 |
| v2 · 2026-12-26 | F07 replacement, retirement and audit walkthrough passed. E02 started. | 22/25 (88.0%) | 22/28 (78.6%) | P01–P03 |
| v2 · 2026-12-26 | E02 required check enforced on main. GitHub blocked PR #1. | 23/25 (92.0%) | 23/28 (82.1%) | P01–P03 |
| v2 · 2026-12-26 | E03 recovery, isolated rollback and live signed-in checks passed. Production evidence still open. | 23/25 (92.0%) | 23/28 (82.1%) | P01–P03 |
| v2 · 2026-12-28 | P01–P03 resumed at owner request. Local Razorpay simulation passed. Provider sandbox and refund policy pending. | 23/28 (82.1%) | 23/28 (82.1%) | None |
| v2 · 2026-12-29 | P01 and P02 passed with Razorpay Test Mode on Vercel. P03 test refund and histories passed. Policy approval remains open. | 25/28 (89.3%) | 25/28 (89.3%) | None |
