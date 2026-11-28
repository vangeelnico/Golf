// Scorekaart na de ronde, resultaat per spelvorm en delen.
import * as db from '../db.js';
import { render, esc, go, toast, fmtDatum } from '../ui.js';
import { evaluate, ranking, playerHoles, holePoints, SPELVORMEN } from '../core/round.js';
import { scoreClass, isPlayed } from '../core/scoring.js';
import { formatHcp } from '../core/handicap.js';

/** Kolommen: holes gesorteerd op nummer, met OUT/IN-subtotalen bij 18 holes. */
function kolommen(ronde) {
  const nrs = [...ronde.volgorde].sort((a, b) => a - b);
  const out = nrs.filter((n) => n <= 9), inn = nrs.filter((n) => n > 9);
  if (ronde.layoutHoles < 18 || !out.length || !inn.length) return [...nrs.map((n) => ({ nr: n })), { sub: 'TOT', nrs }];
  return [...out.map((n) => ({ nr: n })), { sub: 'OUT', nrs: out }, ...inn.map((n) => ({ nr: n })), { sub: 'IN', nrs: inn }, { sub: 'TOT', nrs }];
}

export function cardData(ronde) {
  const ev = evaluate(ronde);
  const cols = kolommen(ronde);
  const holeInfo = new Map(playerHoles(ronde, 0).map((h) => [h.hole, h]));
  const spelers = ronde.spelers.map((sp, i) => {
    const sc = ronde.scores[i] || {};
    const cell = (c, fn) => (c.sub ? c.nrs.reduce((s, n) => s + (fn(n) || 0), 0) : fn(c.nr));
    const bruto = (n) => (isPlayed(sc[n]) && !sc[n].opgeraapt ? sc[n].slagen : null);
    return {
      naam: sp.naam,
      rows: {
        slagen: cols.map((c) => (c.sub ? cell(c, bruto) : sc[c.nr]?.opgeraapt ? 'X' : bruto(c.nr) ?? '')),
        klasse: cols.map((c) => (c.sub ? '' : scoreClass(sp.holes.find((h) => h.nr === c.nr)?.par, bruto(c.nr)))),
        extra: cols.map((c) => (c.sub ? '' : sp.slagen?.[c.nr] || 0)),
        punten: cols.map((c) => (c.sub ? cell(c, (n) => holePoints(ronde, i, n)) : isPlayed(sc[c.nr]) ? holePoints(ronde, i, c.nr) : '')),
        putts: cols.map((c) => (c.sub ? cell(c, (n) => (isPlayed(sc[n]) ? sc[n].putts : 0)) : isPlayed(sc[c.nr]) ? sc[c.nr].putts ?? 0 : '')),
      },
      totaal: ev.spelers[i],
    };
  });
  return {
    ev, cols, spelers,
    par: cols.map((c) => (c.sub ? c.nrs.reduce((s, n) => s + (holeInfo.get(n)?.par || 0), 0) : holeInfo.get(c.nr)?.par)),
    si: cols.map((c) => (c.sub ? '' : holeInfo.get(c.nr)?.si ?? '')),
  };
}

export function resultaatTekst(ronde, ev = evaluate(ronde)) {
  if (ev.match) return [ev.match.samenvatting];
  const r = ranking(ronde, ev);
  if (ronde.spelvorm === 'stableford') return r.map((s, k) => `${k + 1}. ${s.naam}: ${s.punten} pt (bruto ${s.bruto})`);
  return r.map((s, k) => `${k + 1}. ${s.naam}: netto ${s.netto} · bruto ${s.bruto} (${s.tovPar >= 0 ? '+' : ''}${s.tovPar})`);
}

export async function scorekaartView(id) {
  const ronde = await db.get('rondes', id);
  if (!ronde) return go('#/historiek');
  const d = cardData(ronde);
  const toonPunten = ronde.spelvorm !== 'stroke';
  const th = d.cols.map((c) => (c.sub ? `<th class="sub">${c.sub}</th>` : `<th><a href="#/ronde/${ronde.id}/${ronde.volgorde.indexOf(c.nr)}">${c.nr}</a></th>`)).join('');
  const row = (label, vals, cls = () => '') => `<tr><th class="lbl">${label}</th>${vals.map((v, k) => `<td class="${d.cols[k].sub ? 'sub' : ''} ${cls(k)}">${v ?? ''}</td>`).join('')}</tr>`;

  const el = render('Scorekaart', `
    <div class="card">
      <strong>${esc(ronde.baanNaam)} · ${esc(ronde.layoutNaam)}</strong>
      <div class="muted small">${fmtDatum(ronde.datum)} · ${esc(SPELVORMEN[ronde.spelvorm])} · ${ronde.aantalHoles} holes · allowance ${Math.round((ronde.allowanceGebruikt ?? 1) * 100)} %</div>
      <div class="result">${resultaatTekst(ronde, d.ev).map((t) => `<div>${esc(t)}</div>`).join('')}</div>
    </div>
    <div class="tablewrap"><table class="sc">
      <thead><tr><th class="lbl">Hole</th>${th}</tr></thead>
      <tbody>
        ${row('Par', d.par)}
        ${row('SI', d.si)}
        ${d.spelers.map((s, i) => `
          <tr class="pname"><th colspan="${d.cols.length + 1}">${esc(s.naam)} <span class="muted small">· ${esc(ronde.spelers[i].teeNaam)} · CH ${formatHcp(ronde.spelers[i].ch)} · PH ${formatHcp(ronde.spelers[i].matchHcp ?? ronde.spelers[i].ph)}</span></th></tr>
          ${row('Bruto', s.rows.slagen.map((v, k) => `${v}${s.rows.extra[k] > 0 ? `<sup>${'•'.repeat(Math.min(3, s.rows.extra[k]))}</sup>` : ''}`), (k) => s.rows.klasse[k])}
          ${toonPunten ? row('Stbl', s.rows.punten) : ''}
          ${row('Putts', s.rows.putts)}
          <tr><th class="lbl">Totaal</th><td colspan="${d.cols.length}" class="left small">Bruto ${s.totaal.bruto} · Netto ${s.totaal.netto} · ${s.totaal.punten} Stableford-pt · ${s.totaal.putts} putts</td></tr>
        `).join('')}
      </tbody></table></div>
    <div class="legend small"><span class="birdie">birdie</span><span class="par">par</span><span class="bogey">bogey</span><span class="double">dubbel+</span> · tik op een holenummer om te corrigeren</div>
    <div class="grid2">
      <button class="btn big" id="tekst">Deel als tekst</button>
      <button class="btn primary big" id="beeld">Deel als afbeelding</button>
    </div>
    ${ronde.status === 'bezig' ? `<a class="btn big block" href="#/ronde/${ronde.id}">Verder spelen</a>` : ''}
    <div class="center small">${ronde.baanUrl ? `<a href="${esc(ronde.baanUrl)}" target="_blank" rel="noopener">Course data by GolfCore</a>` : ''}</div>
  `, { back: '#/historiek' });

  el.querySelector('#tekst').onclick = () => deelTekst(ronde, d);
  el.querySelector('#beeld').onclick = () => deelBeeld(ronde, d);
}

function tekst(ronde, d) {
  const lines = [`⛳ ${ronde.baanNaam} – ${ronde.layoutNaam}`, `${fmtDatum(ronde.datum)} · ${SPELVORMEN[ronde.spelvorm]}`, '', ...resultaatTekst(ronde, d.ev), ''];
  d.spelers.forEach((s) => {
    lines.push(`${s.naam}: ${d.cols.filter((c) => !c.sub).map((c, k) => s.rows.slagen[d.cols.indexOf(c)] || '-').join(' ')}`);
  });
  lines.push('', 'Course data by GolfCore · golfcore.org');
  return lines.join('\n');
}

async function deelTekst(ronde, d) {
  const t = tekst(ronde, d);
  try {
    if (navigator.share) await navigator.share({ text: t });
    else { await navigator.clipboard.writeText(t); toast('Gekopieerd'); }
  } catch (e) { if (e.name !== 'AbortError') toast('Delen mislukt'); }
}

/** Tekent de scorekaart op een canvas (2× voor scherpte). */
export function tekenKaart(ronde, d) {
  const cw = 44, lw = 120, rh = 34, pad = 24;
  const rowsPer = ronde.spelvorm === 'stroke' ? 2 : 3;
  const w = pad * 2 + lw + d.cols.length * cw;
  const h = pad * 2 + 90 + rh * 3 + d.spelers.length * rh * (rowsPer + 1) + 40;
  const c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  const x = c.getContext('2d');
  x.scale(2, 2);
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#0b3d1e'; x.font = 'bold 22px system-ui, sans-serif';
  x.fillText(`${ronde.baanNaam} – ${ronde.layoutNaam}`, pad, pad + 20);
  x.font = '15px system-ui, sans-serif'; x.fillStyle = '#333';
  x.fillText(`${fmtDatum(ronde.datum)} · ${SPELVORMEN[ronde.spelvorm]} · ${resultaatTekst(ronde, d.ev)[0]}`, pad, pad + 46);
  let y = pad + 70;
  const kleuren = { ace: '#f9a825', eagle: '#f9a825', birdie: '#c62828', par: '#ffffff', bogey: '#bbdefb', double: '#1565c0' };
  const rij = (label, vals, opts = {}) => {
    x.fillStyle = opts.bg || '#fff'; x.fillRect(pad, y, w - pad * 2, rh);
    x.fillStyle = '#000'; x.font = (opts.bold ? 'bold ' : '') + '14px system-ui, sans-serif';
    x.textAlign = 'left'; x.fillText(label, pad + 6, y + 22);
    x.textAlign = 'center';
    vals.forEach((v, k) => {
      const cx = pad + lw + k * cw;
      const kl = opts.klasse?.[k];
      if (kl && kleuren[kl]) {
        x.fillStyle = kleuren[kl]; x.fillRect(cx + 3, y + 4, cw - 6, rh - 8);
        x.fillStyle = kl === 'double' || kl === 'birdie' ? '#fff' : '#000';
      } else x.fillStyle = d.cols[k].sub ? '#0b3d1e' : '#000';
      x.font = (d.cols[k].sub || opts.bold ? 'bold ' : '') + '14px system-ui, sans-serif';
      x.fillText(String(v ?? ''), cx + cw / 2, y + 22);
    });
    x.strokeStyle = '#ddd'; x.beginPath(); x.moveTo(pad, y + rh); x.lineTo(w - pad, y + rh); x.stroke();
    y += rh;
  };
  rij('Hole', d.cols.map((c) => c.sub || c.nr), { bg: '#0b3d1e10', bold: true });
  rij('Par', d.par);
  rij('SI', d.si);
  d.spelers.forEach((s) => {
    x.fillStyle = '#0b3d1e'; x.textAlign = 'left'; x.font = 'bold 15px system-ui, sans-serif';
    x.fillText(`${s.naam} – bruto ${s.totaal.bruto}, netto ${s.totaal.netto}${ronde.spelvorm !== 'stroke' ? `, ${s.totaal.punten} pt` : ''}`, pad + 6, y + 23);
    y += rh;
    rij('Bruto', s.rows.slagen, { klasse: s.rows.klasse });
    if (ronde.spelvorm !== 'stroke') rij('Stbl', s.rows.punten);
    rij('Putts', s.rows.putts);
  });
  x.textAlign = 'left'; x.fillStyle = '#666'; x.font = '12px system-ui, sans-serif';
  x.fillText('Course data by GolfCore · golfcore.org', pad, h - pad + 4);
  return c;
}

async function deelBeeld(ronde, d) {
  const c = tekenKaart(ronde, d);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], `scorekaart-${ronde.datum.slice(0, 10)}.png`, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: tekst(ronde, d) });
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
  a.click();
}
