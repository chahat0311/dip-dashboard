// FILE: client/src/components/geotag/stamp.js
// Used by: GeotagCamera.jsx and TripPanel.jsx. Browser only (canvas + geolocation), no server calls.

// Draws a photo (camera frame or uploaded image) onto a canvas and stamps a bar along the bottom with the
// coordinates, accuracy, time (India) and group, then returns a JPEG. Every geotag looks the same this way.
const MAX_WIDTH = 1600;

// The text lines printed on the photo.
export function stampText({ lat, lon, accuracy, when, label }) {
  const time = new Date(when).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  return [
    `${lat.toFixed(6)}, ${lon.toFixed(6)}${accuracy != null ? `  (±${Math.round(accuracy)} m)` : ''}`,
    `${time} IST`,
    label,
  ].filter(Boolean);
}

// Scale down to at most 1600 px wide, draw the image, draw a dark bar with the text, export as JPEG.
export function stampToJpeg(source, width, height, info) {
  const scale = Math.min(1, MAX_WIDTH / width);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, w, h);
  const lines = stampText(info);
  const size = Math.max(16, Math.round(w / 38));
  const pad = Math.round(size * 0.6);
  const barH = lines.length * size * 1.35 + pad * 2;
  ctx.fillStyle = 'rgba(8, 30, 50, 0.72)';
  ctx.fillRect(0, h - barH, w, barH);
  ctx.fillStyle = '#f8b21c';
  ctx.fillRect(0, h - barH, Math.max(6, size / 3), barH);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  lines.forEach((t, i) => ctx.fillText(t, pad * 1.6, h - barH + pad + i * size * 1.35));
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

/** The device's current position, or an error message. */
export function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot read your location.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => reject(new Error('Allow location access to add a geotag.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  });
}
