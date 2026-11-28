// Netwerk: de eigen Cloudflare Worker (GolfCore-proxy) en Overpass (OSM).
import { getSetting } from './db.js';
import { overpassQuery, greensFromOverpass } from './core/geo.js';

async function workerConfig() {
  const url = (await getSetting('workerUrl', '')).replace(/\/+$/, '');
  const token = await getSetting('workerToken', '');
  if (!url) throw new Error('Stel eerst de Worker-URL in bij Instellingen.');
  return { url, token };
}

async function call(pad, params) {
  const { url, token } = await workerConfig();
  const qs = new URLSearchParams(params).toString();
  let res;
  try {
    res = await fetch(`${url}/${pad}?${qs}`, { headers: token ? { 'X-App-Token': token } : {} });
  } catch {
    throw new Error('Geen verbinding met de Worker (offline?).');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.fout || `Fout ${res.status}`);
  return { data: body, quota: res.headers.get('X-Quota') };
}

/** Banen zoeken op naam of plaats. */
export const zoekBanen = (q) => call('zoek', { q });

/** Volledige scorekaart; vernieuw=true negeert de cache van de Worker. */
export const haalBaan = (slug, vernieuw = false) => call('baan', vernieuw ? { slug, vernieuw: '1' } : { slug });

/** Greens en hole-lijnen uit OpenStreetMap (gratis, geen sleutel). */
export async function haalOsmGreens(lat, lng, radius = 1500) {
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(overpassQuery(lat, lng, radius)),
  });
  if (!res.ok) throw new Error(`Overpass gaf fout ${res.status}. Probeer later opnieuw.`);
  return greensFromOverpass(await res.json());
}
