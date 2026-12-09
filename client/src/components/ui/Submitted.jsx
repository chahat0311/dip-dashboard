// FILE: client/src/components/ui/Submitted.jsx - display only, used by many pages after a successful save.

// A small animated tick shown after something is sent (itinerary, edit request, decision, ticket).
export default function Submitted({ text }) {
  return (
    <p className="submitted" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>
      {text}
    </p>
  );
}
