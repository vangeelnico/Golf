// Historiek van rondes + eenvoudige statistieken.
import * as db from '../db.js';
import { render, esc, fmtDatum, nl } from '../ui.js';
import { stats } from '../core/stats.js';
import { SPELVORMEN } from '../core/round.js';
import { resultaatTekst } from './scorekaart.js';

function verloopSvg(v) {
  // Eén reeks (Stableford-punten per ronde), dus geen legende: de titel benoemt ze.
  if (v.length < 2) return '';
  const W = 320, H = 120, padB = 18, padT = 14;
  const max = Math.max(...v.map((x) => x.punten), 36);
  const bw = Math.min(24, (W / v.length) * 0.6);
  const step = W / v.length;
  const y = (p) => H - padB - ((H - padB - padT) * p) / max;
  const ref = y(36);
  return `<figure class="chart"><figcaption class="small">Stableford-punten, laatste ${v.length} rondes</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Verloop Stableford-punten">
      <line x1="0" x2="${W}" y1="${ref}" y2="${ref}" class="grid"/><text x="${W - 2}" y="${ref - 3}" class="axis" text-anchor="end">36</text>
      ${v.map((x, k) => {
        const px = k * step + (step - bw) / 2, top = y(x.punten), h = H - padB - top;
        return `<g><title>${fmtDatum(x.datum)} · ${esc(x.baan)} · ${x.punten} pt (${x.holes} holes)</title>
          <rect x="${px - 4}" y="${padT}" width="${bw + 8}" height="${H - padB - padT}" fill="transparent"/>
          <path class="bar" d="M${px},${H - padB} V${top + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - padB} Z"/>
          ${k === v.length - 1 || x.punten === Math.max(...v.map((z) => z.punten)) ? `<text x="${px + bw / 2}" y="${top - 3}" class="val" text-anchor="middle">${x.punten}</text>` : ''}</g>`;
      }).join('')}
      <line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" class="base"/>
    </svg></figure>`;
}

export async function historiekView() {
  const rondes = (await db.all('rondes')).sort((a, b) => b.datum.localeCompare(a.datum));
  const s = stats(rondes);
  render('Historiek', `
    <div class="card">
      <h3>Mijn statistieken <small class="muted">(${s.aantal} volledige rondes)</small></h3>
      ${s.perBaan.length ? `<table class="stats"><thead><tr><th>Baan</th><th>#</th><th>Gem. bruto</th><th>Gem. Stbl</th></tr></thead><tbody>
        ${s.perBaan.map((g) => `<tr><td>${esc(g.baan)}<div class="muted small">${esc(g.layout)} · ${g.holes} holes</div></td><td>${g.n}</td><td>${nl(g.gemBruto)}</td><td>${nl(g.gemPunten)}</td></tr>`).join('')}
      </tbody></table>
      <div class="grid2 statnums">
        <div><small>Putts per ronde (18 h)</small><b>${nl(s.puttsPerRonde)}</b></div>
        <div><small>Putts per hole</small><b>${nl(s.puttsPerHole, 2)}</b></div>
      </div>
      ${verloopSvg(s.verloop)}` : '<p class="muted">Nog geen afgeronde rondes.</p>'}
    </div>
    ${rondes.map((r) => `
      <a class="card" href="#/scorekaart/${r.id}">
        <div class="row between"><strong>${esc(r.baanNaam)}</strong><span class="muted small">${fmtDatum(r.datum)}</span></div>
        <div class="muted small">${esc(r.layoutNaam)} · ${esc(SPELVORMEN[r.spelvorm])} · ${r.aantalHoles} holes${r.status === 'bezig' ? ' · <b>bezig</b>' : ''}</div>
        <div class="small">${esc(resultaatTekst(r)[0] || '')}</div>
      </a>`).join('')}
  `, { back: '#/' });
}
