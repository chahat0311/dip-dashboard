// Warden home page: how many students live in each housing block, how many of them are leaving (approved trips),
// and the departures in time order with a count per block.
//   GET /api/v1/warden/summary   warden, head
import express from 'express';
import { requireRole } from '../middleware/accessControl.js';
import { byDepartureTime, studentDepartures } from '../services/departures.js';

export function createWardenRouter(pool) {
  const router = express.Router();
  router.get('/warden/summary', requireRole('warden', 'head'), async (_req, res) => {
    const [{ rows: blocks }, leaving] = await Promise.all([
      pool.query(`SELECT COALESCE(housing_block, 'Not set') AS block, count(*)::int AS students
                    FROM group_members GROUP BY 1 ORDER BY 1`),
      studentDepartures(pool),
    ]);
    const leavingBy = {};
    for (const r of leaving) leavingBy[r.housing_block] = (leavingBy[r.housing_block] ?? 0) + 1;
    res.json({
      blocks: blocks.map((b) => ({ ...b, leaving: leavingBy[b.block] ?? 0 })),
      departures: byDepartureTime(leaving).map((d) => ({ ...d, groups: d.groups })),
      students_leaving: leaving.length,
    });
  });
  return router;
}
