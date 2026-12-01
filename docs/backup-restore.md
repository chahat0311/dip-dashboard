# S7.3 — Managed PostgreSQL backups and one test restoration

Sprint 6, Must, 1 point. Source: sprint backlog, A1 US7, A3 D11 and §5.11. No new dashboard UI is required for this sprint story. A3's planned BackupRun/ops endpoints are additional design scope; agree with the team if those are needed. The repository render.yaml specifies Render PostgreSQL on the free plan; the actual deployed plan and backup availability are not verified. The steps below are a runbook, NOT evidence that any backup has been enabled or restored.

1. Ask Chahat which managed PostgreSQL host and plan is used. In its dashboard, turn on automatic daily/nightly backups, ideally retaining 14 days (A3 D11). If the plan cannot support this, document the limitation and agree on A3's fallback: scheduled `pg_dump` into private object storage, retention and monitoring. Do not commit database URLs, dumps, real ticket PDFs or photos to GitHub.
2. Use an isolated staging database with synthetic fixtures, including a rep, committee assignment, approved itinerary, comments, access/audit logs, ticket checks and delays. Record the counts and selected records using the queries below. Create a backup or identify a successful scheduled backup that contains those fixtures. Record the backup ID, timestamp, and provider status.
3. Restore that snapshot to a **new, isolated database instance**. Never choose overwrite/restore in place on the live database. Restrict access to the restored instance. Use a separate test URL.
4. Run the same SQL against the restored snapshot. Compare known rows and counts as of the backup time, not against a source database that may have changed afterward. Check that migrations, foreign keys, and the approval state survive. Run a smoke test using the restored DB and a staging app, if possible.
5. Record start/end timestamps, outcome, mismatch notes, and evidence links. Destroy the temporary restore after verification. Monitor the last successful backup daily and follow up on failures. Database snapshots do not include files stored on the server's local `uploads/` directory or external object storage. Coordinate a separate secure file backup; do not claim all data is backed up until that is done. Also account for deletion/retention of student location data in backups.

## Verification SQL (adapt table names to actual migrations)

```sql
SELECT status, count(*) FROM itineraries GROUP BY status ORDER BY status;
SELECT count(*) FROM groups;
SELECT count(*) FROM group_assignments;
SELECT count(*) FROM itinerary_legs;
SELECT count(*) FROM review_comments;
SELECT count(*) FROM access_log;
SELECT count(*) FROM admin_action_log;
SELECT count(*) FROM tickets;
SELECT count(*) FROM ticket_checks;
SELECT count(*) FROM checkins;
SELECT count(*) FROM delay_reports;
-- Choose a known synthetic itinerary ID, not production data:
-- SELECT id, group_id, version, status, auto_check_status, approved_by FROM itineraries WHERE id = <test ID>;
```

## Fallback only — if approved by team

```bash
# Set DATABASE_URL securely in the environment (never in source files).
# Use an approved backup directory with restricted permissions.
umask 077
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file=dip-backup.dump
# Upload to private object storage with encryption and 14-day retention;
# configure a daily scheduled job, check exit status and alert on failures.
# Restore ONLY into a separately provisioned EMPTY test database.
pg_restore --exit-on-error --no-owner --no-acl --dbname="$TEST_DATABASE_URL" dip-backup.dump
```
These commands do not themselves schedule or securely upload backups. `TEST_DATABASE_URL` must be independently checked to point to the isolated target before running. The host must support the PostgreSQL client utilities/version used.

## Evidence form (fill after real execution)

| Field | Actual result |
|---|---|
| Hosting provider / plan | Render free (repository configuration; deployed plan unverified) |
| Daily backup enabled / retention | Not yet verified |
| Backup ID / successful timestamp | Not yet verified |
| Restore target (non-sensitive label) | Not yet created |
| Restore started / finished | Not yet executed |
| Record counts and sample rows matched | Not yet verified |
| Smoke test | Not yet executed |
| Object/file coverage | Not yet verified |
| Screenshot or log references | Pending |
| Outcome and reviewer | Pending |
