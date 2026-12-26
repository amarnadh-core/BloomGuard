# E03 launch evidence · 2026-12-26

## Recovery

[Recovery runbook](RECOVERY.md). Repeat after extracting the shared local database helper passed in 2.67 seconds through API verification. All 14 collections, 21 documents and 27 indexes matched. Atlas policy, snapshot recovery, acceptable data loss and recovery time still need owner confirmation.

## Live demo

GitHub recorded successful release and both Vercel checks on 337d172. The storefront and API health returned 200. A customer could load a product photo and My orders. Admin health returned 401 anonymously, 403 for a customer and 200 for an admin. The admin could open the dashboard and supplier queue and read orders and rules. These were read-only demo checks. No live rollback took place.

## Access review and launch blockers

- The local demo connection reported atlasAdmin. Issue a dedicated database-scoped application account, test it, switch consumers and retire the exposed credential. Confirm the actual Vercel account separately. Review Atlas network access, project members and backups.
- Two demo admins were active. Confirm ownership, rotate the shared demo login and isolate demo accounts from production. Verify both Vercel projects' members, environment scopes and origins. Rotate shared secrets and plan for fresh sign-ins when changing the signing key.
- GitHub showed one repository administrator, a required release-gate check, read-only default workflow permissions and no repository Actions secrets, variables, environments, deploy keys or webhooks. Only example environment files appeared in the environment path review. Team-level access and provider secrets still require owner review.
- Send a labelled test through an approved alert channel and record the responder's acknowledgement and recovery notice. Delivery is unverified.

## Rollback rehearsal

Passed 337d172 → 5016ecf → 337d172 on one disposable database. Each release passed customer and admin sign-in, unpaid order visibility, photo and private file checks and duplicate order retry. Approval history disappeared on rollback and returned on roll-forward. Temporary builds and database were removed. This covers this compatible release pair only.

Run `npm run rehearse:rollback` with the [local MongoDB prerequisites](RECOVERY.md), installed workspace dependencies, Edge and free loopback ports 3281 and 4281. Use trusted Git history with origin/main and the parent of the approval history feature. The script requires matching dependency manifests and builds both snapshots with installed packages.

For a hosted rehearsal record both known-good deployment IDs and check database compatibility first. Pause writes if needed. Restore the compatible web build then API, verify both roles and file access, then return the API and web to the approved release. Stop on incompatible data and follow the recovery runbook before resuming writes.
