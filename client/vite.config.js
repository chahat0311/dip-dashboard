import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app calls the API at VITE_API_URL (default http://localhost:3000 in development; same site on Netlify).
export default defineConfig({
  plugins: [react()],
  test: { environment: 'node' },
});
