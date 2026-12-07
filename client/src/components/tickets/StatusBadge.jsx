const PARSE = {
  none: ['Not uploaded', 'neutral'],
  queued: ['Queued', 'info'],
  needs_confirmation: ['Needs confirmation', 'warn'],
  parsed: ['Parsed', 'ok'],
};
const REVIEW = {
  flagged: ['Needs change', 'red'],
  verified: ['Approved', 'ok'],
  unreviewed: ['Awaiting approval', 'neutral'],
};

export function ParseBadge({ status = 'none' }) {
  const [label, tone] = PARSE[status] ?? PARSE.none;
  return <span className={`tk-badge tk-badge--${tone}`}>{label}</span>;
}

export function ReviewBadge({ status }) {
  const [label, tone] = REVIEW[status] ?? REVIEW.unreviewed;
  return <span className={`tk-badge tk-badge--${tone}`}>{label}</span>;
}
