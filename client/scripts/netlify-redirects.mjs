/* global process, console, URL -- runs in Node during the Netlify build */
// Netlify build step: writes dist/_redirects so the site passes API calls to the Express API (on Render)
// and serves the React app for every other path. Set API_ORIGIN in Netlify, e.g. https://dip-api.onrender.com
import { writeFileSync } from 'node:fs';

const api = (process.env.API_ORIGIN || '').replace(/\/+$/, '');
if (!/^https:\/\/\S+$/.test(api)) {
  console.error('Set API_ORIGIN in Netlify (Site configuration > Environment variables) to the API address, e.g. https://dip-api.onrender.com');
  process.exit(1);
}
writeFileSync(new URL('../dist/_redirects', import.meta.url), [
  `/api/*   ${api}/api/:splat   200`,
  `/health  ${api}/health       200`,
  '/*       /index.html         200',
  '',
].join('\n'));
console.log(`Netlify redirects written: /api/* -> ${api}`);
