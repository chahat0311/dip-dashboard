// FILE: c8-past-projects/past-project.repository.js  (SQL only)
// DB table: past_projects (title, title_key, year_label, group_label, group_no, link_url, theme).
// Used by: past-project.service.js.

// SQL for C8 past projects.
// Sort options for the list. Every one ends in id so the order is stable across pages.
export const SORTS = {
  newest: 'year_label DESC, group_no ASC NULLS LAST, group_label ASC NULLS LAST, id ASC',
  oldest: 'year_label ASC, group_no ASC NULLS LAST, group_label ASC NULLS LAST, id ASC',
  theme: 'theme ASC, year_label DESC, title ASC, id ASC',
  title: 'title ASC, id ASC',
};

// Filtered page of projects. count(*) OVER() returns the total number of matches on every row.
export async function list(db, { year, group, theme, sort, limit, offset }) {
  const where = [];
  const params = [];
  if (year) { params.push(year); where.push(`year_label = $${params.length}`); }
  if (group) { params.push(group); where.push(`group_label = $${params.length}`); }
  if (theme) { params.push(theme); where.push(`theme = $${params.length}`); }
  params.push(limit + 1, offset);
  const { rows } = await db.query(
    `SELECT id, title, year_label, group_label, link_url, theme, count(*) OVER()::int AS total
       FROM past_projects
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${SORTS[sort] ?? SORTS.newest}
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return rows;
}

// Distinct years, groups and themes (with counts) for the filter dropdowns.
export async function filterOptions(db) {
  const [years, groups, themes] = await Promise.all([
    db.query('SELECT DISTINCT year_label FROM past_projects ORDER BY year_label DESC'),
    db.query('SELECT DISTINCT group_label, group_no FROM past_projects WHERE group_label IS NOT NULL ORDER BY group_no NULLS LAST, group_label'),
    db.query('SELECT theme, count(*)::int AS n FROM past_projects GROUP BY theme ORDER BY theme'),
  ]);
  return {
    years: years.rows.map((r) => r.year_label),
    groups: groups.rows.map((r) => r.group_label),
    themes: themes.rows.map((r) => ({ name: r.theme, count: r.n })),
  };
}

export async function insert(db, p) {
  const { rows } = await db.query(
    `INSERT INTO past_projects (title, title_key, year_label, group_label, link_url)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, title, year_label, group_label, link_url, theme`,
    [p.title, p.titleKey, p.year, p.group, p.link],
  );
  return rows[0];
}

export async function getById(db, id) {
  const { rows } = await db.query('SELECT id, title, year_label, group_label, link_url, theme FROM past_projects WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function update(db, id, p) {
  const { rows } = await db.query(
    `UPDATE past_projects
        SET title = $2, title_key = $3, year_label = $4, group_label = $5, link_url = $6, updated_at = now()
      WHERE id = $1
  RETURNING id, title, year_label, group_label, link_url, theme`,
    [id, p.title, p.titleKey, p.year, p.group, p.link],
  );
  return rows[0] ?? null;
}

export async function remove(db, id) {
  const { rowCount } = await db.query('DELETE FROM past_projects WHERE id = $1', [id]);
  return rowCount > 0;
}

/**
 * Upload upsert. Same year + same title (ignoring case and punctuation) = same project, so uploading a file again
 * never duplicates. For an existing project only group and link are updated, and only when the file has a value
 * (a blank cell never erases a link you added by hand). Returns {inserted, updated, unchanged}.
 */
export async function upsertMany(db, rows) {
  if (!rows.length) return { inserted: 0, updated: 0, unchanged: 0 };
  const { rows: out } = await db.query(
    `INSERT INTO past_projects (title, title_key, year_label, group_label, link_url)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
     ON CONFLICT (year_label, title_key) DO UPDATE
        SET group_label = COALESCE(EXCLUDED.group_label, past_projects.group_label),
            link_url    = COALESCE(EXCLUDED.link_url, past_projects.link_url),
            updated_at  = now()
      WHERE past_projects.group_label IS DISTINCT FROM COALESCE(EXCLUDED.group_label, past_projects.group_label)
         OR past_projects.link_url    IS DISTINCT FROM COALESCE(EXCLUDED.link_url, past_projects.link_url)
     RETURNING (xmax = 0) AS inserted`,
    [rows.map((r) => r.title), rows.map((r) => r.titleKey), rows.map((r) => r.year), rows.map((r) => r.group), rows.map((r) => r.link)],
  );
  const inserted = out.filter((r) => r.inserted).length;
  return { inserted, updated: out.length - inserted, unchanged: rows.length - out.length };
}
