// Handicapberekening volgens het World Handicap System (WHS).
// Pure functies zonder DOM, zodat ze met `node --test` getest kunnen worden.

/**
 * WHS-afronding: ".5 en hoger rondt naar boven", symmetrisch voor plus-handicaps
 * (+0,5 wordt +1). Een plus-handicap is hier een negatief getal, dus we ronden
 * de absolute waarde af en zetten het teken terug.
 */
export function whsRound(x) {
  if (!Number.isFinite(x)) return NaN;
  const r = Math.round(Math.abs(x) + 1e-9);
  return x < 0 ? (r === 0 ? 0 : -r) : r;
}

/** Een plus-handicap tonen zoals op de kaart: -2 → "+2". */
export function formatHcp(x, decimals = 0) {
  if (x == null || !Number.isFinite(x)) return '–';
  const s = Math.abs(x).toFixed(decimals).replace('.', ',');
  return x < 0 ? `+${s}` : s;
}

/** Gebruikers typen een plus-handicap als "+2,4": dat wordt -2.4. */
export function parseHcp(input) {
  if (typeof input === 'number') return input;
  const s = String(input ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const v = parseFloat(s.replace('+', ''));
  if (!Number.isFinite(v)) return null;
  return s.startsWith('+') ? -v : v;
}

/**
 * Bepaalt welke rating/slope/par gebruikt wordt voor een ronde en geeft de
 * course handicap terug, met uitleg welke regel toegepast is.
 *
 * Regels:
 * 1. 18 holes op een 18-holes layout:
 *      CH = HI × (slope / 113) + (CR − par)
 * 2. 9 holes op een 9-holes layout (bv. Ternesse Executive): de rating van die
 *    tee IS een 9-holes rating, dus WHS 9-holes formule met de halve index:
 *      CH = (HI / 2) × (slope / 113) + (CR − par)
 * 3. 9 holes op een 18-holes layout:
 *    a. Is er een aparte 9-holes rating (tee.nines.front / .back), dan die:
 *      CH = (HI / 2) × (slope9 / 113) + (CR9 − par9)
 *    b. Anders de benadering die clubs zonder 9-holes rating gebruiken:
 *      slope9 ≈ slope18 en (CR9 − par9) ≈ (CR18 − par18) / 2
 *      → CH = (HI / 2) × (slope18 / 113) + (CR18 − par18) / 2
 *      Zo telt de correctie voor de moeilijkheid op beide negens samen exact
 *      op tot die van de 18 holes, ongeacht of je voor- of achternegen speelt.
 * 4. Geen course rating: val terug op HI(×½ bij 9 holes) × slope/113
 *    (geen CR − par-term). Geen slope: 113 (neutraal).
 * 5. Een manueel ingevulde course handicap wint altijd.
 *
 * @param {object} p
 * @param {number} p.index        handicap index (plus = negatief)
 * @param {object} p.tee          { rating, slope, par, nines? }
 * @param {number} p.layoutHoles  aantal holes van de layout (9 of 18)
 * @param {number} p.holesPlayed  9 of 18
 * @param {number} p.parPlayed    som van de par van de gespeelde holes
 * @param {'front'|'back'|null} p.nine welke negen (alleen bij 9 op 18)
 * @param {number|null} p.manual  manuele course handicap
 */
export function courseHandicap({ index, tee = {}, layoutHoles = 18, holesPlayed = 18, parPlayed, nine = null, manual = null }) {
  if (manual != null && Number.isFinite(manual)) {
    return { ch: Math.round(manual), exact: manual, regel: 'Manueel ingevuld' };
  }
  if (index == null || !Number.isFinite(index)) return { ch: 0, exact: 0, regel: 'Geen handicap index' };

  const nineOnEighteen = holesPlayed === 9 && layoutHoles >= 18;
  const half = holesPlayed === 9 || layoutHoles === 9;
  const hi = half ? index / 2 : index;

  let rating = tee.rating;
  let slope = tee.slope;
  let par = parPlayed ?? tee.par;
  let ratingTerm = null;
  let regel;

  if (nineOnEighteen) {
    const n = nine && tee.nines && tee.nines[nine];
    if (n && Number.isFinite(n.rating) && Number.isFinite(n.slope)) {
      slope = n.slope;
      ratingTerm = n.rating - parPlayed;
      regel = '9 holes: halve index, 9-holes rating van deze negen';
    } else if (Number.isFinite(rating)) {
      ratingTerm = (rating - tee.par) / 2;
      regel = '9 holes: halve index, benadering (CR18 − par18) / 2';
    }
  } else if (Number.isFinite(rating)) {
    ratingTerm = rating - par;
    regel = half ? '9-holes baan: halve index, rating van de tee' : 'WHS: HI × slope/113 + (CR − par)';
  }

  if (!Number.isFinite(slope)) slope = 113;
  if (ratingTerm == null) {
    regel = (half ? 'Halve index × ' : 'HI × ') + 'slope/113 (geen course rating)';
    ratingTerm = 0;
  }
  const exact = hi * (slope / 113) + ratingTerm;
  return { ch: whsRound(exact), exact, regel };
}

/** Playing handicap = course handicap × allowance (bv. 0.95), afgerond. */
export function playingHandicap(ch, allowance = 1) {
  return whsRound(ch * allowance);
}

/**
 * Verdeelt de slagen over de gespeelde holes volgens de stroke index.
 * Werkt voor handicaps > 18 en > 36 (meerdere slagen per hole) en voor
 * plus-handicaps (negatief: je geeft slagen terug, te beginnen bij de
 * makkelijkste hole, dus de hoogste stroke index).
 *
 * De stroke indexen worden eerst gerangschikt binnen de gespeelde holes,
 * zodat ook 9 holes van een 18-holes baan correct verdeeld worden
 * (bv. SI 2,4,6,… op de achternegen → rang 1,2,3,…).
 *
 * @param {number} ph playing handicap
 * @param {Array<{hole:number, si:number|null}>} holes gespeelde holes
 * @returns {Object<number, number>} hole → extra slagen (negatief bij plus)
 */
export function strokesPerHole(ph, holes) {
  const n = holes.length;
  const out = {};
  if (!n) return out;
  // Rangschik: laagste SI eerst; ontbrekende SI achteraan, dan op holenummer.
  const ranked = [...holes].sort((a, b) => {
    const sa = Number.isFinite(a.si) ? a.si : 1e9;
    const sb = Number.isFinite(b.si) ? b.si : 1e9;
    return sa - sb || a.hole - b.hole;
  });
  const abs = Math.abs(ph);
  const base = Math.floor(abs / n);
  const rest = abs % n;
  ranked.forEach((h, i) => {
    let s;
    if (ph >= 0) s = base + (i < rest ? 1 : 0);
    else s = -(base + (i >= n - rest ? 1 : 0)) || 0; // plus: makkelijkste holes eerst
    out[h.hole] = s;
  });
  return out;
}

/**
 * Handicaps voor matchplay.
 * - singles: elke speler CH × allowance (standaard 100 %), de laagste speelt
 *   op 0 en de anderen krijgen het verschil.
 * - fourball: elke speler CH × allowance (standaard 90 %), iedereen krijgt het
 *   verschil met de laagste van de vier.
 * Geeft per speler de "match handicap" terug.
 */
export function matchHandicaps(courseHandicaps, allowance) {
  const ph = courseHandicaps.map((ch) => playingHandicap(ch, allowance));
  const low = Math.min(...ph);
  return { ph, match: ph.map((p) => p - low) };
}

export const DEFAULT_ALLOWANCES = {
  stroke: 0.95,
  stableford: 0.95,
  match: 1.0,
  fourball: 0.9,
};
