// FILE: client/src/pages/past-projects/ProjectDialog.jsx  (head: add or edit one past project)
// Server: POST /past-projects or PATCH /past-projects/:id (c8-past-projects); 422 field errors are shown per field.

import { useEffect, useRef, useState } from 'react';
import { createProject, updateProject } from '../../api/pastProjects.js';

/** Add a project or edit one (Head). `focus="link"` opens straight on the link field for "Add link". */
export default function ProjectDialog({ project, focus, years, groups, onClose, onSaved }) {
  const editing = Boolean(project);
  const [values, setValues] = useState({
    title: project?.title ?? '',
    year: project?.year ?? years[0] ?? '',
    group: project?.group ?? '',
    link_url: project?.link_url ?? '',
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const titleField = useRef(null);
  const linkField = useRef(null);

  // Put the cursor in the right field when the dialog opens.
  useEffect(() => { (focus === 'link' ? linkField : titleField).current?.focus(); }, [focus]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      const saved = editing ? await updateProject(project.id, values) : await createProject(values);
      await onSaved(saved);
    } catch (err) {
      setErrors(err.fields ?? {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pp-overlay" onClick={onClose}>
      <form className="pp-dialog" role="dialog" aria-modal="true" aria-labelledby="pp-dialog-title" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <h2 id="pp-dialog-title">{editing ? 'Edit project' : 'Add project'}</h2>

        <label className={`pp-field${errors.title ? ' has-error' : ''}`}>
          <span>Project title</span>
          <textarea ref={titleField} rows={3} value={values.title} onChange={set('title')} aria-invalid={Boolean(errors.title)} />
          {errors.title && <small>{errors.title}</small>}
        </label>

        <div className="pp-row">
          <label className={`pp-field${errors.year ? ' has-error' : ''}`}>
            <span>Year</span>
            <input list="pp-years" value={values.year} onChange={set('year')} placeholder="2023-24" aria-invalid={Boolean(errors.year)} />
            <datalist id="pp-years">{years.map((y) => <option key={y} value={y} />)}</datalist>
            {errors.year && <small>{errors.year}</small>}
          </label>
          <label className="pp-field">
            <span>Group</span>
            <input list="pp-groups" value={values.group} onChange={set('group')} placeholder="Group 7" />
            <datalist id="pp-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          </label>
        </div>

        <label className={`pp-field${errors.link_url ? ' has-error' : ''}`}>
          <span>Link to more data (optional)</span>
          <input ref={linkField} inputMode="url" value={values.link_url} onChange={set('link_url')} placeholder="https://example.org/project" aria-invalid={Boolean(errors.link_url)} />
          {errors.link_url ? <small>{errors.link_url}</small> : <small className="pp-hint">A report, documentary or website. Leave empty to remove the link.</small>}
        </label>

        {formError && !Object.keys(errors).length && <p className="pp-error" role="alert">{formError}</p>}
        <div className="pp-actions">
          <button type="submit" className="pp-btn pp-btn--primary" disabled={saving}>{saving ? 'Saving…' : 'Save project'}</button>
          <button type="button" className="pp-btn" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
