// UI-hulpjes: escaping, rendering, dialogen, toasts.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const main = () => document.getElementById('main');

/** Zet de inhoud van het hoofdscherm en de titel. */
export function render(title, html, { back = null, nav = true } = {}) {
  document.getElementById('title').textContent = title;
  const b = document.getElementById('back');
  b.hidden = !back;
  b.onclick = back ? () => (typeof back === 'function' ? back() : go(back)) : null;
  document.getElementById('tabs').hidden = !nav;
  document.body.classList.toggle('no-nav', !nav);
  main().innerHTML = html;
  main().scrollTop = 0;
  return main();
}

export const go = (hash) => { location.hash = hash; };

export function toast(msg, ms = 2500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.hidden = true; }, ms);
}

/**
 * Bevestigingsvenster met grote knoppen. knoppen: [{label, value, cls}]
 * Geeft de value van de gekozen knop terug (of null bij annuleren).
 */
export function ask(tekst, knoppen = [{ label: 'Annuleren', value: null }, { label: 'OK', value: true, cls: 'primary' }]) {
  return new Promise((resolve) => {
    const d = document.getElementById('dialog');
    d.innerHTML = `<form method="dialog"><p>${esc(tekst).replace(/\n/g, '<br>')}</p><div class="dlg-btns">${
      knoppen.map((k, i) => `<button class="btn ${k.cls || ''}" value="${i}">${esc(k.label)}</button>`).join('')}</div></form>`;
    d.onclose = () => {
      const i = parseInt(d.returnValue, 10);
      resolve(Number.isFinite(i) ? knoppen[i].value : null);
    };
    d.returnValue = '';
    d.showModal();
  });
}

/** Eenvoudig invoervenster voor één waarde. */
export function prompt(tekst, waarde = '', type = 'text') {
  return new Promise((resolve) => {
    const d = document.getElementById('dialog');
    d.innerHTML = `<form method="dialog"><label class="field"><span>${esc(tekst)}</span>
      <input name="v" type="${type}" inputmode="${type === 'number' ? 'decimal' : 'text'}" value="${esc(waarde)}"></label>
      <div class="dlg-btns"><button class="btn" value="x">Annuleren</button><button class="btn primary" value="ok">OK</button></div></form>`;
    d.onclose = () => resolve(d.returnValue === 'ok' ? d.querySelector('input').value : null);
    d.returnValue = '';
    d.showModal();
    d.querySelector('input').select();
  });
}

export const fmtDatum = (iso) => new Date(iso).toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' });
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const nl = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',') : '–');
export const parseNum = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
