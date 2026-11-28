// Ronde starten en het score-scherm (het belangrijkste scherm).
import * as db from '../db.js';
import { render, esc, go, toast, ask, uid, parseNum } from '../ui.js';
import { teeHoles, holeOrder, teeLabel } from '../core/course.js';
import { formatHcp, parseHcp, DEFAULT_ALLOWANCES } from '../core/handicap.js';
import { assignHandicaps, evaluate, SPELVORMEN, playerHoles, holePoints, teams } from '../core/round.js';
import { isPlayed } from '../core/scoring.js';
import { haversine } from '../core/geo.js';
import { gpsStart, gpsStop, wakeLockOn, buzz, gpsLast } from '../device.js';
import { greensId, bronLink } from './banen.js';

// ================= Ronde starten =================

function defaultTee(layout, speler) {
  const [naam, g] = (speler.standaardTee || '').split('|');
  let i = layout.tees.findIndex((t) => t.naam === naam && (!g || t.geslacht === g));
  if (i < 0) i = layout.tees.findIndex((t) => t.geslacht === speler.geslacht);
  return Math.max(0, i);
}

export async function startView(baanId, layoutIdx) {
  const banen = (await db.all('banen')).sort((a, b) => (b.favoriet?.length || 0) - (a.favoriet?.length || 0));
  if (!banen.length) {
    render('Nieuwe ronde', '<p>Nog geen banen. Importeer de Ternesse-seed (Instellingen → Importeren) of zoek een baan.</p><a class="btn primary big block" href="#/zoeken">Baan zoeken</a>', { back: '#/' });
    return;
  }
  const opgeslagen = await db.all('spelers');
  const mij = opgeslagen.find((s) => s.mij) || opgeslagen[0];
  const allowances = { ...DEFAULT_ALLOWANCES, ...(await db.getSetting('allowances', {})) };
  const cfg = {
    baan: banen.find((b) => b.id === baanId) || banen[0],
    li: +layoutIdx || 0,
    spelvorm: (await db.getSetting('laatsteSpelvorm', 'stableford')),
    aantal: null,
    start: 1,
    spelers: mij ? [{ ...mij, team: 0 }] : [],
  };

  const layout = () => cfg.baan.layouts[cfg.li] || cfg.baan.layouts[0];
  const ensureTees = () => cfg.spelers.forEach((s) => { if (s.ti == null || s.ti >= layout().tees.length) s.ti = defaultTee(layout(), s); });

  function preview() {
    // Bouw een tijdelijke ronde om CH/PH live te tonen.
    const r = bouwRonde(cfg, allowances);
    try { assignHandicaps(r); } catch { /* onvolledig */ }
    return r;
  }

  function draw() {
    ensureTees();
    const L = layout();
    const n = L.holes.length;
    if (cfg.aantal == null || cfg.aantal > n) cfg.aantal = n >= 18 ? 18 : n;
    const r = preview();
    const nodig = cfg.spelvorm === 'match' ? 2 : cfg.spelvorm === 'fourball' ? 4 : null;
    const nietGekozen = opgeslagen.filter((s) => !cfg.spelers.some((x) => x.id === s.id));
    const el = render('Nieuwe ronde', `
      <label class="field"><span>Baan</span><select id="baan">${banen.map((b) => `<option value="${esc(b.id)}" ${b.id === cfg.baan.id ? 'selected' : ''}>${esc(b.naam)}</option>`).join('')}</select></label>
      <div class="seg">${cfg.baan.layouts.map((l, i) => `<button data-li="${i}" class="${i === cfg.li ? 'on' : ''}">${esc(l.naam)} <small>par ${l.par ?? '?'}</small></button>`).join('')}</div>
      <h3>Spelvorm</h3>
      <div class="seg wrap">${Object.entries(SPELVORMEN).map(([k, v]) => `<button data-sv="${k}" class="${k === cfg.spelvorm ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="grid2">
        <div><h3>Holes</h3><div class="seg">${[9, 18].filter((x) => x <= n).map((x) => `<button data-n="${x}" class="${x === cfg.aantal ? 'on' : ''}">${x}</button>`).join('')}</div></div>
        <div><h3>Starthole</h3><select id="start">${L.holes.map((h) => `<option ${h.nr === cfg.start ? 'selected' : ''}>${h.nr}</option>`).join('')}</select></div>
      </div>
      <h3>Spelers ${nodig ? `<small class="muted">(${nodig} nodig)</small>` : '<small class="muted">(1 tot 4)</small>'}</h3>
      ${cfg.spelers.map((s, i) => {
        const rs = r.spelers[i] || {};
        return `<div class="card">
          <div class="row between"><strong>${esc(s.naam)}${s.gast ? ' <span class="pill">gast</span>' : ''}</strong>
            <button class="btn small-btn" data-del="${i}" aria-label="Verwijder">✕</button></div>
          <div class="grid2">
            <label class="field"><span>HCP index</span><input data-hi="${i}" inputmode="decimal" value="${formatHcp(s.hi, 1)}"></label>
            <label class="field"><span>Tee</span><select data-tee="${i}">${L.tees.map((t, k) => `<option value="${k}" ${k === s.ti ? 'selected' : ''}>${esc(teeLabel(t))}</option>`).join('')}</select></label>
          </div>
          <div class="grid2">
            <label class="field"><span>Course hcp manueel</span><input data-ch="${i}" inputmode="numeric" placeholder="auto" value="${s.chManueel ?? ''}"></label>
            ${cfg.spelvorm === 'fourball' ? `<label class="field"><span>Team</span><select data-team="${i}"><option value="0" ${s.team === 0 ? 'selected' : ''}>A</option><option value="1" ${s.team === 1 ? 'selected' : ''}>B</option></select></label>` : '<div></div>'}
          </div>
          <div class="small muted">CH ${formatHcp(rs.ch)} · PH ${formatHcp(rs.ph)}${rs.matchHcp != null ? ` · krijgt ${rs.matchHcp}` : ''} — ${esc(rs.chRegel || '')}</div>
        </div>`;
      }).join('')}
      ${cfg.spelers.length < 4 ? `
        <div class="chips">${nietGekozen.map((s) => `<button class="chip" data-add="${s.id}">+ ${esc(s.naam)}</button>`).join('')}
        <button class="chip" id="gast">+ Gast</button></div>` : ''}
      <p class="muted small">Allowance: ${Math.round((allowances[cfg.spelvorm] ?? 1) * 100)} % (aan te passen in Instellingen)</p>
      ${r.spelers.some((s) => s.holes.some((h) => h.siUitReferentie)) ? '<p class="warn small">Een gekozen tee heeft geen eigen stroke index: de referentiekaart van de layout wordt gebruikt.</p>' : ''}
      <button class="btn primary big block" id="go">Start ronde</button>
      <div class="center">${bronLink(cfg.baan)}</div>
    `, { back: '#/', nav: false });

    el.querySelector('#baan').onchange = (e) => { cfg.baan = banen.find((b) => b.id === e.target.value); cfg.li = 0; cfg.start = 1; cfg.aantal = null; cfg.spelers.forEach((s) => (s.ti = null)); draw(); };
    el.querySelectorAll('[data-li]').forEach((b) => (b.onclick = () => { cfg.li = +b.dataset.li; cfg.start = 1; cfg.aantal = null; cfg.spelers.forEach((s) => (s.ti = null)); draw(); }));
    el.querySelectorAll('[data-sv]').forEach((b) => (b.onclick = () => { cfg.spelvorm = b.dataset.sv; draw(); }));
    el.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { cfg.aantal = +b.dataset.n; draw(); }));
    el.querySelector('#start').onchange = (e) => { cfg.start = +e.target.value; draw(); };
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { cfg.spelers.splice(+b.dataset.del, 1); draw(); }));
    el.querySelectorAll('[data-hi]').forEach((x) => (x.onchange = () => { const v = parseHcp(x.value); if (v != null) cfg.spelers[+x.dataset.hi].hi = v; draw(); }));
    el.querySelectorAll('[data-tee]').forEach((x) => (x.onchange = () => { cfg.spelers[+x.dataset.tee].ti = +x.value; draw(); }));
    el.querySelectorAll('[data-ch]').forEach((x) => (x.onchange = () => { cfg.spelers[+x.dataset.ch].chManueel = parseNum(x.value); draw(); }));
    el.querySelectorAll('[data-team]').forEach((x) => (x.onchange = () => { cfg.spelers[+x.dataset.team].team = +x.value; draw(); }));
    el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
      const s = opgeslagen.find((x) => x.id === b.dataset.add);
      cfg.spelers.push({ ...s, team: cfg.spelers.length < 2 ? 0 : 1 });
      draw();
    }));
    el.querySelector('#gast')?.addEventListener('click', () => gastDialoog(cfg, draw));
    el.querySelector('#go').onclick = async () => {
      if (!cfg.spelers.length) return toast('Kies minstens één speler');
      if (nodig && cfg.spelers.length !== nodig) return toast(`${SPELVORMEN[cfg.spelvorm]} vraagt ${nodig} spelers`);
      if (cfg.spelvorm === 'fourball') {
        const [A, B] = [0, 1].map((t) => cfg.spelers.filter((s) => s.team === t).length);
        if (A !== 2 || B !== 2) return toast('Fourball: 2 spelers in team A en 2 in team B');
      }
      if (!layout().tees.length) return toast('Deze layout heeft geen tees');
      const ronde = assignHandicaps(bouwRonde(cfg, allowances));
      await db.put('rondes', ronde);
      await db.setSetting('laatsteSpelvorm', cfg.spelvorm);
      go(`#/ronde/${ronde.id}`);
    };
  }
  draw();
}

function gastDialoog(cfg, done) {
  const d = document.getElementById('dialog');
  d.innerHTML = `<form method="dialog">
    <h3>Gastspeler</h3>
    <label class="field"><span>Naam</span><input name="naam" required></label>
    <label class="field"><span>Handicap index</span><input name="hi" inputmode="decimal" value="36"></label>
    <label class="field"><span>Geslacht</span><select name="g"><option value="M">Heer</option><option value="F">Dame</option></select></label>
    <label class="check"><input type="checkbox" name="bewaar"> Bewaren als flightgenoot</label>
    <div class="dlg-btns"><button class="btn" value="x" formnovalidate>Annuleren</button><button class="btn primary" value="ok">Toevoegen</button></div></form>`;
  d.returnValue = '';
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const f = new FormData(d.querySelector('form'));
    const s = { id: uid(), naam: f.get('naam').trim() || 'Gast', hi: parseHcp(f.get('hi')) ?? 36, geslacht: f.get('g'), standaardTee: '' };
    if (f.get('bewaar') === 'on') await db.put('spelers', s); else s.gast = true;
    cfg.spelers.push({ ...s, team: cfg.spelers.length < 2 ? 0 : 1 });
    done();
  };
  d.showModal();
}

/** Maakt het rondeobject met een momentopname van de tees (latere baanwijzigingen veranderen de historiek niet). */
function bouwRonde(cfg, allowances) {
  const L = cfg.baan.layouts[cfg.li];
  const nrs = L.holes.map((h) => h.nr);
  const volgorde = holeOrder(nrs, cfg.start, cfg.aantal || nrs.length);
  return {
    id: uid(),
    datum: new Date().toISOString(),
    status: 'bezig',
    baanId: cfg.baan.id, baanNaam: cfg.baan.naam, baanUrl: cfg.baan.url || null,
    layoutIdx: cfg.li, layoutNaam: L.naam, layoutHoles: L.holes.length,
    aantalHoles: volgorde.length, startHole: cfg.start, volgorde,
    spelvorm: cfg.spelvorm, allowances,
    huidig: 0,
    spelers: cfg.spelers.map((s) => {
      const t = L.tees[s.ti ?? 0] || {};
      return {
        id: s.id, naam: s.naam, hi: s.hi, geslacht: s.geslacht, gast: !!s.gast, mij: !!s.mij, team: s.team ?? 0,
        chManueel: s.chManueel ?? null,
        teeNaam: teeLabel(t),
        tee: { rating: t.rating ?? null, slope: t.slope ?? null, par: t.par ?? L.par, nines: t.nines || null },
        holes: teeHoles(L, t),
      };
    }),
    scores: cfg.spelers.map(() => ({})),
  };
}

// ================= Score-invoer =================

export async function scoreView(id, idxStr) {
  const ronde = await db.get('rondes', id);
  if (!ronde) return go('#/');
  let idx = idxStr != null ? +idxStr : ronde.huidig || 0;
  idx = Math.max(0, Math.min(idx, ronde.volgorde.length - 1));
  let actief = ronde.actief ?? 0;
  const greensRec = (await db.get('greens', greensId(ronde.baanId, ronde.layoutNaam))) || { id: greensId(ronde.baanId, ronde.layoutNaam), holes: {} };
  let pos = gpsLast();
  let gpsFout = null;
  let meting = null; // startpunt van "slag gemeten"
  const kanOprapen = ronde.spelvorm !== 'stroke';

  const save = () => db.put('rondes', ronde);
  const nr = () => ronde.volgorde[idx];
  const sc = (i) => (ronde.scores[i][nr()] ||= { slagen: 0, putts: 0, opgeraapt: false });

  function hdr() {
    const h = playerHoles(ronde, actief)[idx];
    return `<button class="holehdr" id="holes">
      <span class="holenr">Hole ${h.hole}</span>
      <span>Par <b>${h.par}</b></span><span>SI <b>${h.si ?? '–'}${h.siUitReferentie ? '*' : ''}</b></span>
      <span><b>${h.afstand ?? '–'}</b> m</span>
      <span class="muted small">${idx + 1}/${ronde.volgorde.length} ▾</span></button>`;
  }

  function gpsHtml() {
    const g = greensRec.holes[nr()];
    const acc = pos ? Math.round(pos.acc) : null;
    const d = (p) => (pos && p ? Math.round(haversine(pos, p)) : '–');
    const accHtml = gpsFout ? `<span class="warn">${esc(gpsFout)}</span>`
      : pos ? `<span class="${acc > 15 ? 'warn' : 'muted'}">GPS ±${acc} m${acc > 15 ? ' – onnauwkeurig' : ''}</span>` : '<span class="muted">GPS zoeken…</span>';
    const met = meting && pos ? `<div class="meting">Slag: <b>${Math.round(haversine(meting, pos))} m</b> <button class="btn small-btn" data-a="meetstop">Stop</button></div>` : '';
    if (!g?.middle) {
      return `<div class="gps">${accHtml}
        <p class="small">Geen green-coördinaten voor deze hole.</p>
        <div class="grid2"><button class="btn" data-a="opgreen">Ik sta op de green: midden opslaan</button>
        <button class="btn" data-a="kaart">Kaart</button></div>${met}</div>`;
    }
    return `<div class="gps">
      <div class="dist"><div><small>Voor</small><b>${d(g.front)}</b></div><div class="mid"><small>Midden</small><b>${d(g.middle)}</b></div><div><small>Achter</small><b>${d(g.back)}</b></div></div>
      <div class="row between">${accHtml}<span>
        <button class="btn small-btn" data-a="meet">${meting ? 'Herstart meting' : 'Meet slag'}</button>
        <button class="btn small-btn" data-a="kaart">Kaart</button></span></div>${met}</div>`;
  }

  function playersHtml() {
    const ev = evaluate(ronde);
    const [A] = ronde.spelvorm === 'fourball' ? teams(ronde) : [[0]];
    return ronde.spelers.map((sp, i) => {
      const s = ronde.scores[i][nr()] || { slagen: 0, putts: 0 };
      const extra = sp.slagen?.[nr()] || 0;
      const t = ev.spelers[i];
      let live;
      if (ronde.spelvorm === 'stableford') live = `<b>${t.punten}</b> pt${isPlayed(s) ? ` (deze hole ${holePoints(ronde, i, nr())})` : ''}`;
      else if (ronde.spelvorm === 'stroke') live = `Bruto <b>${t.bruto}</b> (${t.tovPar >= 0 ? '+' : ''}${t.tovPar}) · Netto <b>${t.netto}</b>`;
      else if (ev.match) live = `<b>${esc(ev.match.tekst[ronde.spelvorm === 'fourball' ? (A.includes(i) ? 0 : 1) : i])}</b>`;
      else live = '';
      const bol = extra > 0 ? '●'.repeat(Math.min(extra, 4)) : extra < 0 ? '−' + -extra : '';
      return `<div class="player ${i === actief ? 'on' : ''}" data-p="${i}">
        <div class="pinfo">
          <div class="pname">${esc(sp.naam)} <span class="dots" title="extra slagen">${bol}</span>${ronde.spelvorm === 'fourball' ? ` <span class="pill">${A.includes(i) ? 'A' : 'B'}</span>` : ''}</div>
          <div class="plive small">${live} · tot. ${t.bruto}${t.opgeraapt ? ` (${t.opgeraapt}× opgeraapt)` : ''}</div>
          <div class="putts">Putts <button class="btn mini" data-a="putt-" data-i="${i}">−</button><b>${s.putts || 0}</b><button class="btn mini" data-a="putt+" data-i="${i}">+</button>
            ${kanOprapen ? `<button class="btn mini ${s.opgeraapt ? 'on' : ''}" data-a="op" data-i="${i}">${s.opgeraapt ? 'Opgeraapt ✓' : 'Oprapen'}</button>` : ''}</div>
        </div>
        <div class="count">
          <button class="btn minus" data-a="min" data-i="${i}" aria-label="min één slag">−1</button>
          <div class="strokes ${s.opgeraapt ? 'picked' : ''}">${s.opgeraapt ? 'X' : s.slagen || 0}</div>
          <button class="btn plus" data-a="plus" data-i="${i}" aria-label="plus één slag">+1</button>
        </div>
      </div>`;
    }).join('');
  }

  const laatste = () => idx === ronde.volgorde.length - 1;

  function draw() {
    const el = render(`${ronde.baanNaam}`, `
      <div id="hdr">${hdr()}</div>
      <div id="gps">${gpsHtml()}</div>
      <div id="players">${playersHtml()}</div>
      <div class="bottombar">
        <button class="btn big" data-a="vorige" ${idx === 0 ? 'disabled' : ''}>◀</button>
        <button class="btn big" data-a="menu">⋯</button>
        <button class="btn primary big grow" data-a="volgende">${laatste() ? 'Ronde afronden' : 'Volgende hole ▶'}</button>
      </div>`, { back: '#/', nav: false });
    el.onclick = onClick;
  }
  const upd = (sel, html) => { const x = document.getElementById(sel); if (x) x.innerHTML = html; };
  const refresh = () => { upd('players', playersHtml()); upd('hdr', hdr()); };

  async function naarHole(i) {
    idx = i;
    ronde.huidig = i;
    await save();
    history.replaceState(null, '', `#/ronde/${ronde.id}/${i}`);
    draw();
  }

  async function onClick(e) {
    const pEl = e.target.closest('[data-p]');
    const b = e.target.closest('[data-a]');
    if (pEl && !b) { actief = +pEl.dataset.p; ronde.actief = actief; save(); refresh(); return; }
    if (e.target.closest('#holes')) return holeKiezer();
    if (!b) return;
    const a = b.dataset.a, i = +b.dataset.i;
    if (['plus', 'min', 'putt+', 'putt-', 'op'].includes(a)) {
      const s = sc(i);
      if (a === 'plus') { s.slagen++; s.opgeraapt = false; }
      if (a === 'min') s.slagen = Math.max(0, s.slagen - 1);
      if (a === 'putt+') s.putts = (s.putts || 0) + 1;
      if (a === 'putt-') s.putts = Math.max(0, (s.putts || 0) - 1);
      if (a === 'op') s.opgeraapt = !s.opgeraapt;
      if (s.putts > s.slagen && !s.opgeraapt) s.slagen = s.putts; // putts zijn ook slagen
      actief = i;
      ronde.actief = i;
      buzz();
      await save(); // elke tik meteen bewaren
      refresh();
      return;
    }
    if (a === 'vorige') return naarHole(idx - 1);
    if (a === 'volgende') {
      const leeg = ronde.spelers.filter((_, k) => !isPlayed(ronde.scores[k][nr()]));
      if (leeg.length && !(await ask(`${leeg.map((s) => s.naam).join(', ')} ${leeg.length > 1 ? 'hebben' : 'heeft'} nog 0 slagen op deze hole. Toch verder?`, [{ label: 'Terug', value: null }, { label: 'Verder', value: true, cls: 'primary' }]))) return;
      if (laatste()) {
        if (!(await ask('Ronde afronden? Je kan achteraf nog corrigeren.'))) return;
        ronde.status = 'klaar';
        await save();
        return go(`#/scorekaart/${ronde.id}`);
      }
      return naarHole(idx + 1);
    }
    if (a === 'menu') return menu();
    if (a === 'kaart') return go(`#/kaart/${encodeURIComponent(ronde.baanId)}/${ronde.layoutIdx}/${nr()}/${ronde.id}`);
    if (a === 'opgreen') {
      if (!pos) return toast('Nog geen GPS-positie');
      if (pos.acc > 15 && !(await ask(`GPS is onnauwkeurig (±${Math.round(pos.acc)} m). Toch opslaan?`))) return;
      greensRec.holes[nr()] = { ...(greensRec.holes[nr()] || {}), middle: { lat: pos.lat, lng: pos.lng }, bron: 'manueel' };
      await db.put('greens', greensRec);
      toast('Midden van de green opgeslagen');
      upd('gps', gpsHtml());
    }
    if (a === 'meet') { if (!pos) return toast('Nog geen GPS-positie'); meting = { lat: pos.lat, lng: pos.lng }; upd('gps', gpsHtml()); }
    if (a === 'meetstop') { meting = null; upd('gps', gpsHtml()); }
  }

  function holeKiezer() {
    const d = document.getElementById('dialog');
    d.innerHTML = `<form method="dialog"><h3>Naar hole</h3><div class="holegrid">${ronde.volgorde.map((h, k) => {
      const klaar = ronde.spelers.every((_, i) => isPlayed(ronde.scores[i][h]));
      return `<button class="btn ${k === idx ? 'primary' : klaar ? 'done' : ''}" value="${k}">${h}</button>`;
    }).join('')}</div><div class="dlg-btns"><button class="btn" value="">Sluiten</button></div></form>`;
    d.returnValue = '';
    d.onclose = () => { if (d.returnValue !== '') naarHole(+d.returnValue); };
    d.showModal();
  }

  async function menu() {
    const k = await ask('Ronde', [
      { label: 'Scorekaart bekijken', value: 'kaart' },
      { label: 'Ronde afronden', value: 'klaar', cls: 'primary' },
      { label: 'Ronde verwijderen', value: 'del', cls: 'danger' },
      { label: 'Sluiten', value: null },
    ]);
    if (k === 'kaart') go(`#/scorekaart/${ronde.id}`);
    if (k === 'klaar') { ronde.status = 'klaar'; await save(); go(`#/scorekaart/${ronde.id}`); }
    if (k === 'del' && (await ask('Ronde definitief verwijderen?', [{ label: 'Annuleren', value: null }, { label: 'Verwijderen', value: true, cls: 'danger' }]))) {
      await db.del('rondes', ronde.id);
      go('#/');
    }
  }

  // GPS enkel op dit scherm en enkel als de app zichtbaar is (batterij).
  const onPos = (p, fout) => { if (p) { pos = p; gpsFout = null; } else gpsFout = fout; upd('gps', gpsHtml()); };
  const vis = () => (document.visibilityState === 'visible' ? gpsStart(onPos) : gpsStop());
  document.addEventListener('visibilitychange', vis);
  draw();
  gpsStart(onPos);
  wakeLockOn();
  return () => { document.removeEventListener('visibilitychange', vis); gpsStop(); };
}
