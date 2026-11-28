// Toestel-API's: GPS, Wake Lock, trillen. Alles optioneel en defensief.

let watchId = null;
let listener = null;
let last = null;

/** Start GPS (high accuracy). cb({lat,lng,acc,ts}) of cb(null, foutmelding). */
export function gpsStart(cb) {
  listener = cb;
  if (last) cb(last);
  if (watchId != null || !('geolocation' in navigator)) {
    if (!('geolocation' in navigator)) cb(null, 'Geen GPS beschikbaar op dit toestel.');
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      last = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, ts: p.timestamp };
      listener?.(last);
    },
    (e) => listener?.(null, e.code === 1 ? 'Locatietoegang geweigerd. Zet ze aan in Instellingen > Privacy en beveiliging > Locatievoorzieningen > Safari-websites.' : 'Geen GPS-positie.'),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
}

export function gpsStop() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  listener = null;
}

export const gpsLast = () => last;
export const gpsActive = () => watchId != null;

let lock = null;
let wantLock = false;
export async function wakeLockOn() {
  wantLock = true;
  try {
    if ('wakeLock' in navigator && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    }
  } catch { /* niet ondersteund of geweigerd */ }
}
export function wakeLockOff() {
  wantLock = false;
  try { lock?.release(); } catch { /* */ }
  lock = null;
}
// Wake lock vervalt als de app naar de achtergrond gaat: opnieuw vragen.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantLock) wakeLockOn();
});

export function buzz(ms = 12) {
  try { navigator.vibrate?.(ms); } catch { /* iOS ondersteunt dit niet */ }
}
