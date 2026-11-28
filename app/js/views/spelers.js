// Spelers: ik + vaste flightgenoten.
import * as db from '../db.js';
import { render, esc, go, toast, ask, uid } from '../ui.js';
import { formatHcp, parseHcp } from '../core/handicap.js';

export async function spelersView() {
  const spelers = (await db.all('spelers')).sort((a, b) => (b.mij ? 1 : 0) - (a.mij ? 1 : 0) || a.naam.localeCompare(b.naam));
  render('Spelers', `
    ${spelers.map((s) => `
      <a class="card" href="#/speler/${s.id}">
        <div class="row between"><strong>${esc(s.naam)}${s.mij ? ' <span class="pill">ik</span>' : ''}</strong><span>HCP ${formatHcp(s.hi, 1)}</span></div>
        <div class="muted small">${s.geslacht === 'F' ? 'Dame' : 'Heer'} · standaardtee ${esc((s.standaardTee || '–').replace('|', ' '))}</div>
      </a>`).join('')}
    <a class="btn primary big block" href="#/speler/nieuw">+ Flightgenoot toevoegen</a>
  `, { back: '#/' });
}

export async function spelerView(id) {
  const s = id === 'nieuw' ? { id: uid(), naam: '', hi: 36, geslacht: 'M', standaardTee: '' } : await db.get('spelers', id);
  if (!s) return go('#/spelers');
  // Tee-namen uit alle banen als suggesties.
  const tees = new Set();
  for (const b of await db.all('banen')) for (const l of b.layouts) for (const t of l.tees) tees.add(`${t.naam}|${t.geslacht}`);
  const el = render(s.naam || 'Nieuwe speler', `
    <form id="f" class="card">
      <label class="field"><span>Naam</span><input name="naam" required value="${esc(s.naam)}"></label>
      <label class="field"><span>Handicap index (plus = +2,4)</span><input name="hi" inputmode="decimal" value="${formatHcp(s.hi, 1)}" required></label>
      <label class="field"><span>Geslacht (voor de tee en rating)</span><select name="geslacht">
        <option value="M" ${s.geslacht !== 'F' ? 'selected' : ''}>Heer</option><option value="F" ${s.geslacht === 'F' ? 'selected' : ''}>Dame</option></select></label>
      <label class="field"><span>Standaardtee</span><select name="tee"><option value="">–</option>
        ${[...tees].sort().map((t) => `<option value="${esc(t)}" ${t === s.standaardTee ? 'selected' : ''}>${esc(t.replace('|M', ' H').replace('|F', ' D'))}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="mij" ${s.mij ? 'checked' : ''}> Dit ben ik (standaardspeler)</label>
      <button class="btn primary big block">Opslaan</button>
    </form>
    ${id !== 'nieuw' && !s.mij ? '<button class="btn danger block" id="del">Verwijderen</button>' : ''}
  `, { back: '#/spelers' });
  el.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const hi = parseHcp(f.get('hi'));
    if (hi == null || hi < -10 || hi > 54) return toast('Handicap index tussen +10 en 54');
    Object.assign(s, { naam: f.get('naam').trim(), hi, geslacht: f.get('geslacht'), standaardTee: f.get('tee'), mij: f.get('mij') === 'on' });
    if (s.mij) for (const o of await db.all('spelers')) if (o.id !== s.id && o.mij) { o.mij = false; await db.put('spelers', o); }
    await db.put('spelers', s);
    toast('Opgeslagen');
    go('#/spelers');
  };
  el.querySelector('#del')?.addEventListener('click', async () => {
    if (!(await ask(`${s.naam} verwijderen?`, [{ label: 'Annuleren', value: null }, { label: 'Verwijderen', value: true, cls: 'danger' }]))) return;
    await db.del('spelers', s.id);
    go('#/spelers');
  });
}
