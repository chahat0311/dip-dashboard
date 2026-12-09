// FILE: client/src/components/ui/BackButton.jsx - shown by App.jsx's Shell on every page except Home.

// "← Back": returns to the previous page in the app, or to `fallback` when the page was opened directly.
import { useLocation, useNavigate } from 'react-router-dom';

export default function BackButton({ fallback, label = 'Back' }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <button type="button" className="back" onClick={() => (key === 'default' ? navigate(fallback) : navigate(-1))}>
      ← {label}
    </button>
  );
}
