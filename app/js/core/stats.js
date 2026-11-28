// Statistieken over de historiek van één speler. Pure functies.
import { evaluate } from './round.js';

/** Zoek de index van "mij" in een ronde (vlag mij, of de opgegeven speler-id). */
export const mijIndex = (r, spelerId) => r.spelers.findIndex((s) => (spelerId ? s.id === spelerId : s.mij));

/**
 * @returns {{perBaan: Array, puttsPerRonde: number|null, puttsPerHole: number|null, verloop: Array}}
 * perBaan groepeert per baan + layout + aantal holes (9 en 18 apart, anders vergelijk je appels met peren).
 * Alleen volledig gespeelde rondes (elke hole gespeeld) tellen mee.
 */
export function stats(rondes, spelerId = null) {
  const rows = [];
  for (const r of rondes) {
    if (r.status !== 'klaar') continue;
    const i = mijIndex(r, spelerId);
    if (i < 0) continue;
    const t = evaluate(r).spelers[i];
    if (t.gespeeld < r.volgorde.length) continue;
    rows.push({ r, t, holes: r.volgorde.length });
  }
  rows.sort((a, b) => a.r.datum.localeCompare(b.r.datum));
  const groups = new Map();
  for (const x of rows) {
    const k = `${x.r.baanNaam}|${x.r.layoutNaam}|${x.holes}`;
    if (!groups.has(k)) groups.set(k, { baan: x.r.baanNaam, layout: x.r.layoutNaam, holes: x.holes, n: 0, bruto: 0, punten: 0, nBruto: 0 });
    const g = groups.get(k);
    g.n++;
    g.punten += x.t.punten;
    if (!x.t.opgeraapt) { g.bruto += x.t.bruto; g.nBruto++; } // opgeraapte rondes geen geldige bruto
  }
  const perBaan = [...groups.values()].map((g) => ({
    ...g, gemBruto: g.nBruto ? g.bruto / g.nBruto : null, gemPunten: g.punten / g.n,
  }));
  const puttRows = rows.filter((x) => x.t.putts > 0);
  const puttsPerRonde = puttRows.length ? puttRows.reduce((s, x) => s + x.t.putts * (18 / x.holes), 0) / puttRows.length : null;
  const puttHoles = puttRows.reduce((s, x) => s + x.holes - x.t.opgeraapt, 0);
  const puttsPerHole = puttHoles ? puttRows.reduce((s, x) => s + x.t.putts, 0) / puttHoles : null;
  const verloop = rows.slice(-10).map((x) => ({ id: x.r.id, datum: x.r.datum, punten: x.t.punten, bruto: x.t.bruto, holes: x.holes, baan: x.r.baanNaam }));
  return { perBaan, puttsPerRonde, puttsPerHole, verloop, aantal: rows.length };
}
