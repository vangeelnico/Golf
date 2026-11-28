// Kaart (Leaflet + OSM-tiles): voor, midden en achter van de green aanduiden of verslepen.
import * as db from '../db.js';
import { render, esc, go, toast } from '../ui.js';
import { gpsStart, gpsStop } from '../device.js';
import { haversine } from '../core/geo.js';
import { greensId } from './banen.js';

let leafletLaden;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletLaden ||= new Promise((resolve, reject) => {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: './vendor/leaflet/leaflet.css' });
    document.head.append(css);
    const s = Object.assign(document.createElement('script'), { src: './vendor/leaflet/leaflet.js' });
    s.onload = () => resolve(window.L);
    s.onerror = () => reject(new Error('Kaart kon niet laden'));
    document.head.append(s);
  });
  return leafletLaden;
}

const PUNTEN = [
  ['front', 'Voor', '#1565c0'],
  ['middle', 'Midden', '#2e7d32'],
  ['back', 'Achter', '#c62828'],
];

export async function kaartView(baanId, layoutIdx, holeNr, rondeId) {
  const b = await db.get('banen', baanId);
  if (!b) return go('#/');
  const L0 = b.layouts[+layoutIdx];
  const nr = +holeNr;
  const id = greensId(b.id, L0.naam);
  const rec = (await db.get('greens', id)) || { id, holes: {} };
  const g = { ...(rec.holes[nr] || {}) };
  const terug = rondeId ? `#/ronde/${rondeId}` : `#/baan/${encodeURIComponent(b.id)}`;
  let modus = g.middle ? 'front' : 'middle';
  let pos = null;

  const el = render(`Hole ${nr} · green`, `
    <div class="seg" id="modus">${PUNTEN.map(([k, l, c]) => `<button data-m="${k}" style="--c:${c}">${l}</button>`).join('')}</div>
    <p class="muted small">Kies een punt hierboven en tik op de kaart, of versleep een markering.</p>
    <div id="map"></div>
    <div id="info" class="small"></div>
    <div class="grid2">
      <button class="btn big" id="hier">Mijn positie = ${'<span id="mlabel"></span>'}</button>
      <button class="btn primary big" id="opslaan">Opslaan</button>
    </div>
    <div class="row between">
      <button class="btn small-btn" id="wis">Punt wissen</button>
      ${nr > 1 ? `<a class="btn small-btn" href="#/kaart/${encodeURIComponent(b.id)}/${layoutIdx}/${nr - 1}${rondeId ? '/' + rondeId : ''}">◀ Hole ${nr - 1}</a>` : '<span></span>'}
      ${nr < L0.holes.length ? `<a class="btn small-btn" href="#/kaart/${encodeURIComponent(b.id)}/${layoutIdx}/${nr + 1}${rondeId ? '/' + rondeId : ''}">Hole ${nr + 1} ▶</a>` : ''}
    </div>
    <p class="small muted">${g.bron === 'osm' ? 'Bron: OpenStreetMap. ' : ''}Kaart © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-bijdragers</p>
  `, { back: terug, nav: false });

  let L;
  try { L = await loadLeaflet(); } catch (e) { el.querySelector('#map').innerHTML = `<p class="warn">${esc(e.message)}</p>`; return; }

  // Startpunt: bestaande green, anders een andere green van deze layout, anders de baan.
  const anyGreen = Object.values(rec.holes).find((x) => x.middle)?.middle;
  const center = g.middle || g.front || anyGreen || { lat: b.lat, lng: b.lng };
  const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([center.lat, center.lng], g.middle ? 18 : anyGreen ? 16 : 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  if (g.polygon) L.polygon(g.polygon.map((p) => [p.lat, p.lng]), { color: '#2e7d32', weight: 1, fillOpacity: 0.15 }).addTo(map);

  const markers = {};
  const icon = (c, l) => L.divIcon({ className: 'pin', html: `<span style="background:${c}">${l[0]}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
  function place(k, p) {
    if (!p) { markers[k]?.remove(); delete markers[k]; g[k] = undefined; return info(); }
    g[k] = { lat: p.lat, lng: p.lng };
    const [, l, c] = PUNTEN.find((x) => x[0] === k);
    if (markers[k]) markers[k].setLatLng([p.lat, p.lng]);
    else {
      markers[k] = L.marker([p.lat, p.lng], { draggable: true, icon: icon(c, l) }).addTo(map);
      markers[k].on('dragend', (e) => { const ll = e.target.getLatLng(); g[k] = { lat: ll.lat, lng: ll.lng }; info(); });
    }
    info();
  }
  for (const [k] of PUNTEN) if (g[k]) place(k, g[k]);

  let meMarker = null;
  function info() {
    const parts = [];
    if (g.front && g.back) parts.push(`Diepte green: ${Math.round(haversine(g.front, g.back))} m`);
    if (pos) parts.push(`GPS ±${Math.round(pos.acc)} m`);
    if (pos && g.middle) parts.push(`Tot midden: ${Math.round(haversine(pos, g.middle))} m`);
    el.querySelector('#info').textContent = parts.join(' · ');
  }
  function setModus(m) {
    modus = m;
    el.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x.dataset.m === m));
    el.querySelector('#mlabel').textContent = PUNTEN.find((x) => x[0] === m)[1].toLowerCase();
  }
  setModus(modus);
  el.querySelectorAll('[data-m]').forEach((x) => (x.onclick = () => setModus(x.dataset.m)));
  map.on('click', (e) => {
    place(modus, { lat: e.latlng.lat, lng: e.latlng.lng });
    // automatisch naar het volgende ontbrekende punt
    const next = PUNTEN.find(([k]) => !g[k]);
    if (next) setModus(next[0]);
  });
  el.querySelector('#hier').onclick = () => (pos ? place(modus, pos) : toast('Nog geen GPS-positie'));
  el.querySelector('#wis').onclick = () => place(modus, null);
  el.querySelector('#opslaan').onclick = async () => {
    if (!g.middle) return toast('Zet minstens het midden');
    rec.holes[nr] = { front: g.front || null, middle: g.middle, back: g.back || null, polygon: g.polygon || null, bron: 'manueel' };
    await db.put('greens', rec);
    toast('Green opgeslagen');
    go(terug);
  };

  const onPos = (p) => {
    if (!p) return;
    pos = p;
    if (!meMarker) meMarker = L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(map);
    else meMarker.setLatLng([p.lat, p.lng]);
    info();
  };
  gpsStart(onPos);
  const vis = () => (document.visibilityState === 'visible' ? gpsStart(onPos) : gpsStop());
  document.addEventListener('visibilitychange', vis);
  return () => { document.removeEventListener('visibilitychange', vis); gpsStop(); map.remove(); };
}
