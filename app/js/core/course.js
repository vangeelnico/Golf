// Omzetting GolfCore-baan → intern formaat, en hulpfuncties voor holes/tees.

export const YARD = 0.9144;
export const toMeters = (yards) => (Number.isFinite(yards) ? Math.round(yards * YARD) : null);

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Is dit object een (ruwe) GolfCore-baan zoals /v1/courses/{slug} ze teruggeeft? */
export function isGolfCoreCourse(o) {
  return !!o && typeof o === 'object' && typeof o.slug === 'string' && Array.isArray(o.layouts) && !o.app_golf;
}

function holeOf(h) {
  return { nr: h.position, par: num(h.par), si: num(h.stroke_index), afstand: toMeters(h.yards) };
}

/**
 * GolfCore → intern. Lege of ontbrekende velden blijven null (de API-docs
 * vragen om gaten zichtbaar te laten); je vult ze in via "Baan bewerken".
 */
export function fromGolfCore(c, now = new Date().toISOString()) {
  return {
    id: c.slug,
    slug: c.slug,
    naam: c.name,
    plaats: c.city || '',
    regio: c.region || '',
    land: c.country || '',
    lat: num(c.lat),
    lng: num(c.lng),
    url: c.url || null,
    bron: 'golfcore',
    opgehaald: now,
    layouts: (c.layouts || []).map((l) => ({
      naam: l.name,
      par: num(l.par),
      holes: (l.holes || []).filter((h) => Number.isFinite(h.position)).map(holeOf),
      tees: (l.tees || []).map((t) => ({
        naam: t.name,
        geslacht: t.gender || '',
        par: num(t.par),
        rating: num(t.rating),
        slope: num(t.slope),
        afstand: toMeters(t.yards),
        nines: { front: null, back: null },
        holes: (t.holes || []).filter((h) => Number.isFinite(h.position)).map(holeOf),
      })),
    })),
  };
}

/**
 * Behoudt manuele aanpassingen als een baan vernieuwd wordt: velden die in de
 * oude versie manueel gezet waren (in `aangepast`) overschrijven de nieuwe.
 */
export function mergeRefreshed(oud, nieuw) {
  const res = { ...nieuw, favoriet: oud.favoriet, aangepast: oud.aangepast || {} };
  for (const [pad, waarde] of Object.entries(res.aangepast)) setPath(res, pad, waarde);
  return res;
}

export function setPath(obj, pad, waarde) {
  const keys = pad.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null) return false;
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = waarde;
  return true;
}

/**
 * De holes zoals gespeeld vanaf een tee: par, SI en afstand van de tee, met
 * de referentiekaart van de layout als fallback voor par/SI (gemarkeerd).
 */
export function teeHoles(layout, tee) {
  const ref = new Map((layout.holes || []).map((h) => [h.nr, h]));
  const own = new Map((tee?.holes || []).map((h) => [h.nr, h]));
  const nrs = [...new Set([...ref.keys(), ...own.keys()])].sort((a, b) => a - b);
  return nrs.map((nr) => {
    const o = own.get(nr) || {};
    const r = ref.get(nr) || {};
    return {
      nr,
      par: o.par ?? r.par ?? 4,
      si: o.si ?? r.si ?? null,
      siUitReferentie: o.si == null && r.si != null,
      afstand: o.afstand ?? null,
    };
  });
}

/** Volgorde van de te spelen holes, rekening houdend met starthole (shotgun). */
export function holeOrder(allNrs, startHole, count) {
  const nrs = [...allNrs].sort((a, b) => a - b);
  const i = Math.max(0, nrs.indexOf(startHole));
  const out = [];
  for (let k = 0; k < Math.min(count, nrs.length); k++) out.push(nrs[(i + k) % nrs.length]);
  return out;
}

/** Welke negen (voor 9 holes op 18): 'front' als de meeste holes ≤ 9. */
export function whichNine(order) {
  const front = order.filter((n) => n <= 9).length;
  return front >= order.length / 2 ? 'front' : 'back';
}

export const genderLabel = (g) => (g === 'F' ? 'D' : g === 'M' ? 'H' : g || '');
export const teeLabel = (t) => `${t.naam}${t.geslacht ? ' ' + genderLabel(t.geslacht) : ''}`;
