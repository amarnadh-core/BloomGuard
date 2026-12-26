# E03 launch evidence · 2026-12-26

## Recovery

[Recovery runbook](RECOVERY.md). Repeat after extracting the shared local database helper passed in 2.67 seconds through API verification. All 14 collections, 21 documents and 27 indexes matched. The owner confirmed Free tier with backups inactive and waived hosted recovery for this temporary demo. Verify backup coverage and restore timing on the final database before launch.

## Live demo

GitHub recorded successful release and both Vercel checks on 337d172. The storefront and API health returned 200. A customer could load a product photo and My orders. Admin health returned 401 anonymously, 403 for a customer and 200 for an admin. The admin could open the dashboard and supplier queue and read orders and rules. These were read-only demo checks. No live rollback took place.

The homepage returned 200. Its nine scripts included the expected API address. A scan found no MongoDB URI prefix or JWT_SECRET or MONGODB_URI names in those scripts. Both orders preflight requests returned 204 with the storefront as the allowed origin, including the request from an unrelated origin. Only the storefront matched. Private Vercel settings still need owner review.

## Access review and launch blockers

- Owner retained the new backend connection to `bloomguard_demo`. After redeployment six storefront cards appeared, a photo loaded, customer order history and admin orders and rules returned 200, and the supplier queue rendered. The API health response allowed the deployed frontend origin. Writes and the assigned database role remain unverified.
- The local account reporting atlasAdmin was separate from the previous Vercel account. The previous deployment's privileges are unknown. Confirm the new app account has readWrite only on bloomguard_demo. Review local access to precision_pollination separately, rotate exposed credentials and check Atlas network access and membership.
- Two demo admins were active. Confirm ownership, rotate the shared demo login and isolate demo accounts from production. Verify both Vercel projects' members, environment scopes and origins. Rotate shared secrets and plan for fresh sign-ins when changing the signing key.
- GitHub showed one repository administrator, a required release-gate check, read-only default workflow permissions and no repository Actions secrets, variables, environments, deploy keys or webhooks. Only example environment files appeared in the environment path review. Team-level access and provider secrets still require owner review.
- Alert delivery is on hold by owner request. Record acknowledgement and recovery when resumed.

## Rollback rehearsal

Passed 337d172 → 5016ecf → 337d172 on one disposable database. Each release passed customer and admin sign-in, unpaid order visibility, photo and private file checks and duplicate order retry. Approval history disappeared on rollback and returned on roll-forward. Temporary builds and database were removed. This covers this compatible release pair only.

Run `npm run rehearse:rollback` with the [local MongoDB prerequisites](RECOVERY.md), installed workspace dependencies, Edge and free loopback ports 3281 and 4281. Use trusted Git history with origin/main and the parent of the approval history feature. The script requires matching dependency manifests and builds both snapshots with installed packages.

For a hosted rehearsal record both known-good deployment IDs and check database compatibility first. Pause writes if needed. Restore the compatible web build then API, verify both roles and file access, then return the API and web to the approved release. Stop on incompatible data and follow the recovery runbook before resuming writes.
