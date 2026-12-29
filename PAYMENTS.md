# Razorpay test checkout

The API defaults to unpaid orders. The optional checkout accepts only Razorpay test credentials. It uses the order’s saved INR total in paise across all suppliers. A test capture changes inventory and can enable dispatch in this database. Point the backend at an isolated test database with fictional orders and suppliers.

## Backend setup

In the backend project's Vercel environment variables, or privately in server/.env for local development, add the following values. Keep these out of source control and chat. Do not use a NEXT_PUBLIC_ prefix. Use the same test account for checkout, status checks and refunds.

| Variable | Value |
| --- | --- |
| RAZORPAY_MODE | test to enable, off to disable |
| RAZORPAY_KEY_ID | Key ID from the Razorpay Dashboard in Test Mode, beginning with rzp_test_ |
| RAZORPAY_KEY_SECRET | The corresponding test Key Secret |
| RAZORPAY_WEBHOOK_SECRET | A separate strong random value shared with the Test Mode webhook |

1. Enable automatic payment capture in Razorpay Test Mode. The app waits for a captured payment. An authorisation by itself cannot release a shipment.
2. Configure a Test Mode webhook at the public HTTPS backend origin plus `/api/v1/payments/razorpay/webhook`. Use the exact same webhook secret in the backend. Keep the original JSON body intact through any proxy. The endpoint needs public access for Razorpay. Signature verification controls access.
3. Select payment.captured, order.paid, payment.failed, payment.authorized, refund.created, refund.processed and refund.failed. Use payment.refunded if available. Select only the supported event names in your dashboard.
4. Save the variables, redeploy the backend, and open a fresh order history on the matching frontend. A test payment button should appear on eligible unpaid orders. The browser gets the public key ID at checkout. The API key secret and webhook secret stay server-side.
5. Keep the backend and keys available until all pending test payments and refunds have settled. The demo's illustrative delivery and tax settings, access controls, refund policy and live readiness review must be resolved before enabling real payments. Live keys are rejected by this build.

## Operator walkthrough

- **Buyer** — save one order from the basket, then select Pay in order history. Closing Checkout keeps the saved order. After a failed attempt, use the same order to retry. If the connection drops, use Check payment status before another attempt.
- **Confirmation** — the API checks the checkout signature with the stored gateway order ID and checks the payment with Razorpay. Signed webhook deliveries independently fetch the current provider state. Confirmation, supplier splits and earliest-expiring eligible stock update together. Duplicate confirmation does not allocate twice. No stock is held while the buyer decides. A late capture after cancellation or loss of eligibility requires admin refund review.
- **Admin** — open /admin/orders, inspect payment history and use Check payment status to reconcile a missed callback. Full test refunds are available before any supplier packs the order or after a late capture. Enter a reason, confirm the full amount and compare the payment and refund IDs with the dashboard. A pending refund blocks dispatch. If a request times out, reconcile first. The retry uses the original key. A confirmed full pre-packing refund cancels the order and restores matching batches once. Review missing or renamed batches manually. External partial refunds require review.
## Live demo evidence · 2026-12-29

The Vercel demo used a fictional buyer, a single sample pack and the Razorpay Test Mode mock bank. The saved order and Razorpay order both showed ₹313.95. The first failed attempt and the successful retry used the same gateway order. The backend recorded FAILED and CAPTURED from signed webhooks, and checkout verification returned HTTP 200. An intentionally invalid signature returned HTTP 400. Available quantity moved from 15 to 14 only once.

The admin requested a full test refund before packing. After Razorpay accepted the request, the signed refund webhook completed it without manual intervention. Customer and admin histories agreed on both references and the amount. The shipment and order were cancelled. Inventory returned to 15 and remained there after status refresh. A separate dismissal restored the order dialog and allowed unpaid cancellation. No real funds were used.

The duplicate delivery race was simulated locally. No provider dashboard replay was requested. Business approval for paid cancellations, live funds, partial claims and post-shipment returns is separate.

## Local evidence

Use the [isolated recovery prerequisites](RECOVERY.md) for the local MongoDB binary and mongodb-memory-server-core. Run `npm run test:payments` with NODE_PATH and MONGOMS_SYSTEM_BINARY configured. The runner creates a new disposable replica set, uses synthetic accounts, and intercepts provider requests in the test process. It accepts no database URL from the caller. The browser checkout double is in tests/checkout.spec.js.

Provider references — [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), [orders](https://razorpay.com/docs/api/orders/create/), [webhook validation](https://razorpay.com/docs/webhooks/validate-test/), [normal refunds and retry keys](https://razorpay.com/docs/api/refunds/create-normal/).
