// Hoofdmodule: router, startscherm, instellingen, back-up.
import * as db from './db.js';
import { render, esc, go, toast, ask, fmtDatum, uid } from './ui.js';
import { fromGolfCore, isGolfCoreCourse } from './core/course.js';
import { DEFAULT_ALLOWANCES } from './core/handicap.js';
import { SPELVORMEN } from './core/round.js';
import { gpsStop, wakeLockOff } from './device.js';
import { banenView, baanView, zoekView } from './views/banen.js';
import { spelersView, spelerView } from './views/spelers.js';
import { startView, scoreView } from './views/ronde.js';
import { kaartView } from './views/kaart.js';
import { scorekaartView } from './views/scorekaart.js';
import { historiekView } from './views/historiek.js';

const routes = [
  [/^#?\/?$/, startscherm],
  [/^#\/banen$/, banenView],
  [/^#\/zoeken$/, zoekView],
  [/^#\/baan\/([^/]+)$/, baanView],
  [/^#\/spelers$/, spelersView],
  [/^#\/speler\/([^/]+)$/, spelerView],
  [/^#\/nieuw(?:\/([^/]+)\/(\d+))?$/, startView],
  [/^#\/ronde\/([^/]+)(?:\/(\d+))?$/, scoreView],
  [/^#\/kaart\/([^/]+)\/(\d+)\/(\d+)(?:\/([^/]+))?$/, kaartView],
  [/^#\/scorekaart\/([^/]+)$/, scorekaartView],
  [/^#\/historiek$/, historiekView],
  [/^#\/instellingen$/, instellingenView],
];

let cleanup = null;
/** Views kunnen een opruimfunctie teruggeven (bv. GPS stoppen). */
async function route() {
  try { cleanup?.(); } catch { /* */ }
  cleanup = null;
  gpsStop();
  wakeLockOff();
  const h = location.hash || '#/';
  for (const [re, view] of routes) {
    const m = h.match(re);
    if (m) {
      try {
        cleanup = (await view(...m.slice(1).map((x) => (x == null ? x : decodeURIComponent(x))))) || null;
      } catch (e) {
        console.error(e);
        render('Fout', `<div class="card"><p>${esc(e.message)}</p><a class="btn" href="#/">Naar start</a></div>`);
      }
      markTab(h);
      return;
    }
  }
  go('#/');
}

function markTab(h) {
  const key = h.split('/')[1] || '';
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === key || (!key && a.dataset.tab === '')));
}

// ---------- startscherm ----------
async function startscherm() {
  const [banen, rondes] = await Promise.all([db.all('banen'), db.all('rondes')]);
  const bezig = rondes.filter((r) => r.status === 'bezig').sort((a, b) => b.datum.localeCompare(a.datum));
  const favs = [];
  for (const b of banen) b.layouts.forEach((l, i) => { if ((b.favoriet || []).includes(l.naam)) favs.push({ b, l, i }); });

  render('Golf', `
    ${bezig.map((r) => `
      <a class="card hl" href="#/ronde/${r.id}">
        <div class="row between"><strong>Ronde bezig</strong><span class="pill">${esc(SPELVORMEN[r.spelvorm])}</span></div>
        <div>${esc(r.baanNaam)} · ${esc(r.layoutNaam)} · ${fmtDatum(r.datum)}</div>
        <div class="muted">${r.spelers.map((s) => esc(s.naam)).join(', ')}</div>
        <span class="btn primary big block">Hervatten</span>
      </a>`).join('')}
    <a class="btn primary big block" href="#/nieuw">+ Nieuwe ronde</a>
    <h2>Favorieten</h2>
    ${favs.length ? favs.map(({ b, l, i }) => `
      <div class="card">
        <div class="row between"><div><strong>${esc(b.naam)}</strong><div class="muted">${esc(l.naam)} · par ${l.par ?? '?'} · ${l.holes.length} holes</div></div>
        <a class="btn primary" href="#/nieuw/${encodeURIComponent(b.id)}/${i}">Start</a></div>
      </div>`).join('') : `<p class="muted">Nog geen banen. ${banen.length ? '' : 'Importeer de Ternesse-seed via Instellingen of zoek een baan.'}</p>`}
    <div class="grid2">
      <a class="btn big" href="#/banen">Banen</a>
      <a class="btn big" href="#/spelers">Spelers</a>
    </div>`);
}

// ---------- instellingen ----------
async function instellingenView() {
  const s = {
    workerUrl: await db.getSetting('workerUrl', ''),
    workerToken: await db.getSetting('workerToken', ''),
    thema: await db.getSetting('thema', 'auto'),
    allowances: { ...DEFAULT_ALLOWANCES, ...(await db.getSetting('allowances', {})) },
  };
  const pct = (v) => Math.round(v * 100);
  const el = render('Instellingen', `
    <form id="f" class="card">
      <h3>Weergave</h3>
      <label class="field"><span>Thema</span>
        <select name="thema">
          ${[['auto', 'Volgens toestel'], ['licht', 'Licht (zon)'], ['donker', 'Donker']].map(([v, l]) => `<option value="${v}" ${s.thema === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
      <h3>Allowances (WHS)</h3>
      <div class="grid2">
        <label class="field"><span>Strokeplay %</span><input name="a_stroke" type="number" inputmode="numeric" value="${pct(s.allowances.stroke)}"></label>
        <label class="field"><span>Stableford %</span><input name="a_stableford" type="number" inputmode="numeric" value="${pct(s.allowances.stableford)}"></label>
        <label class="field"><span>Matchplay singles %</span><input name="a_match" type="number" inputmode="numeric" value="${pct(s.allowances.match)}"></label>
        <label class="field"><span>Fourball %</span><input name="a_fourball" type="number" inputmode="numeric" value="${pct(s.allowances.fourball)}"></label>
      </div>
      <h3>Banen downloaden (Worker)</h3>
      <label class="field"><span>Worker-URL</span><input name="workerUrl" type="url" placeholder="https://golf-proxy.jouwnaam.workers.dev" value="${esc(s.workerUrl)}"></label>
      <label class="field"><span>Toegangscode (APP_TOKEN)</span><input name="workerToken" type="password" autocomplete="off" value="${esc(s.workerToken)}"></label>
      <p class="muted small">De GolfCore-sleutel zit enkel in de Worker. Deze toegangscode zorgt dat niemand anders jouw Worker (en je gratis quotum) kan gebruiken.</p>
      <button class="btn primary big block">Opslaan</button>
    </form>
    <div class="card">
      <h3>Back-up</h3>
      <p class="muted small">Alle banen, spelers, rondes en greens als één JSON-bestand. Je kan hier ook <b>seed/ternesse.json</b> (een GolfCore-baan) importeren.</p>
      <div class="grid2">
        <button class="btn big" id="exp">Exporteren</button>
        <label class="btn big">Importeren<input id="imp" type="file" accept=".json,application/json" hidden></label>
      </div>
    </div>
    <div class="card">
      <h3>Over</h3>
      <p class="small">Baandata: <a href="https://www.golfcore.org/courses/" target="_blank" rel="noopener">Course data by GolfCore</a>.
      Kaart en greens: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-bijdragers (ODbL).
      Geen tracking, alle data blijft op dit toestel.</p>
    </div>`, { back: '#/' });

  el.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const a = {};
    for (const k of Object.keys(DEFAULT_ALLOWANCES)) {
      const v = parseFloat(f.get('a_' + k));
      a[k] = Number.isFinite(v) ? Math.max(0, Math.min(200, v)) / 100 : DEFAULT_ALLOWANCES[k];
    }
    await db.setSetting('allowances', a);
    await db.setSetting('thema', f.get('thema'));
    await db.setSetting('workerUrl', String(f.get('workerUrl') || '').trim());
    await db.setSetting('workerToken', String(f.get('workerToken') || '').trim());
    applyTheme(f.get('thema'));
    toast('Opgeslagen');
  };
  el.querySelector('#exp').onclick = exportBackup;
  el.querySelector('#imp').onchange = (e) => importFile(e.target.files[0]);
}

async function exportBackup() {
  const data = await db.exportAll();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const naam = `golf-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], naam, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: naam }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: naam });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importFile(file) {
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Ongeldig JSON-bestand'); }
  try {
    if (isGolfCoreCourse(data)) {
      await importGolfCoreCourse(data);
      toast(`${data.name} geïmporteerd`);
      return go('#/');
    }
    const mode = await ask('Back-up importeren. Bestaande data samenvoegen of alles vervangen?', [
      { label: 'Annuleren', value: null }, { label: 'Vervangen', value: 'vervangen', cls: 'danger' }, { label: 'Samenvoegen', value: 'samenvoegen', cls: 'primary' },
    ]);
    if (!mode) return;
    await db.importAll(data, mode);
    toast('Back-up teruggezet');
    applyTheme(await db.getSetting('thema', 'auto'));
    go('#/');
  } catch (e) { toast(e.message, 4000); }
}

/** Een ruwe GolfCore-baan opslaan; Ternesse krijgt beide layouts als favoriet. */
export async function importGolfCoreCourse(raw, { favoriet } = {}) {
  const oud = await db.get('banen', raw.slug);
  const b = fromGolfCore(raw);
  b.favoriet = oud?.favoriet ?? favoriet ?? (raw.slug === 'ternesse-golf-country-club' ? b.layouts.map((l) => l.naam) : []);
  if (oud?.aangepast) {
    const { mergeRefreshed } = await import('./core/course.js');
    return db.put('banen', mergeRefreshed(oud, b));
  }
  return db.put('banen', b);
}

export function applyTheme(t) {
  document.documentElement.dataset.theme = t === 'licht' ? 'light' : t === 'donker' ? 'dark' : '';
}

async function init() {
  applyTheme(await db.getSetting('thema', 'auto'));
  db.persist();
  const spelers = await db.all('spelers');
  if (!spelers.length) {
    await db.put('spelers', { id: uid(), naam: 'Ik', hi: 18, geslacht: 'M', standaardTee: 'White|M', mij: true });
  }
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Nieuwe versie geïnstalleerd: herstart de app om ze te gebruiken.', 5000);
        });
      });
    }).catch(() => {});
  }
}

init();
