// FILE: server/src/services/departures.js  (feature: who leaves / returns to campus, and when)
// DB tables: itineraries (Approved only), itinerary_legs (first or last leg), groups,
//            group_members (students with their housing block).
// Used by: controllers/travelSummary.js (Head's Travel manifest page) and the Excel manifest (c9-manifest).

// Students leaving campus (first leg of every approved itinerary) and coming back (last leg), one row per
// student, earliest first. Used by the head's Travel manifest page and the Excel manifest.
// groupIds null = every group. `which` is 'leaving' or 'returning'; `at` is the time that matters for it.
export async function studentTravel(db, { which = 'leaving', groupIds = null, fromDate = null, toDate = null } = {}) {
  const leaving = which === 'leaving';
  const at = leaving ? 'l.depart_at' : 'l.arrive_at';
  // One row per student: the first leg (leaving) or last leg (returning) of their group's approved itinerary,
  // optionally filtered by groups and by IST date range.
  const { rows } = await db.query(
    `SELECT ${at} AS at, l.depart_at, l.arrive_at, l.mode, l.train_no, l.from_city, l.from_station, l.to_city, l.to_station,
            g.id AS group_id, g.code AS group_code, g.title AS group_title,
            m.name AS student, m.is_rep, COALESCE(m.housing_block, 'Not set') AS housing_block
       FROM itineraries i
       JOIN groups g ON g.id = i.group_id
       JOIN LATERAL (SELECT * FROM itinerary_legs WHERE itinerary_id = i.id ORDER BY seq ${leaving ? 'ASC' : 'DESC'} LIMIT 1) l ON true
       JOIN group_members m ON m.group_id = g.id
      WHERE i.status = 'Approved'
        AND ($1::int[] IS NULL OR i.group_id = ANY($1::int[]))
        AND ($2::date IS NULL OR (${at} AT TIME ZONE 'Asia/Kolkata')::date >= $2::date)
        AND ($3::date IS NULL OR (${at} AT TIME ZONE 'Asia/Kolkata')::date <= $3::date)
      ORDER BY ${at}, g.code, m.housing_block, m.name`,
    [groupIds, fromDate, toDate]);
  return rows;
}

/** Rows grouped by one time slot (several groups can share a time), earliest first, with a count per block. */
export function byTime(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = new Date(r.at).toISOString();
    const slot = map.get(key) ?? { at: r.at, students: 0, groups: new Set(), blocks: {} };
    slot.students += 1;
    slot.groups.add(r.group_code);
    slot.blocks[r.housing_block] = (slot.blocks[r.housing_block] ?? 0) + 1;
    map.set(key, slot);
  }
  return [...map.values()].map((s) => ({ ...s, groups: [...s.groups] }));
}
