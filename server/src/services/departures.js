// Students leaving campus: the first leg of every approved itinerary, one row per student, earliest first.
// Used by the warden's home page and the Excel manifest. groupIds null = every group.
export async function studentDepartures(db, { groupIds = null, fromDate = null, toDate = null } = {}) {
  const { rows } = await db.query(
    `SELECT l.depart_at, l.arrive_at, l.mode, l.train_no, l.from_city, l.from_station, l.to_city, l.to_station,
            g.id AS group_id, g.code AS group_code, g.title AS group_title,
            m.name AS student, m.is_rep, COALESCE(m.housing_block, 'Not set') AS housing_block
       FROM itineraries i
       JOIN groups g ON g.id = i.group_id
       JOIN LATERAL (SELECT * FROM itinerary_legs WHERE itinerary_id = i.id ORDER BY seq LIMIT 1) l ON true
       JOIN group_members m ON m.group_id = g.id
      WHERE i.status = 'Approved'
        AND ($1::int[] IS NULL OR i.group_id = ANY($1::int[]))
        AND ($2::date IS NULL OR (l.depart_at AT TIME ZONE 'Asia/Kolkata')::date >= $2::date)
        AND ($3::date IS NULL OR (l.depart_at AT TIME ZONE 'Asia/Kolkata')::date <= $3::date)
      ORDER BY l.depart_at, g.code, m.housing_block, m.name`,
    [groupIds, fromDate, toDate]);
  return rows;
}

/** Rows grouped by one departure time (a group can share a time with another), earliest first. */
export function byDepartureTime(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = new Date(r.depart_at).toISOString();
    const slot = map.get(key) ?? { depart_at: r.depart_at, students: 0, groups: new Set(), blocks: {} };
    slot.students += 1;
    slot.groups.add(r.group_code);
    slot.blocks[r.housing_block] = (slot.blocks[r.housing_block] ?? 0) + 1;
    map.set(key, slot);
  }
  return [...map.values()].map((s) => ({ ...s, groups: [...s.groups] }));
}
