# E03 · Backup and recovery rehearsal

## Result — 2026-12-26

Two independent rehearsals passed locally. The second run used MongoDB 8.0.12, Database Tools 100.20.1 and a new single-node replica set for each phase. The source was offline before restoration started. No live cluster, Atlas snapshot, customer data, deployment, payment service or production credentials were needed.

| Latest rehearsal | Evidence |
| --- | --- |
| Snapshot | 15:25:15.639 UTC, application writes stopped |
| Compressed logical backup | 3,730 bytes in 0.12 s |
| Restore into empty replacement | 0.95 s import, including indexes |
| Recovery through API verification | 2.47 s, including replacement startup, checksum, restore, comparison, login and read/write checks |
| Catalogue and records | 14 collections, 21 documents and 27 indexes matched before the application reconnected |
| Integrity | SHA-256 matched the original archive. A deliberately damaged copy was rejected before import. |
| Recovery point | All snapshot records matched. A marker added after the dump was absent. |
| Cleanup | Both local servers stopped and the temporary archives were removed. |

The fixture fits in memory. These timings measure a small local rehearsal. They do not establish production recovery time, backup frequency, retention, encryption, or point-in-time recovery.

## Repeat locally

Run on a trusted development machine with Node 24, installed workspace dependencies, a local MongoDB server executable (`mongod`) and MongoDB Database Tools (`mongodump` and `mongorestore` on PATH). No running service is required. Run from the repository root. Use an isolated shell without production credentials.

The test uses the MongoDB server executable to start two successive disposable replica sets. The launcher is installed separately to keep it out of the storefront, API deployment and lockfile. To use a system installation on PowerShell:

```powershell
$drillTools = Join-Path ([IO.Path]::GetTempPath()) ('bg-drill-tools-' + [guid]::NewGuid())
npm install --prefix $drillTools --ignore-scripts --no-audit --no-fund mongodb-memory-server-core@10.4.1
$env:NODE_PATH = Join-Path $drillTools 'node_modules'
$env:MONGOMS_SYSTEM_BINARY = (Get-Command mongod -ErrorAction Stop).Source
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false'
npm run rehearse:recovery
```

If the database binaries are outside PATH, add their local bin directories to that shell's PATH first. The launcher uses separate temporary database directories. The script accepts no URI, archive or target arguments. It generates its own session key, binds the API and databases to loopback and requires an empty destination. No Atlas or demo environment file is needed.

1. The drill creates a fictional supplier, approval file, category, photo, offer, stock, two users, address, content, draft advisory, cart, two orders, quality evidence and audit events. Checkout remains unpaid. The delivered example is a separate synthetic history record.
2. It stops application writes, hashes each collection's ordered BSON, records indexes and makes a compressed database-scoped archive with `mongodump`. The checksum is held in memory for this run. The script adds a marker and shuts down the source.
3. It rejects a modified archive copy. It starts a different MongoDB process and imports the intact archive using `mongorestore --stopOnError`. No overwrite or drop flag is used.
4. It compares collection names, counts, binary document hashes and index definitions **before** reconnecting Mongoose. This prevents automatic index creation from masking missing indexes.
5. It signs in as both fictional users. It checks admin-only access, private supplier evidence, customer report evidence, the product image, order ownership, totals and unpaid status. Replaying checkout must return the same order without another stock deduction. A cart write and read confirm the recovered API is writable.
6. Accept only a zero exit code with the final PASS message. Record the report summary, tool versions and timings. On failure, investigate the first failed check and rerun from scratch. After forced termination, inspect any orphaned test processes and temporary test directories before removing only this run's artifacts. Never point this test at a shared database.

## Before closing production recovery

The temporary demo uses Atlas Free with backups inactive. The owner waived this hosted rehearsal for the demo. Apply the following checks to the final database before launch.

First record the tier and latest successful snapshot for the production cluster. Check the actual retention and restore destination options in Atlas. For [Free](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/), document the separate backup process and latest verified copy. For [Flex](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/) or [dedicated clusters](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/), record the managed backup evidence. If no backup exists, record the gap before scheduling a restore.

- **Owner and objectives:** name a recovery lead and reviewer. Agree the maximum acceptable data loss (RPO) and outage duration (RTO). Record the actual backup schedule, retention, encryption, restore privileges and most recent successful backup for the intended production tier.
- **Restore rehearsal:** with explicit authorisation, restore an approved backup into a separate restricted recovery environment. Isolate network access, use recovery-only credentials and keep outbound messages, dispatch and payments disabled. Do not route live traffic there. Record the snapshot time, restore start, service-ready time and last recovered write against agreed targets.
- **Verification:** compare authorised counts, indexes, references, image and private-file integrity. Use test identities to verify role boundaries and an unpaid retry. Review the separate recovery arrangements for secrets, user access, application versions and configuration. Store the provider operation ID and sanitised results outside the database.
- **Decision:** if verification fails, quarantine the destination, preserve the original and escalate. Only the owner can approve a cutover. Record rollback criteria, dispose of the temporary recovery environment under the retention policy, and attach evidence to [E03](PROGRESS.md). Never commit archives, credentials or real customer records.
