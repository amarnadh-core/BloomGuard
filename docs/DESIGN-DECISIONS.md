# Frontend design decision record — version 3

The public pages, customer dialogs and six administration sections now share the meadow palette. Product status counts describe the loaded admin catalogue. A product still needs an eligible offer for storefront visibility. The compact mobile navigation exposes all six sections without horizontal scrolling.

The homepage alone activates the illustrated bee and flowers using the live SVG fragment. Pause switches to the static pose. Reduced motion uses that pose by default. The browser review covered moving and still artwork, account access, public pages and signed-out admin screens. Authenticated dashboard counts and order workflows still need a signed-in review.

## Version 2

The storefront now uses an illustrated meadow poster. The first version felt too minimal to the project owner. The bee, cut-paper flowers and bold two-line headline give the homepage a recognizable silhouette. The same illustration returns in Field Notes. The catalogue uses smaller category symbols so the artwork leaves room for pack and price comparisons.

The homepage overrides in `web/app/meadow.css` pair forest green and rust with a butter-yellow background. The local `web/public/meadow.svg` has a single brief entrance for the bee when motion is allowed. Browser review covered narrow phone, 390px and 1280px layouts. The following version 1 review records the original baseline, including its earlier colour and bundle measurements.

## Version 1 baseline

Decision owner: platform maintainers. Implementation: the editable Next.js source in `web/app`. Payment integration remains on hold.

## Brief and evidence

Outcome: a grower can discover biological-control products, compare supplier packs without confusing pack price with unit quantity, and find approved advisory information. Administrators need a readable workspace for product, supplier, offer and order operations.

The user requested a lightweight but visually rich redesign and supplied the Design Decision Playbook as the governing framework. Evidence is the existing implementation, available catalogue data and browser inspection; no grower interviews or research results are claimed. Small screens and intermittent connectivity are design assumptions, not established audience research. English and Indian rupee presentation follow the current platform. Other languages need their own content and font checks.

The consequential failure is a mistaken purchase quantity or an unsupported recommendation. Keep pack size, supplier, minimum order, availability and advisory provenance visible. Do not invent testimonials, efficacy statistics, product photographs or urgency. Illustrations are symbolic, not species identification or product packaging.

## Alternatives and selection

| Option | Same core content and constraints | Tradeoff |
| --- | --- | --- |
| A: editorial botanical storefront | Cream surfaces, forest accents, restrained serif headings, original botanical SVG, spacious product comparisons | More scrolling, but a welcoming entry and clearer separation of decision stages |
| B: compact technical catalogue | Dense filters, uniform sans-serif type, minimal illustration and maximum products above the fold | Faster for frequent expert buyers, but less help for newcomers understanding unfamiliar biological products |

Both options were evaluated conceptually; B was not built as a separate tested prototype. Choose A for the storefront and the denser organization of B for administration. Reconsider if real buyers consistently bypass the introduction or struggle to reach products.

Primary philosophy: information design, because correct comparison and quantities govern the purchase. Supports: modular design for reusable components, and expressive design for a recognizable botanical identity. Decoration stays subordinate to product information and controls.

## Implementable direction

Use forest `#233b2b` for text and primary actions, cream `#f6f5ed` for the canvas, paper `#fffef8` for cards, sage `#e5e9dc` for supporting surfaces, and muted gold `#e8c558` sparingly. Tokens live in `globals.css`. Muted text is `#586451`, input boundaries `#7a876d`, and keyboard focus `#8b5c16`.

Segoe UI with Arial fallback carries interface text; Georgia with a serif fallback supplies editorial accents; Courier New is reserved for short decorative labels. Product facts and form content use readable sans-serif text. Decorative metadata is intentionally smaller and carries no unique purchasing information. Long product names wrap.

The home page moves through introduction, operating principles, catalogue, advisory and learning. At narrow widths, cards stack, categories form a two-column group and secondary filters expand on demand. Supplier comparison retains a horizontally scrollable, keyboard-focusable table because exact cross-column comparison is genuinely two-dimensional. Admin navigation becomes a scrollable row on small screens.

`Brand` and `Botanical` provide original inline SVG. Category artwork is decorative and hidden from assistive technology; product names and categories remain text. No stock-image licences, remote image requests or web-font downloads are introduced.

`AppFrame` owns shared public and administrative navigation. `Catalogue` owns filter controls, results and reusable product cards. `Dialog` is the common native modal used by account, basket and address/order panels; it provides Escape dismissal and restores focus on removal. Keep irreversible or consequential actions explicitly labelled, including “Create unpaid order”.

Motion consists of a brief leaf entrance, one-time section reveals, short drawer entrances and hover feedback. Content remains visible without animation. CSS and the reveal observer respect reduced-motion preferences. There is no autoplay video, carousel, continuous animation or motion dependency. The official [Motion](https://motion.dev/docs/quick-start) and [Anime.js](https://animejs.com/documentation/) resources were reviewed; the implemented effects did not justify an additional library.

## Verification record

“Pass” below refers only to the specified inspection, not full accessibility certification or a production readiness claim. Untested portions remain explicit.

| Playbook check | Result and evidence |
| --- | --- |
| U1 first impression | Pass: inspected desktop and 320px screenshots. Headline and catalogue action lead; botanical art supports them. Real-user recognition remains untested. |
| U2 message | Pass for inspected sample: live product name, ₹500 pack price, 5 traps per pack, supplier and stock remain data-driven. No fabricated metrics. Accuracy of future administrator content remains their responsibility. |
| U3 sequence | Pass by DOM inspection: discovery, comparison, advisory and learning read in that order; labels remain associated with values. |
| U4 language | Pass by editorial review: concrete catalogue and advisory actions; table expands “MOQ” to “Minimum packs”; unpaid order terms remain explicit. Grower comprehension untested. |
| U5 layout | Pass for inspected 320px and 1280px storefront, sparse one-product results, empty search and product detail. Authenticated dense data and unusually long supplier names need further testing. |
| U6 type | Pass for inspected English, rupee glyphs, numerals and long demo product name. Other scripts and 200% text enlargement untested. |
| U7 perception | Partial: token contrast measured below; stock states use words as well as colour. Glare, reduced-colour display and every interaction-state combination untested. |
| U8 imagery | Pass: original decorative SVG, no third-party product image claims, decorative alternative handling. |
| U9 agency | Pass by source inspection: no urgency or fictitious proof; pack comparison, filter reset, close controls and unpaid checkout wording remain. Authenticated checkout was not submitted during this visual review. |
| U10 handoff | Pass: editable source, this record, successful production build and actual browser preview. |
| W1 structure | Partial: landmarks, labels, heading order, dialog focus entry, forward Tab, Escape and focus restoration inspected. No screen-reader audit or complete keyboard traversal. |
| W2 contrast | Pass for measured token pairs; complete rendered-state audit untested. See ratios below. |
| W3 adaptation | Pass for storefront and product detail at 320px without page-level horizontal overflow, plus 1280px storefront. Comparison table scroll is intentional. Full target-spacing and 200% resize audit untested. |
| W4 states | Pass for observed live catalogue, search-empty result, reset, mobile filters, product loading/loaded, modal open/close, empty basket, advisory no-match response and unauthenticated admin error. Slow/offline, expired authenticated sessions, submission concurrency and populated admin workflows untested in this pass. |
| W5 forms | Partial: persistent labels, native inputs, password autocomplete and existing validation preserved. Actual login, autofill, registration, address editing and order submission not exercised during this visual pass. |
| W6 delivery | Pass for build and dependency inspection. Reduced-motion implementation checked in source; OS preference behavior, real devices and field LCP/INP/CLS remain untested. |
| D1 provenance | Partial: live API values, supplier details, batch UTC dates and advisory source/revision output preserved. This is a visual pass, not a scientific or legal validation of stored records. |
| D2 encoding | Pass: exact pack comparison uses a captioned table, not a chart with misleading magnitude encoding. |
| D3 interpretation | Pass for inspected catalogue: missing matches produce an explicit empty state; price labels distinguish packs from units. |
| D4 access | Partial: data is available as semantic text/table and controls have names. Nonvisual usability remains untested. |
| S1 journey | Reviewed: discover → compare → sign in → basket → address/review → unpaid order → supplier shipment/history → quality report. Grower owns product choice, admin owns supplier/content/inventory decisions, API owns validation and persistence. Authentication, missing approved rules and insufficient stock are failure signals. Payment is the intentionally deferred dependency. |
| S2 handoff | Reviewed: unpaid orders preserve supplier splits and show payment pending; no unverified delivery deadline is introduced. Operational handoff test untested. |
| S3 continuity | Untested in this pass: existing server cart/session/order persistence preserved, but interrupted cross-device journeys were not replayed. |
| S4 downstream | Partial: shared artwork/styles and zero added dependencies limit maintenance. Demand spikes, staff load and queue capacity untested. |
| M1 inventory | Pass: shared frame, brand, category artwork, catalogue cards and modal replace repeated visual patterns. |
| M2 tokens | Pass for documented palette, type roles, focus and motion; no dark theme is specified. |
| M3 contracts | Pass for documented component purposes, anatomy, responsive behavior and states above. Avoid using illustrations as product evidence and a modal for long primary navigation. |
| M4 maintenance | Partial: maintainers own this v1, with public/admin context checks performed. Future changes should review both contexts; no Git commit was made because this directory currently has no Git repository. |

Physical production/print checks are not applicable. AI interaction checks are not applicable to this deterministic approved-rule advisory. Participatory validation is untested; do not substitute this inspection for grower involvement. Brand export/print and trademark clearance are outside this frontend task.

### Measured contrast and build

Calculated using relative luminance from the source colours:

| Pair | Ratio |
| --- | --- |
| Ink on cream | 11.09:1 |
| Muted text on cream | 5.72:1 |
| Input boundary on paper | 3.77:1 |
| Input boundary on cream | 3.48:1 |
| Focus on cream | 5.28:1 |
| Hero serif accent on cream | 4.72:1 |

Next.js production build passed. The existing `node server/src/verify-catalogue.mjs` checks passed for combined filters, stock versus minimum quantities, price boundaries, sorting, invalid input and non-mutation. The home route reports approximately 115 kB first-load JavaScript, with 102 kB shared by all routes. These are build estimates, not field performance measurements. No package was added for this redesign. Existing backend and payment logic were not modified.

### Refinements made from inspection

At 320px, intrinsic sizing in the botanical panel and advisory grid initially caused overflow. `minmax(0, …)`, explicit child sizing and a mobile illustration ratio fixed it. Important product facts and advisory labels were enlarged, control borders darkened and the comparison container made keyboard-focusable. Browser inspection also caught a header button rule overriding the account submit button; scoping it to direct header children restores the primary action.

## Next real test

Ask representative growers, on their own phones, to find a product for a named pest, compare two offers with different pack sizes, explain the minimum quantity and create an unpaid order in a test environment. Observe without prompting. Record wrong pack/quantity choices, time to find the catalogue, misunderstanding of authorisation and whether they can explain the advisory source. Any mistaken price/unit interpretation requires a revision before release. Also run screen-reader, 200% text-resize, reduced-motion device and field-performance checks. These are validation follow-ups, not claimed completed research.
