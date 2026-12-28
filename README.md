# BloomGuard — Precision Pollination Platform

MVP foundation for the Precision Pollination & Beneficial Insect Bio-Control Store PRD.

See the [project checklist](PROGRESS.md) for the current baseline, evidence and next milestone. Run `npm run progress` to calculate completion from the checklist.

## Stack

- `web/`: Next.js + React responsive storefront and advisory UI
- `server/`: Node.js + Express API with Mongoose/MongoDB integration

## Run locally

Use Node.js 24 LTS to match the regression runners. The API uses Mongoose 9
and the storefront uses Next.js 16. Run `npm ci` at the repository root for a
reproducible installation. Run `npm audit` to review the complete dependency tree.
The checkout job fails when npm reports a high or critical production advisory.

### Regression checks

Run `npm test` for fast catalogue and checkout calculations. GitHub Actions runs these,
the storefront production build, desktop and mobile checkout tests, and the API and
browser integration suites on pull requests, pushes to main and manual runs.
The database job seeds a temporary MongoDB replica set on the runner. It needs no
Atlas credentials. See **Actions → BloomGuard regression** for the results.
GitHub requires `release-gate` from GitHub Actions on `main` through the [main release ruleset](https://github.com/amarnadh-core/BloomGuard/rules/30564768).
Use a feature branch and a pull request. Keep it up to date with `main`. The gate passes only when both `checkout` and `database` succeed. A failure, skipped job or cancellation blocks the gate. Vercel deployment results are separate from this check.

### Browser checkout tests

Run `npm ci` from the repository root on a fresh checkout. On Windows the runner uses Edge if installed at its standard location. Otherwise install Chromium with `npx playwright install chromium`.

Run `npm run test:e2e` for desktop and touch-sized mobile tests. To watch a single run, use `npm run test:e2e -- --project=desktop --headed`. The runner starts a separate Next.js preview on 127.0.0.1:3199 and stops it automatically. Leave that port free.

The browser intercepts API calls with fictional in-memory records. These tests cover checkout screens, request payloads and recovery from a price conflict. Live authentication, stock and database transactions require separate integration checks. Failure screenshots are in the ignored `test-results/` directory.

### Authentication and database integration tests

Run `npm run test:demo` from the repository root for the signed-in desktop and mobile checks. Run `npm run test:demo -- delivery.demo.spec.js` for delivery alone.

The delivery test creates two fictional suppliers, a buyer, a reviewer and two separate orders. It checks that unpaid fulfilment stays blocked. A second fixture starts confirmed and uses a test-only allocator in a MongoDB transaction. Each line needs one batch with sufficient stock beyond the shelf-life cutoff. Earlier eligible expiry dates take priority. The test checks rollback and concurrent retries, tracks both shipments, reviews a report and removes its records. No payment or live allocation endpoint is involved.
It uses the local storefront on port 3199, a local Express instance on 4199, and the
`bloomguard_demo` database. Leave both ports free and run the mocked browser suite separately.
Each desktop and mobile run registers a fictional customer and temporarily lists an offer
under the seeded Canopy Supply supplier. The test raises the price from ₹450 to ₹500,
checks the rejected submission, refreshes the basket and places one unpaid order.
Cleanup removes only this run's fixture records. An interrupted run can leave a
temporary listing or fictional buyer behind. No payment credentials are needed.

Run `npm run test:integration` from the repository root with Atlas access from your machine.
The suite starts a loopback-only Express instance and uses a temporary JWT signing key.
It uses `DEMO_MONGODB_URI` with an explicit `/bloomguard_demo` path if provided.
Otherwise it uses the cluster from `server/.env` (`MONGODB_URI`) and selects `bloomguard_demo` for this process.
The demo database needs the seeded Meadow and Canopy offers for Greenhouse Monitor Kit and MongoDB transaction support.

The suite registers two fictional customers and verifies sign-in, access restrictions,
address and basket persistence, rejected checkout, and a two-supplier unpaid order.
It verifies cleanup using only the generated customer identities. A forced interruption
can leave test rows behind. Keep this command separate from the mocked browser suite.

### Backup and recovery rehearsal

See the [isolated recovery runbook](RECOVERY.md) for prerequisites, test results and remaining production checks. Run `npm run rehearse:recovery` after installing the local tools. The rehearsal creates and removes two temporary MongoDB environments with fictional data and keeps payment on hold.
See [launch checks and rollback instructions](READINESS.md) for the isolated browser rehearsal and outstanding provider checks.

### Local development

Run `npm install`. For a new installation, copy `server/.env.example` to `server/.env`. Set `MONGODB_URI` for your database or leave it empty for in-memory authentication.

Generate a private signing key once per environment with the following command.

```bash
node -e "console.log(require('node:crypto').randomBytes(64).toString('hex'))"
```

Paste the output after `JWT_SECRET=` in the ignored `server/.env` file. Keep the example blank. The API requires at least 32 characters and rejects the old example value. Restarting with a new key signs everyone out.

Start both services with `npm run dev`.

The storefront runs at `http://localhost:3000`; the API runs at `http://localhost:4000`.
Copy `web/.env.example` to `web/.env.local` if the API is not running on port 4000.

## Deploy the demo on Vercel

1. Import the GitHub repository into Vercel twice. Set the API project's Root Directory to `server` and choose Express. Set the storefront project's Root Directory to `web` and choose Next.js. Enable **Include source files outside of the Root Directory** on both projects because they use `shared/catalogue.mjs`. Keep the framework defaults for install, build and output.
2. Create a dedicated Atlas demo project or cluster and a database user with `readWrite` on `bloomguard_demo` only. Use the driver's SRV connection string with `/bloomguard_demo` before any query string. Put that URI and a fresh `JWT_SECRET` in the **API** project's environment variables. Set `WEB_ORIGIN` to the manager-facing storefront HTTPS origin without a trailing slash. Enable Vercel's system environment variables so the API can detect the serverless runtime.
3. Set the storefront project's `NEXT_PUBLIC_API_URL` to the API's stable HTTPS origin without a trailing slash. Set `NEXT_PUBLIC_DEMO_MODE=1` for the demo banner. Deploy or redeploy both projects after configuring these values. Use the same environment scope as the deployments you're sharing. For previews, the API origin used by the browser must be reachable without a separate Vercel login, and its allowed origin must match the storefront preview URL.
4. From a machine in Atlas's access list, set `DEMO_MONGODB_URI` in your shell to the demo URI. From the repository root run `npm run seed:demo --workspace server`. The script only accepts the `bloomguard_demo` database and creates three fictional products, four offers, two suppliers, two Field Notes and a customer account. Find the generated login in the ignored `server/.env.demo` file. Keep it private. Rerunning the seed preserves existing fixture records and stock.
5. Check `/api/v1/health` on the deployed API and then open the storefront. Sign in with the demo account. Compare both offers for **Demo · Greenhouse Monitor Kit**, put items from different suppliers in the basket, add a fictional delivery address, and create an unpaid order. Order History shows the supplier split. Field Finder can demonstrate its no-approved-match result. Seeded records do not include agronomic recommendations.

### Atlas network access

Your laptop's allowed IP does not cover requests from Vercel. If your Vercel plan supports **Static IPs** or **Secure Compute**, enable it on the API project and add its outbound IPs to the Atlas project access list. See [Vercel Static IPs](https://vercel.com/docs/networking/static-ips) and [Atlas network access](https://www.mongodb.com/docs/atlas/security/ip-access-list/).

For a short demo without fixed outbound IPs, MongoDB's Vercel integration uses `0.0.0.0/0`. That permits connection attempts from any IP across the Atlas project. Use this option only in an isolated demo Atlas project with fictional data, a strong database password and a database-scoped user. Keep the rule temporary and remove it after the demo. See [MongoDB's Vercel integration](https://www.mongodb.com/docs/atlas/reference/partner-integrations/vercel/).

Seed the MongoDB catalogue after configuring `server/.env`:

```bash
npm run seed --workspace server
```

## Implemented workflows

- Mobile-responsive landing page and product catalogue for the three MVP categories
- Crop/pest/environment/area advisory flow with a deterministic match and strict `NO_MATCH` fallback
- Product filtering and supplier-offer comparison
- Express health, product, and advisory endpoints
- Separate canonical products and supplier offers, with offer-owned batches
- MongoDB catalogue with supplier approval checks and explicit service-unavailable errors
- Account-owned MongoDB carts with offer quantities and unpaid checkout
- Customer registration/login with signed JWT sessions and backend-enforced role checks

## Customer accounts and carts

Use **Sign in / Register** in the storefront header. Signed-in customers can add products, change quantities, and remove items by decreasing the quantity to zero. Carts are stored in MongoDB and reloaded after sign-in. Signing out clears the displayed cart without deleting the saved cart.

The cart API derives ownership from the authenticated session. It validates offer IDs and integer quantities (0 to 999), minimum order quantities, current supplier eligibility and unexpired stock. Prices come from the selected offer. Quantity zero removes even an inactive/missing offer. Account and cart operations return a service-unavailable response while a configured database is disconnected.

Run `node src/verify-cart.js` from `server/` to verify registration, login, cart ownership, persistence after database reconnect, removal, validation, and admin denial against the configured MongoDB. This creates and removes only its own temporary verification records.

Development uses `web/.next-dev`; production builds use `web/.next`. Restart the development process after changing this configuration.

## Delivery and orders

See [Razorpay test configuration](PAYMENTS.md) for the checkout switch, backend secrets, event delivery and refunds.

After signing in, use **My orders / Addresses** to create, edit or remove delivery addresses and view saved orders. Use **Continue to checkout** in the basket, select a saved address, then **Create unpaid order**.

Orders snapshot the delivery address, selected offer ID, canonical product ID, pack conversion and current offer price (integer paise), group items by supplier ID, and start in `PENDING_PAYMENT`. Creating the order and clearing the cart happen in one MongoDB transaction. An owner-scoped idempotency key protects checkout retries. Address and order access is restricted to the authenticated owner. The history shows the latest 100 orders and each supplier's items and subtotal. Existing historical snapshots are not rewritten by offer migration or price edits.

Checkout rejects unavailable products/offers and insufficient unexpired offer stock, including the offer's `minShelfLifeDays` buffer. Stock is checked at checkout and allocated only on verified capture. Each supplier ships separately. The provisional demo rate is ₹50 per supplier shipment for all accepted addresses, with no free-delivery threshold. Demo tax is 5% on each product line and each shipment fee, rounded half up to the nearest paise before summing. This illustrative rate is for demo use only.

The web app and server share `deliveryPerShipmentPaise` and `demoTaxPercent` in `shared/order-review.mjs`. Rebuild both when changing the rate. Checkout sends the reviewed offer lines (including supplier IDs) plus `deliveryPaise` and `taxPaise`. The server recalculates the charges and rejects stale quotes with HTTP 409 before clearing the cart. New orders and their supplier splits store `subtotalPaise` (products), `deliveryPaise`, `taxPercent`, `deliveryTaxPaise`, `taxPaise` and `totalPaise` (including demo tax). History preserves snapshots, including older records without a delivery charge.

Run `node src/verify-orders.js` from `server/` for the Atlas integration checks. It creates temporary users, products, addresses, carts and orders, then removes only those verification records.

## Admin catalogue and inventory

### Register a new product type and photo

1. Go to **Admin → Product catalogue**. Enter a category name such as **Sticky traps** and choose **Register category**. The server assigns a stable code. The original categories continue to work.
2. Choose **Create product** or **Edit product**. Select the category, enter an output unit and target pests, then choose a JPG or PNG up to 2 MB and describe the photo. Save the product. Edit again to replace or remove the image. A product with linked offers keeps its category.
3. In **Suppliers**, add a category-specific authorisation, review the supporting file and verify the supplier. Registering a category does not approve any product, advisory rule or supplier.
4. In **Offers**, create an active offer with eligible stock. The storefront shows the new category once it has a listed product. The same photo appears in the collection and on the product page.

The API re-encodes images before storage, keeps photo bytes separate from private evidence, and serves the public copy only for a currently listed product. Admins can preview draft photos. Replaced images are removed transactionally. See [follow-ups](FOLLOW_UPS.md) for deferred work.

Register the intended admin account through the storefront, then run from `server/`:

```powershell
npm run admin -- your-registered-email@example.com
```

The command grants the admin role to that existing active account. Sign out and back in, then use **Admin dashboard** or visit `/admin`. No public endpoint grants admin roles.

The dashboard manages canonical product identity, output unit and publication state. **Supplier offers and inventory** (`/admin/offers`) manages supplier, price, pack label, units per pack, MOQ, shelf-life buffer, batches, stock and expiry (UTC). Products/offers are deactivated rather than deleted. Product, offer and batch changes commit with before/after audit entries in one transaction. Version checks reject stale edits; use Reload before retrying. Supplier and product identity cannot be reassigned on an existing offer. Category/output units are protected once dependent offers or active rules exist. Lists show up to 200 products, 500 offers and 100 audit entries.

Run `node src/verify-admin.js` from `server/` to test permissions, product/batch updates, validation, concurrency conflicts and audit behavior with temporary records.

## Supplier review

Open **Suppliers and authorisations** from the admin dashboard (`/admin/suppliers`). Names are immutable and case-insensitively unique. Offers select suppliers by ID. Record each authorisation's title, reference, category, expiry and review decision; admins can attach or replace a private document per authorisation during review.

Verify a supplier only after review. An active offer requires an active canonical product, a nonempty output unit, explicit positive units per pack, `VERIFIED` supplier status and a current `APPROVED` authorisation covering the category. Suspension or document expiry hides that supplier's offers on the next catalogue/advisory request and blocks cart additions and checkout. Other eligible offers for the same product remain available.

Supplier creation and review save audit records in the same transaction; version checks prevent stale reviews. This is an operational review gate, not a determination of legally required licence types. Category-specific statutory document requirements remain subject to legal sign-off.

The admin review queue filters the latest 200 suppliers by name, contact email, reference, category and review status. It flags missing files and expired records, and warns when category coverage ends within 30 days without a later approved renewal. A verified supplier can be cleared for one category while another remains pending.

New approvals require a private PDF, JPEG or PNG. Attach a fresh copy when changing an approved document’s title, category, reference or expiry. A pending document may be saved without evidence. Existing reference-only approvals remain eligible until expiry unless rejected or suspended. The queue flags these records for follow-up. These are demo controls pending legal review.

Run `node src/verify-suppliers.js` from `server/` for supplier permission, category, expiry, suspension, publication and audit tests with temporary records.

## Advisory rules and dosage

In the admin rule list, choose **View approval history** to see the revisions for the same reference, their sources, reviewers, and recorded creation, activation and retirement events. Only admins can request this history. Missing audit records are identified rather than inferred.

Use **Admin → Advisory rules** (`/admin/advisory`) to create a draft for a crop, pest, environment and canonical product. Enter the approved biological output units per square metre, unit name (matching the product), explanation, source and expert reviewer. Pack conversion is taken independently from each supplier offer, not from a rule-level pack size. Compatibility and dosage currently share a versioned record; separate compatibility/reference-data governance remains future work.

Only an admin can activate or retire a rule. Activation records the approving account/time and replaces the active revision for that combination, preserving old revisions and audited changes. Input rates are never seeded as validated agronomic data. The previously hardcoded sample rate has been removed.

Public recommendation requests read active records from MongoDB, match the exact crop/pest/environment (case-insensitive crop and pest), and check product/offer/supplier eligibility. Areas support `sq m`, `acre` and `hectare`; quantities use `max(offer MOQ, ceil(areaSqM * outputUnitsPerSqM / offer unitsPerPack))`. Responses include offer ID, supplier, pack conversion, required packs, MOQ, source, reviewer, revision and calculation. No approved eligible match returns `NO_MATCH`; storage failure returns 503. Approval does not guarantee stock availability; checkout rechecks inventory.

Run `npm run test:advisory` from the repository root with `ADVISORY_TEST_URI` pointing to a disposable local replica set, for example `mongodb://127.0.0.1:27017/bloomguard_verify?replicaSet=rs0&directConnection=true`. The verifier requires the dedicated local database, creates fictional users and revisions, tests replacement and retirement with an eligible supplier, checks public references and admin history, and cleans up its own fixtures.

## Educational content and order overview

Admins can create articles and FAQs at `/admin/content`, save drafts, edit with version checks, and publish/unpublish. Changes and their audit entries share a transaction. Body and source fields render as plain text; HTML is never executed. `/learn` and `GET /api/v1/content` show only published records (latest 100). The admin list shows the latest 200 records. No agronomic content is pre-published.

`/admin/orders` shows the latest 100 orders with delivery details, supplier splits, quantities, status, product subtotals, delivery charges, recorded demo tax and totals. This endpoint is admin-only.

Run `node src/verify-content.js` from `server/` to verify content and order permissions, draft exclusion, publishing/unpublishing, stale-edit handling and audit records with temporary test data.

## Cancellation, tracking and quality reports

Customers can optionally record the arrival condition and number of affected packs per delivered item. The order determines the available conditions and maximum count. These details appear in order history and admin review.

Customers can cancel their own `PENDING_PAYMENT` orders from order history with a reason. All supplier splits become `CANCELLED`; retries return the cancelled record without another audit entry. No stock is restored because unpaid orders do not deduct or reserve stock. Cancelled orders remain in history. Paid-order cancellation remains outside this workflow.

At `/admin/orders`, shipment transitions are `CONFIRMED → PACKED → SHIPPED → DELIVERED`. Every item must already have an allocated batch; pending-payment and cancelled orders are blocked. Shipping requires carrier and tracking number. Shipment timestamps and aggregate order states (including partial shipment) are maintained transactionally with audit records and version checks. Customers see carrier, tracking number, delivery time and allocated batch in history. There is no courier API integration.

Delivered shipments support one quality report per order item with description and an optional evidence reference and one optional file accessible to the reporter and admins. Reports snapshot the actual order batch and category. `ARRIVED_DEAD` is limited to Predator Mites and Trichogramma Cards; `DEFECTIVE_LURE_OR_TRAP` is limited to Pheromone Traps. All categories support transit damage and expired-on-arrival reports. Ownership and delivery status are checked server-side.

Admins review reports at the bottom of `/admin/orders`, progress to `UNDER_REVIEW` or `RESOLVED`, and record notes and an outcome: replacement recommended, refund recommended, or rejected. These are review decisions only; no money is transferred and no replacement order is generated. The demo accepts a new report for 48 hours from each shipment’s recorded delivery time. Existing reports remain reviewable afterwards. Customers see a next step for each outcome. Production reporting limits and compensation policy require approval. Customer history displays the report and review outcome.

Run `node src/verify-operations.js` from `server/` to verify cancellation, permissions, fulfilment gates, tracking, split status aggregation and complaint workflows. Tests create explicitly temporary confirmed/allocated order fixtures; no existing orders are confirmed or changed.

## Migrating existing catalogue data

From `server/`, run `npm run migrate-offers` once after pulling this change (safe to repeat). Each legacy product with a supplier name receives one corresponding offer; legacy stock and expiry dates are copied without resetting stock. Original product records and historical orders are retained. Existing suppliers are reused by exact normalized name; missing profiles are created pending. The migrated offer uses the legacy product ID, allowing old carts to reference it without selecting an arbitrary offer. Repeating migration never overwrites edited offers or stock. Runs are logged in `migrationruns`.

Migrated offers start **inactive**, with **unitsPerPack unset** because the old model did not store a reliable conversion. First set the canonical output unit under `/admin`, then review pack label/units, supplier approval and batch data at `/admin/offers` before activation. Old carts show inactive offers as unavailable but removable. Old product supplier/price/batch fields are retained solely as a migration archive and are no longer used by catalogue, checkout or inventory APIs. The old product-level batch API returns a migration message. Products are not automatically merged by similar names.

`npm run seed` now uses insert-only demo seeding and the same migration, so reseeding does not reset edited stock or activate sample offers. Run `node src/verify-offers.js` from `server/` for multi-supplier comparison, pack-specific dosage, MOQ, supplier gates, cart isolation, order snapshots/totals and repeatable migration checks.

## Product discovery and detail pages

The storefront catalogue supports literal text search across product names, pests, supplier names and pack labels; category, supplier, pest, minimum/maximum pack price and in-stock filters; and sorting by name or lowest matching offer price. Filters compose on the same offer, so supplier and price constraints cannot match two different offers accidentally. In-stock means stock meets that offer's MOQ after expiry/shelf-life exclusion. Filtered catalogue cards show only matching offers. Clear filters restores the complete published catalogue; Refresh catalogue reloads server data. Load failures and empty results have visible messages.

Click a product title or **View details and compare all offers** to open `/products/[id]`. The detail page shows all currently published eligible offers, pack size/price/MOQ/stock comparison, and batch codes/expiry dates. Customers can sign in there, set the exact cart quantity for a selected offer, inspect basket totals and continue to checkout. The page links back to the storefront for basket editing. Expired/suspended/inactive offers are never made visible by a direct product URL; products with no eligible offers return 404.

`GET /api/v1/products` supports `q`, `category`, `supplier` (supplier ID), `pest`, `minPrice`, `maxPrice`, `inStock=true|false`, and `sort=name|price-asc|price-desc`. Prices refer to sale packs, which can contain different quantities. Sorting compares the lowest matching offer price per product. UI and API share filter logic in `shared/catalogue.mjs`. Invalid filters return 400.

Run `node src/verify-catalogue.mjs` from `server/` for filter boundary checks without MongoDB. `node src/verify-offers.js` also verifies API filter combinations and public detail visibility against Atlas.

[Razorpay test checkout](PAYMENTS.md) is opt-in. Without configuration new orders stay unpaid. Test capture assigns eligible batches and enables fulfilment. Live charging is disabled.
