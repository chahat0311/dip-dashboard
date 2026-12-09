// FILE: server/src/services/constraintImpact.js  (feature: travel constraints -> which itineraries they hit)
// Called by: controllers/constraints.js inside the create / edit / withdraw transaction.
// DB tables: reads constraints, itineraries, itinerary_legs, itinerary_stays, roster_entries, roles,
//            group_assignments, users; writes auto_check_results, itineraries.auto_check_status,
//            constraint_impacts, constraint_notifications, notifications (the bell in the app).
// Re-uses the same rules as the itinerary auto-check (autoCheck.js).

import { autoCheck } from '../autoCheck.js';

// Call before changing constraints, in the same transaction. Navreet locks
// the group on submission; consistent lock order avoids stale checks.
export async function lockGroups(tx) {
  await tx.query('SELECT id FROM groups ORDER BY id FOR UPDATE');
}

// Which legs does this one constraint fail? (empty when the constraint is missing or not active)
function failuresFor(legs, constraint) {
  if (!constraint || constraint.status !== 'active') return [];
  return autoCheck(legs, { constraints: [constraint] })
    .filter(c => c.rule === 'constraints' && !c.passed);
}

// Affected before OR after an edit/withdrawal. A clearance is also useful.
export function impactOf(legs, before, after) {
  const oldFailures = failuresFor(legs, before);
  const failures = failuresFor(legs, after);
  if (!oldFailures.length && !failures.length) return null;
  return {
    active: failures.length > 0,
    reason: failures.length ? failures.map(c => c.reason).join(' ') : 'This constraint no longer affects your itinerary.'
  };
}

// Run inside Tamanna's create/edit/withdraw transaction, after saving the change log.
// Steps for every live itinerary (Pending review / Approved):
//   1. re-run all auto-check rules against the current active constraints and replace stored results;
//   2. record whether this particular change affects it (constraint_impacts);
//   3. notify the group's rep and assigned committee member(s).
export async function recheckConstraint(tx, { before, after, changeId }) {
  const { rows: constraints } = await tx.query(`SELECT id, state, city,
    start_date::text AS start_date, end_date::text AS end_date, reason, status
    FROM constraints WHERE status = 'active' ORDER BY id`);
  const { rows: itineraries } = await tx.query(`SELECT id, group_id, submitted_at
    FROM itineraries WHERE status IN ('Pending review', 'Approved') ORDER BY id FOR UPDATE`);

  for (const itinerary of itineraries) {
    const { rows: legs } = await tx.query(
      'SELECT * FROM itinerary_legs WHERE itinerary_id = $1 ORDER BY seq', [itinerary.id]);
    // Re-run the original rules against current constraints. Future-date validation
    // stays relative to submission, so an elapsed departure is not a new violation.
    const { rows: stays } = await tx.query(
      `SELECT name, state, city, check_in::text AS check_in, check_out::text AS check_out
         FROM itinerary_stays WHERE itinerary_id = $1 ORDER BY seq`, [itinerary.id]);
    const checks = autoCheck(legs, { constraints, now: new Date(itinerary.submitted_at), stays });
    await tx.query('DELETE FROM auto_check_results WHERE itinerary_id = $1', [itinerary.id]);
    for (const c of checks) {
      await tx.query(`INSERT INTO auto_check_results (itinerary_id, rule, field, leg_seq, passed, reason)
        VALUES ($1,$2,$3,$4,$5,$6)`, [itinerary.id, c.rule, c.field, c.leg_seq, c.passed, c.reason]);
    }
    // Do not change Approved, approved_by or approved_at (A3 section 4.1).
    await tx.query('UPDATE itineraries SET auto_check_status = $2 WHERE id = $1',
      [itinerary.id, checks.every(c => c.passed) ? 'Passed' : 'Failed']);

    const impact = impactOf(legs, before, after);
    if (!impact) continue;
    await tx.query(`INSERT INTO constraint_impacts (constraint_id, itinerary_id, active, reason)
      VALUES ($1,$2,$3,$4) ON CONFLICT (constraint_id,itinerary_id) DO UPDATE
      SET active = EXCLUDED.active, reason = EXCLUDED.reason, checked_at = now()`,
    [after.id, itinerary.id, impact.active, impact.reason]);

    // The group's Rep and its committee member; respect the active roster. Each new notice also goes to the
    // N1 bell (notifications), so it shows up in the app, not only in this log.
    const { rows: told } = await tx.query(`INSERT INTO constraint_notifications (change_id,itinerary_id,user_id,message)
      SELECT DISTINCT $1::bigint, $2::integer, u.id, $3::text FROM users u
      JOIN roster_entries re ON re.email = u.email AND re.active
      JOIN roles r ON r.id = re.role_id
      WHERE (r.code = 'rep' AND re.group_id = $4)
        OR (r.code = 'committee' AND EXISTS (SELECT 1 FROM group_assignments a
          WHERE a.user_id = u.id AND a.group_id = $4 AND a.kind = 'committee'))
      ON CONFLICT (change_id,itinerary_id,user_id) DO NOTHING
      RETURNING user_id, message`,
    [changeId, itinerary.id, `Travel constraint updated: ${impact.reason}`, itinerary.group_id]);
    for (const n of told) {
      await tx.query(`INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
        VALUES ($1, 'constraint_changed', 'itinerary', $2, $3)`, [n.user_id, itinerary.id, n.message]);
    }
  }
}
