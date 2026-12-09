// FILE: server/src/controllers/travelSummary.js  (feature: Head's Travel manifest page)
// DB tables: group_members (students + housing block); approved itineraries via services/departures.js.
// Client: client/src/pages/manifest/TravelSummary.jsx (shown on ManifestPage.jsx).

// Head's Travel manifest page: how many students live in each housing block, how many are away on approved
// trips, and when they leave and come back, earliest first, with a count per block.
//   GET /api/v1/travel-summary   head
import express from 'express';
import { requireRole } from '../middleware/accessControl.js';
import { byTime, studentTravel } from '../services/departures.js';

export function createTravelSummaryRouter(pool) {
  const router = express.Router();
  router.get('/travel-summary', requireRole('head'), async (_req, res) => {
    // Three reads in parallel: students per housing block, students leaving, students returning.
    const [{ rows: blocks }, leaving, returning] = await Promise.all([
      pool.query(`SELECT COALESCE(housing_block, 'Not set') AS block, count(*)::int AS students
                    FROM group_members GROUP BY 1 ORDER BY 1`),
      studentTravel(pool, { which: 'leaving' }),
      studentTravel(pool, { which: 'returning' }),
    ]);
    // Count how many students of each block are leaving, then send blocks + time slots to the page.
    const away = {};
    for (const r of leaving) away[r.housing_block] = (away[r.housing_block] ?? 0) + 1;
    res.json({
      blocks: blocks.map((b) => ({ ...b, leaving: away[b.block] ?? 0 })),
      students_leaving: leaving.length,
      departures: byTime(leaving),
      arrivals: byTime(returning),
    });
  });
  return router;
}
