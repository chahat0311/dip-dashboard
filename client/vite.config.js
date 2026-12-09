// FILE: client/vite.config.js  (build tool settings: `npm run dev`, `npm run build`, and Vitest for `npm test`)

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Some pages call the API with relative /api/v1 paths; in development forward them to the Express server.
  server: { proxy: { '/api': process.env.VITE_API_URL || 'http://localhost:3000' } },
  test: { environment: 'node' },
});
