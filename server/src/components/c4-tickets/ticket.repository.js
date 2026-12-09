// FILE: c4-tickets/ticket.repository.js  (all SQL for tickets)
// DB tables: tickets (one row per uploaded PDF, linked to an itinerary leg), ticket_checks (one row per
// check result, flag_level green/amber/red), joined with itineraries, groups and itinerary_legs.
// Used by: ticket.service.js only.

// SQL for C4. Only C4 writes tickets / ticket_checks (A3 section 2, rule 1).
// Base SELECT: a ticket plus its group id and the itinerary's status.
const TICKET_WITH_GROUP = `
  SELECT t.*, i.group_id, i.status AS itinerary_status
    FROM tickets t
    JOIN itineraries i ON i.id = t.itinerary_id`;

export async function getTicket(db, id) {
  const { rows } = await db.query(`${TICKET_WITH_GROUP} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

// Same as getTicket but locks the row (FOR UPDATE) so two reviewers cannot change it at the same time.
export async function lockTicket(db, id) {
  const { rows } = await db.query(`${TICKET_WITH_GROUP} WHERE t.id = $1 FOR UPDATE OF t`, [id]);
  return rows[0] ?? null;
}

export async function findByLeg(db, legId) {
  const { rows } = await db.query('SELECT * FROM tickets WHERE leg_id = $1', [legId]);
  return rows[0] ?? null;
}

export async function listByItinerary(db, itineraryId) {
  const { rows } = await db.query(
    `SELECT t.*, i.group_id
       FROM tickets t JOIN itineraries i ON i.id = t.itinerary_id
      WHERE t.itinerary_id = $1
      ORDER BY t.id ASC`,
    [itineraryId],
  );
  return rows;
}

export async function listChecks(db, ticketIds) {
  if (!ticketIds.length) return [];
  const { rows } = await db.query(
    `SELECT id, ticket_id, rule_code, field, expected, found, flag_level, checked_at
       FROM ticket_checks
      WHERE ticket_id = ANY($1::int[])
      ORDER BY ticket_id, id`,
    [ticketIds],
  );
  return rows;
}

export async function insertTicket(db, { itineraryId, legId, fileKey, uploadedBy }) {
  const { rows } = await db.query(
    `INSERT INTO tickets (itinerary_id, leg_id, file_key, uploaded_by)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [itineraryId, legId, fileKey, uploadedBy],
  );
  return rows[0];
}

export async function deleteTicket(db, id) {
  await db.query('DELETE FROM tickets WHERE id = $1', [id]); // ticket_checks cascade
}

export async function setLeg(db, id, legId) {
  await db.query('UPDATE tickets SET leg_id = $2 WHERE id = $1', [id, legId]);
}

// Save what the parser read from the PDF (parsed_json) and whether parsing worked (parse_status).
export async function updateParsed(db, id, { parsedJson, parseStatus }) {
  await db.query(
    'UPDATE tickets SET parsed_json = $2::jsonb, parse_status = $3 WHERE id = $1',
    [id, JSON.stringify(parsedJson), parseStatus],
  );
}

export async function setReviewStatus(db, id, status) {
  await db.query('UPDATE tickets SET review_status = $2 WHERE id = $1', [id, status]);
}

// Committee decision: review_status plus who/when/note.
export async function markReviewed(db, id, { status, by, note }) {
  await db.query(
    `UPDATE tickets
        SET review_status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
      WHERE id = $1`,
    [id, status, by, note],
  );
}

/** Replace the automatic rows; manual flags (rule_code MANUAL_FLAG) are kept. */
export async function replaceAutoChecks(db, ticketId, checks) {
  await db.query("DELETE FROM ticket_checks WHERE ticket_id = $1 AND rule_code <> 'MANUAL_FLAG'", [ticketId]);
  if (!checks.length) return;
  // Build one multi-row INSERT: ($1, $2..$6), ($1, $7..$11), ... with the ticket id shared as $1.
  const params = [ticketId];
  const values = checks.map((c) => {
    params.push(c.rule_code, c.field, c.expected, c.found, c.flag_level);
    const n = params.length;
    return `($1, $${n - 4}, $${n - 3}, $${n - 2}, $${n - 1}, $${n})`;
  });
  await db.query(
    `INSERT INTO ticket_checks (ticket_id, rule_code, field, expected, found, flag_level)
     VALUES ${values.join(', ')}`,
    params,
  );
}

export async function hasManualFlag(db, ticketId) {
  const { rowCount } = await db.query(
    "SELECT 1 FROM ticket_checks WHERE ticket_id = $1 AND rule_code = 'MANUAL_FLAG' LIMIT 1",
    [ticketId],
  );
  return rowCount > 0;
}

export async function insertManualFlag(db, ticketId, reason) {
  await db.query(
    `INSERT INTO ticket_checks (ticket_id, rule_code, field, expected, found, flag_level)
     VALUES ($1, 'MANUAL_FLAG', 'manual', 'No problems found on review', $2, 'red')`,
    [ticketId, reason],
  );
}

export async function deleteManualFlags(db, ticketId) {
  await db.query("DELETE FROM ticket_checks WHERE ticket_id = $1 AND rule_code = 'MANUAL_FLAG'", [ticketId]);
}

// Ticket filter on the committee Tickets page -> review_status values it covers.
export const REVIEW_FILTERS = {
  awaiting: ['unreviewed'], approved: ['verified'], needs_change: ['flagged'], unapproved: ['unreviewed', 'flagged'],
};

/** Committee / Head table (MEN-08). groupIds === null means all groups. Cursor = last ticket id. */
export async function listForReview(db, { groupIds, groupId, flaggedOnly, status, limit, cursor }) {
  const where = [];
  const params = [];
  // Build the WHERE clause step by step; each "?" becomes the next $n placeholder.
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (groupIds) add('i.group_id = ANY(?::int[])', groupIds);
  if (groupId) add('i.group_id = ?', groupId);
  if (flaggedOnly) where.push("t.review_status = 'flagged'");
  if (REVIEW_FILTERS[status]) add('t.review_status = ANY(?::text[])', REVIEW_FILTERS[status]);
  if (cursor) add('t.id < ?', cursor);
  // Ask for one extra row so the service can tell whether there is a next page.
  params.push(limit + 1);

  const { rows } = await db.query(
    `SELECT t.*, i.group_id, g.code AS group_code, g.title AS group_title,
            l.seq AS leg_seq, l.mode AS leg_mode, l.train_no AS leg_train_no,
            l.from_city AS leg_from_city, l.from_station AS leg_from_station,
            l.to_city AS leg_to_city, l.to_station AS leg_to_station, l.depart_at AS leg_depart_at,
            (SELECT count(*) FROM ticket_checks c WHERE c.ticket_id = t.id AND c.flag_level = 'red')::int AS red_count
       FROM tickets t
       JOIN itineraries i ON i.id = t.itinerary_id
       JOIN groups g ON g.id = i.group_id
       LEFT JOIN itinerary_legs l ON l.id = t.leg_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY t.id DESC
      LIMIT $${params.length}`,
    params,
  );
  return rows;
}

/** Legs of each group's current itinerary that have no ticket yet ("Not submitted" filter). */
export async function listMissingTickets(db, { groupIds, groupId }) {
  const { rows } = await db.query(
    `SELECT l.id AS leg_id, l.seq AS leg_seq, l.mode AS leg_mode, l.train_no AS leg_train_no,
            l.from_city AS leg_from_city, l.from_station AS leg_from_station,
            l.to_city AS leg_to_city, l.to_station AS leg_to_station, l.depart_at AS leg_depart_at,
            g.id AS group_id, g.code AS group_code, g.title AS group_title
       FROM itineraries i
       JOIN groups g ON g.id = i.group_id
       JOIN itinerary_legs l ON l.itinerary_id = i.id
      WHERE i.status <> 'Superseded'
        AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.leg_id = l.id)
        AND ($1::int[] IS NULL OR i.group_id = ANY($1::int[]))
        AND ($2::int IS NULL OR i.group_id = $2)
      ORDER BY g.code, l.seq`,
    [groupIds, groupId],
  );
  return rows;
}
