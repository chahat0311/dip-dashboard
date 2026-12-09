// FILE: client/src/components/geotag/GeotagCamera.jsx  (opened from TripPanel.jsx)
// No server call itself: the stamped photo is handed back through onUpload (TripPanel -> POST /groups/:gid/geotags).
// Browser APIs: camera (getUserMedia), GPS (geolocation.watchPosition).

// Geotag camera: opens the phone's back camera, shows the live coordinates and time over the picture, and on
// "Take photo" stamps them onto the image (stamp.js). The rep checks it, then uploads or retakes.
import { useEffect, useRef, useState } from 'react';
import { stampText, stampToJpeg } from './stamp.js';

export default function GeotagCamera({ label, onUpload, onClose }) {
  const video = useRef(null);
  const [pos, setPos] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [shot, setShot] = useState(null); // { blob, url, info }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  //     let stream;
  // On open: start the back camera, follow the GPS position and tick a clock every second.
  // On close: stop the camera, the GPS watch and the clock.
  useEffect(() => {
    let stream;
    let watch;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => { stream = s; if (video.current) video.current.srcObject = s; })
      .catch(() => setError('The camera is not available. Allow camera access, or use "Upload a photo" instead.'));
    if (navigator.geolocation) {
      watch = navigator.geolocation.watchPosition(
        (p) => setPos({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
        () => setError('Allow location access: a geotag needs your coordinates.'),
        { enableHighAccuracy: true, maximumAge: 5000 },
      );
    }
    const tick = setInterval(() => setNow(new Date()), 1000);
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
      if (watch != null) navigator.geolocation.clearWatch(watch);
      clearInterval(tick);
    };
  }, []);

  // Free the preview image's memory when it is replaced or the camera closes.
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  // "Take photo": draw the current video frame with the location/time bar into a JPEG (stamp.js).
  async function capture() {
    const v = video.current;
    const info = { ...pos, when: new Date().toISOString(), label };
    const blob = await stampToJpeg(v, v.videoWidth, v.videoHeight, info);
    setShot({ blob, url: URL.createObjectURL(blob), info });
  }

  async function send() {
    setBusy(true);
    setError('');
    try {
      await onUpload(shot.blob, { lat: shot.info.lat, lon: shot.info.lon, accuracy: shot.info.accuracy, takenAt: shot.info.when });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay" role="presentation">
      <div className="dialog camera" role="dialog" aria-modal="true" aria-label="Take a geotag photo">
        <h2>Geotag photo</h2>
        <div className="camera-view">
          {shot ? <img src={shot.url} alt="Your geotag photo with its coordinates and time" /> : <video ref={video} autoPlay playsInline muted />}
          {!shot && (
            <div className="camera-stamp" aria-live="polite">
              {pos ? stampText({ ...pos, when: now, label }).map((t) => <span key={t}>{t}</span>) : <span>Finding your location…</span>}
            </div>
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {shot ? (
            <>
              <button type="button" onClick={() => setShot(null)} disabled={busy}>Retake</button>
              <button type="button" className="primary" onClick={send} disabled={busy}>{busy ? 'Uploading…' : 'Upload geotag'}</button>
            </>
          ) : (
            <button type="button" className="primary" onClick={capture} disabled={!pos}>{pos ? 'Take photo' : 'Waiting for location…'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
