// FILE: client/src/pages/past-projects/PastProjectsPage.jsx  (route /past-projects, every role)
// Server (api/pastProjects.js -> c8-past-projects): GET /past-projects (filtered, paged list),
// GET /past-projects/filters (dropdown values), DELETE /past-projects/:id; GET /me decides if head tools show.
// Children: ProjectDialog.jsx (add/edit), ImportPanel.jsx (spreadsheet upload).

// Past projects (US3 / C8). Route: <Route path="/past-projects" element={<PastProjectsPage />} />
// Everyone can read and filter. Only the Head sees add / edit / delete / upload (the server enforces it).
import { useCallback, useEffect, useState } from 'react';
import { getMe } from '../../api/http.js';
import { deleteProject, getFilters, listProjects } from '../../api/pastProjects.js';
import '../../styles/past-projects.css';
import '../../styles/groups.css';
import ImportPanel from './ImportPanel.jsx';
import ProjectDialog from './ProjectDialog.jsx';

export default function PastProjectsPage() {
  const [isHead, setIsHead] = useState(false);
  const [options, setOptions] = useState({ years: [], groups: [], themes: [] });
  const [filters, setFilters] = useState({ year: '', group: '', theme: '', sort: 'newest' });
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // { project?, focus? }
  const [showImport, setShowImport] = useState(false);

  const loadOptions = useCallback(async () => setOptions(await getFilters()), []);

  // Load the list for the current filters; "Load more" appends the next page.
  const load = useCallback(async ({ append = false, from = null } = {}) => {
    setLoading(true);
    setError('');
    try {
      const page = await listProjects({ ...filters, cursor: from });
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setTotal(page.total);
      setCursor(page.next_cursor);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  // First loads start from a callback, not synchronously inside the effect (react-hooks lint rule).
  useEffect(() => {
    getMe().then((me) => setIsHead(me.role === 'head')).catch(() => {});
    void Promise.resolve().then(loadOptions).catch((err) => setError(err.message));
  }, [loadOptions]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  // After any change, reload both the list and the filter options (a new year or group may have appeared).
  const refreshAll = async () => { await Promise.all([load(), loadOptions()]); };
  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const filtered = Boolean(filters.year || filters.group || filters.theme);

  const remove = async (project) => {
    if (!window.confirm(`Remove “${project.title}” from past projects?`)) return;
    try {
      await deleteProject(project.id);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <main className="pp-page">
      <header className="pp-head">
        <div>
          <h1>Past projects</h1>
          <p className="pp-muted">Browse earlier DIP projects by theme, year and group.</p>
        </div>
        {isHead && (
          <div className="pp-actions">
            <button type="button" className="pp-btn" onClick={() => setShowImport((v) => !v)} aria-expanded={showImport}>
              Upload Excel or CSV
            </button>
            <button type="button" className="pp-btn pp-btn--primary" onClick={() => setDialog({})}>Add project</button>
          </div>
        )}
      </header>

      {isHead && showImport && <ImportPanel onImported={refreshAll} />}

      <section className="pp-filters" aria-label="Filters">
        <label className="pp-field">
          <span>Theme</span>
          <select value={filters.theme} onChange={setFilter('theme')}>
            <option value="">All themes</option>
            {(options.themes ?? []).map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
          </select>
        </label>
        <label className="pp-field">
          <span>Year</span>
          <select value={filters.year} onChange={setFilter('year')}>
            <option value="">All years</option>
            {options.years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="pp-field">
          <span>Group</span>
          <select value={filters.group} onChange={setFilter('group')}>
            <option value="">All groups</option>
            {options.groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label className="pp-field">
          <span>Sort by</span>
          <select value={filters.sort} onChange={setFilter('sort')}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="theme">Theme</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
        {filtered && <button type="button" className="pp-btn" onClick={() => setFilters((f) => ({ ...f, year: '', group: '', theme: '' }))}>Clear filters</button>}
        <p className="pp-count" role="status" aria-live="polite">
          {loading && !items.length ? 'Loading…' : `${total} project${total === 1 ? '' : 's'}`}
        </p>
      </section>

      {error && <p className="pp-error" role="alert">{error}</p>}

      <div className="pp-scroll">
        <table className="pp-table">
          <thead>
            <tr><th>Title</th><th>Theme</th><th>Year</th><th>Group</th><th>More data</th>{isHead && <th><span className="pp-sr">Actions</span></th>}</tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="pp-title">{p.title}</th>
                <td><button type="button" className="tag" onClick={() => setFilters((f) => ({ ...f, theme: p.theme }))} title="Show only this theme">{p.theme}</button></td>
                <td>{p.year}</td>
                <td>{p.group ?? <span className="pp-muted">None</span>}</td>
                <td>
                  {p.link_url ? (
                    <a href={p.link_url} target="_blank" rel="noopener noreferrer">Open <span aria-hidden="true">↗</span><span className="pp-sr"> (opens in a new tab)</span></a>
                  ) : isHead ? (
                    <button type="button" className="pp-link" onClick={() => setDialog({ project: p, focus: 'link' })}>Add link</button>
                  ) : (
                    <span className="pp-muted">No link</span>
                  )}
                </td>
                {isHead && (
                  <td className="pp-row-actions">
                    <button type="button" className="pp-link" onClick={() => setDialog({ project: p })}>Edit</button>
                    <button type="button" className="pp-link pp-link--danger" onClick={() => remove(p)}>Remove</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && items.length === 0 && (
          <p className="pp-empty">
            {filtered
              ? 'No projects match these filters. Clear the filters to see every project.'
              : isHead
                ? 'No projects yet. Use “Upload Excel or CSV” to add the first batch.'
                : 'No past projects have been added yet.'}
          </p>
        )}
      </div>

      {cursor && (
        <button type="button" className="pp-btn" disabled={loading} onClick={() => load({ append: true, from: cursor })}>
          {loading ? 'Loading…' : 'Show more'}
        </button>
      )}

      {dialog && (
        <ProjectDialog
          project={dialog.project}
          focus={dialog.focus}
          years={options.years}
          groups={options.groups}
          onClose={() => setDialog(null)}
          onSaved={async () => { setDialog(null); await refreshAll(); }}
        />
      )}
    </main>
  );
}
