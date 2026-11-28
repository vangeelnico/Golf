// Banen: lijst, zoeken & downloaden, detail en bewerken.
import * as db from '../db.js';
import { render, esc, go, toast, ask, fmtDatum, parseNum } from '../ui.js';
import { zoekBanen, haalBaan, haalOsmGreens } from '../api.js';
import { teeLabel, teeHoles } from '../core/course.js';
import { pickGreens } from '../core/geo.js';
import { importGolfCoreCourse } from '../app.js';

export const greensId = (baanId, layoutNaam) => `${baanId}|${layoutNaam}`;

export function bronLink(b) {
  return b.url ? `<a class="small" href="${esc(b.url)}" target="_blank" rel="noopener">Course data by GolfCore</a>` : '';
}

export async function banenView() {
  const banen = (await db.all('banen')).sort((a, b) => (b.favoriet?.length || 0) - (a.favoriet?.length || 0) || a.naam.localeCompare(b.naam));
  render('Banen', `
    <a class="btn primary big block" href="#/zoeken">Baan zoeken &amp; downloaden</a>
    ${banen.map((b) => `
      <a class="card" href="#/baan/${encodeURIComponent(b.id)}">
        <div class="row between"><strong>${b.favoriet?.length ? '★ ' : ''}${esc(b.naam)}</strong><span class="muted">${esc(b.plaats)}</span></div>
        <div class="muted small">${b.layouts.map((l) => `${esc(l.naam)} (par ${l.par ?? '?'})`).join(' · ')}</div>
      </a>`).join('') || '<p class="muted">Nog geen banen opgeslagen.</p>'}
  `, { back: '#/' });
}

export async function zoekView() {
  const el = render('Baan zoeken', `
    <form id="f" class="row">
      <input name="q" type="search" placeholder="Naam of plaats, bv. Rinkven" autocomplete="off" required minlength="2" class="grow">
      <button class="btn primary">Zoek</button>
    </form>
    <p class="muted small">Elke zoekopdracht en download telt mee voor het gratis GolfCore-quotum (de Worker weigert boven 450 per maand). Herhaalde zoekopdrachten komen uit de cache.</p>
    <div id="res"></div>`, { back: '#/banen' });
  const res = el.querySelector('#res');
  el.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get('q').trim();
    res.innerHTML = '<p class="muted">Zoeken…</p>';
    try {
      const { data, quota } = await zoekBanen(q);
      const lijst = data.courses || [];
      const bestaand = new Set((await db.all('banen')).map((b) => b.id));
      res.innerHTML = (lijst.map((c) => `
        <button class="card block left" data-slug="${esc(c.slug)}">
          <div class="row between"><strong>${esc(c.name)}</strong>${bestaand.has(c.slug) ? '<span class="pill">opgeslagen</span>' : ''}</div>
          <div class="muted small">${esc([c.city, c.region, (c.country || '').toUpperCase()].filter(Boolean).join(', '))} · ${c.hole_count ?? '?'} holes${c.par_total ? ' · par ' + c.par_total : ''}${c.coverage?.scorecard ? '' : ' · <b>geen scorekaart</b>'}</div>
        </button>`).join('') || '<p class="muted">Niets gevonden.</p>') + (quota ? `<p class="muted small">Quotum deze maand: ${esc(quota)}</p>` : '');
    } catch (err) { res.innerHTML = `<p class="warn">${esc(err.message)}</p>`; }
  };
  res.onclick = async (e) => {
    const btn = e.target.closest('[data-slug]');
    if (!btn) return;
    const slug = btn.dataset.slug;
    if (await db.get('banen', slug)) return go(`#/baan/${encodeURIComponent(slug)}`);
    btn.disabled = true;
    toast('Scorekaart downloaden…');
    try {
      const { data } = await haalBaan(slug);
      await importGolfCoreCourse(data, { favoriet: [] });
      toast('Opgeslagen');
      go(`#/baan/${encodeURIComponent(slug)}`);
    } catch (err) { toast(err.message, 4000); btn.disabled = false; }
  };
}

export async function baanView(id, state = {}) {
  const b = await db.get('banen', id);
  if (!b) return go('#/banen');
  const li = Math.min(state.li ?? (+sessionStorage.getItem('li:' + id) || 0), b.layouts.length - 1);
  const L = b.layouts[li];
  const ti = Math.min(state.ti ?? (+sessionStorage.getItem('ti:' + id) || 0), Math.max(0, L.tees.length - 1));
  const T = L.tees[ti];
  const greens = (await db.get('greens', greensId(b.id, L.naam)))?.holes || {};
  const holes = teeHoles(L, T);
  const isFav = (b.favoriet || []).includes(L.naam);
  const missendSi = holes.some((h) => h.siUitReferentie || h.si == null);
  const n9 = T?.nines || {};

  const el = render(b.naam, `
    <div class="card">
      <div class="muted">${esc([b.plaats, b.regio].filter(Boolean).join(', '))}${b.opgehaald ? ' · opgehaald ' + fmtDatum(b.opgehaald) : ''}</div>
      <div class="row between">${bronLink(b)}
      ${b.bron === 'golfcore' ? '<button class="btn small-btn" id="refresh">Vernieuwen</button>' : ''}</div>
    </div>
    <div class="seg">${b.layouts.map((l, i) => `<button class="${i === li ? 'on' : ''}" data-li="${i}">${esc(l.naam)}</button>`).join('')}</div>
    <div class="row between"><span>Par ${L.par ?? '?'} · ${L.holes.length} holes</span>
      <button class="btn small-btn" id="fav">${isFav ? '★ Favoriet' : '☆ Favoriet'}</button></div>
    <a class="btn primary big block" href="#/nieuw/${encodeURIComponent(b.id)}/${li}">Ronde starten op ${esc(L.naam)}</a>
    ${L.tees.length ? `
    <label class="field"><span>Tee</span><select id="tee">${L.tees.map((t, i) => `<option value="${i}" ${i === ti ? 'selected' : ''}>${esc(teeLabel(t))} · ${t.afstand ?? '?'} m · CR ${t.rating ?? '–'} / slope ${t.slope ?? '–'}</option>`).join('')}</select></label>
    <form id="tf" class="card">
      <div class="grid3">
        <label class="field"><span>Course rating</span><input name="rating" inputmode="decimal" value="${T.rating ?? ''}" placeholder="ontbreekt"></label>
        <label class="field"><span>Slope</span><input name="slope" inputmode="numeric" value="${T.slope ?? ''}" placeholder="ontbreekt"></label>
        <label class="field"><span>Par</span><input name="par" inputmode="numeric" value="${T.par ?? ''}"></label>
      </div>
      ${L.holes.length >= 18 ? `
      <details><summary>9-holes ratings (optioneel)</summary>
        <div class="grid2">
          <label class="field"><span>Voor 9: CR</span><input name="f_rating" inputmode="decimal" value="${n9.front?.rating ?? ''}"></label>
          <label class="field"><span>Voor 9: slope</span><input name="f_slope" inputmode="numeric" value="${n9.front?.slope ?? ''}"></label>
          <label class="field"><span>Achter 9: CR</span><input name="b_rating" inputmode="decimal" value="${n9.back?.rating ?? ''}"></label>
          <label class="field"><span>Achter 9: slope</span><input name="b_slope" inputmode="numeric" value="${n9.back?.slope ?? ''}"></label>
        </div></details>` : ''}
      ${missendSi ? `<p class="warn small">Deze tee heeft niet voor elke hole een stroke index. De referentiekaart van de layout wordt gebruikt (gemarkeerd met *). Controleer en sla op.</p>` : ''}
      <table class="holes"><thead><tr><th>Hole</th><th>Par</th><th>SI</th><th>m</th><th>Green</th></tr></thead><tbody>
        ${holes.map((h) => `<tr>
          <td>${h.nr}</td>
          <td><input name="par_${h.nr}" inputmode="numeric" value="${h.par ?? ''}"></td>
          <td><input name="si_${h.nr}" inputmode="numeric" value="${h.si ?? ''}" class="${h.siUitReferentie ? 'ref' : ''}">${h.siUitReferentie ? '*' : ''}</td>
          <td>${h.afstand ?? '–'}</td>
          <td><a href="#/kaart/${encodeURIComponent(b.id)}/${li}/${h.nr}">${greens[h.nr]?.middle ? (greens[h.nr].bron === 'osm' ? 'OSM' : '✓') : 'zet'}</a></td>
        </tr>`).join('')}
      </tbody></table>
      <button class="btn primary big block">Tee opslaan</button>
    </form>` : '<p class="warn">Deze layout heeft geen tees in GolfCore.</p>'}
    <div class="card">
      <h3>Greens (GPS)</h3>
      <p class="muted small">${Object.values(greens).filter((g) => g.middle).length} van ${L.holes.length} greens bekend. Haal ze gratis uit OpenStreetMap of duid ze aan op de kaart.</p>
      <button class="btn big block" id="osm">Greens ophalen uit OpenStreetMap</button>
    </div>
    <button class="btn danger block" id="del">Baan verwijderen</button>
  `, { back: '#/banen' });

  el.querySelectorAll('[data-li]').forEach((x) => (x.onclick = () => { sessionStorage.setItem('li:' + id, x.dataset.li); sessionStorage.setItem('ti:' + id, 0); baanView(id); }));
  el.querySelector('#tee')?.addEventListener('change', (e) => { sessionStorage.setItem('ti:' + id, e.target.value); baanView(id); });
  el.querySelector('#fav').onclick = async () => {
    const f = new Set(b.favoriet || []);
    f.has(L.naam) ? f.delete(L.naam) : f.add(L.naam);
    b.favoriet = [...f];
    await db.put('banen', b);
    baanView(id);
  };

  el.querySelector('#tf')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const base = `layouts.${li}.tees.${ti}`;
    b.aangepast ||= {};
    const set = (pad, v) => {
      const keys = pad.split('.');
      let o = b;
      for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
      if (o[keys.at(-1)] !== v) { o[keys.at(-1)] = v; b.aangepast[pad] = v; }
    };
    set(`${base}.rating`, parseNum(f.get('rating')));
    set(`${base}.slope`, parseNum(f.get('slope')));
    set(`${base}.par`, parseNum(f.get('par')));
    if (f.has('f_rating')) {
      const nine = (k) => {
        const r = parseNum(f.get(k + '_rating')), s = parseNum(f.get(k + '_slope'));
        return r != null && s != null ? { rating: r, slope: s } : null;
      };
      T.nines = { front: nine('f'), back: nine('b') };
      b.aangepast[`${base}.nines`] = T.nines;
    }
    // Holes: als de tee geen eigen holedata heeft, maken we ze aan op basis van de referentiekaart.
    if (!T.holes.length) T.holes = L.holes.map((h) => ({ nr: h.nr, par: h.par, si: h.si, afstand: null }));
    T.holes.forEach((h, k) => {
      const p = parseNum(f.get('par_' + h.nr)), s = parseNum(f.get('si_' + h.nr));
      if (p != null) set(`${base}.holes.${k}.par`, p);
      if (s != null) set(`${base}.holes.${k}.si`, s);
    });
    const sis = T.holes.map((h) => h.si).filter((x) => x != null);
    if (new Set(sis).size !== sis.length) toast('Let op: een stroke index komt dubbel voor.', 4000);
    else toast('Tee opgeslagen');
    await db.put('banen', b);
    baanView(id, { li, ti });
  });

  el.querySelector('#refresh')?.addEventListener('click', async () => {
    if (!(await ask('Scorekaart opnieuw downloaden bij GolfCore? Dit kost 1 request van je quotum. Je manuele aanpassingen blijven behouden.'))) return;
    try {
      const { data } = await haalBaan(b.slug, true);
      await importGolfCoreCourse(data);
      toast('Baan vernieuwd');
      baanView(id);
    } catch (err) { toast(err.message, 4000); }
  });

  el.querySelector('#osm').onclick = async (e) => {
    if (b.lat == null) return toast('Geen coördinaten voor deze baan.');
    e.target.disabled = true;
    e.target.textContent = 'Ophalen…';
    try {
      const kand = await haalOsmGreens(b.lat, b.lng);
      const ref = L.holes.map((h) => ({ nr: h.nr, afstand: holes.find((x) => x.nr === h.nr)?.afstand ?? null }));
      const { greens: nieuw, dubbel } = pickGreens(kand, ref);
      const rec = (await db.get('greens', greensId(b.id, L.naam))) || { id: greensId(b.id, L.naam), holes: {} };
      let n = 0;
      for (const [nr, g] of Object.entries(nieuw)) {
        if (rec.holes[nr]?.bron === 'manueel') continue; // manueel gaat voor
        rec.holes[nr] = g;
        n++;
      }
      await db.put('greens', rec);
      toast(n ? `${n} greens uit OSM opgeslagen${dubbel.length ? `. Controleer holes ${dubbel.join(', ')} op de kaart (meerdere kandidaten).` : ''}` : 'Geen bruikbare greens gevonden in OSM. Duid ze aan op de kaart.', 5000);
      baanView(id, { li, ti });
    } catch (err) { toast(err.message, 4000); e.target.disabled = false; }
  };

  el.querySelector('#del').onclick = async () => {
    if (!(await ask(`${b.naam} verwijderen? Rondes in je historiek blijven bewaard.`, [{ label: 'Annuleren', value: null }, { label: 'Verwijderen', value: true, cls: 'danger' }]))) return;
    await db.del('banen', b.id);
    go('#/banen');
  };
}
