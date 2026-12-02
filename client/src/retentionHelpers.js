// S7.4 helpers for the Head's Data retention page. Kept apart from the page so they can be unit tested.
import { formatDateTimeIST } from './lib/format.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One line that says what "Purge now" would do. */
export function describePreview(p) {
  if (!p) return '';
  if (p.checkins === 0) return 'There are no geotags to delete right now.';
  const photos = p.photos > 0 ? ` and ${plural(p.photos, 'photo')}` : '';
  const scope = p.in_season
    ? `taken before ${formatDateTimeIST(p.cutoff)} (this season's geotags are kept until May)`
    : 'taken up to now';
  return `Purging now would permanently delete ${plural(p.checkins, 'geotag')}${photos} ${scope}.`;
}

/** Table row for one retention run. */
export function describeRun(run) {
  const who = run.trigger === 'scheduled' ? 'Automatic (May)' : (run.started_by_name || 'Head of DIP');
  let result;
  let tone;
  if (run.status === 'done') {
    const photos = run.photos_deleted > 0 ? `, ${plural(run.photos_deleted, 'photo')}` : '';
    const failed = run.photos_failed > 0 ? ` (${plural(run.photos_failed, 'photo')} could not be deleted)` : '';
    result = `${plural(run.checkins_deleted, 'geotag')} deleted${photos}${failed}`;
    tone = run.photos_failed > 0 ? 'alert' : 'ok';
  } else if (run.status === 'failed') {
    result = `Failed: ${run.error || 'unknown error'}. Nothing was deleted.`;
    tone = 'alert';
  } else {
    result = 'Running';
    tone = 'ok';
  }
  return { when: formatDateTimeIST(run.started_at), who, result, tone };
}
