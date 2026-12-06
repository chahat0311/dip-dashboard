// Small coloured labels for a ticket's read status (parse) and the committee's decision (review).
const PARSE = {
  none: ['Not uploaded', 'neutral'],
  queued: ['Queued', 'info'],
  needs_confirmation: ['Needs confirmation', 'warn'],
  parsed: ['Parsed', 'ok'],
};
const REVIEW = {
  flagged: ['Flagged', 'red'],
  verified: ['Verified', 'ok'],
  unreviewed: ['Awaiting review', 'neutral'],
};

export function ParseBadge({ status = 'none' }) {
  const [label, tone] = PARSE[status] ?? PARSE.none;
  return <span className={`tk-badge tk-badge--${tone}`}>{label}</span>;
}

export function ReviewBadge({ status }) {
  const [label, tone] = REVIEW[status] ?? REVIEW.unreviewed;
  return <span className={`tk-badge tk-badge--${tone}`}>{label}</span>;
}
