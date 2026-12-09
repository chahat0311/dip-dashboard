// FILE: c4-tickets/c2.adapter.js  (tickets -> itinerary data, read only)
// What it does: the only place the tickets component reads itinerary data.
// DB tables: itineraries, itinerary_legs. Used by ticket.service.js to match a ticket against its leg.

// Read-only access to C2 (Itinerary). In the A3 layering C4 may only read C2 data through C2's service;
// this adapter is the single place to swap in that service call. Column names follow A3 Figure 4 -
// adjust them to match your itinerary_legs table.
// One itinerary's id, group, version and status (tickets can only be uploaded for an Approved one).
export async function getItinerary(db, id) {
  const { rows } = await db.query(
    'SELECT id, group_id, version, status FROM itineraries WHERE id = $1',
    [id],
  );
  return rows[0] ?? null;
}

/** Legs in travel order. depart_at / arrive_at come back as JS Dates (timestamptz). */
export async function getLegs(db, itineraryId) {
  const { rows } = await db.query(
    `SELECT id, seq, mode, train_no,
            from_city, from_station, to_city, to_station,
            depart_at, arrive_at
       FROM itinerary_legs
      WHERE itinerary_id = $1
      ORDER BY seq ASC`,
    [itineraryId],
  );
  return rows;
}
