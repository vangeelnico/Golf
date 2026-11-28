// Score- en matchplayberekeningen. Pure functies.

/**
 * Een hole-score: { slagen: number, putts: number, opgeraapt: boolean }.
 * slagen === 0 en niet opgeraapt = nog niet gespeeld.
 */
export function isPlayed(s) {
  return !!s && (s.opgeraapt || s.slagen > 0);
}

/** Stableford-punten: max(0, par + extra slagen − slagen + 2). Opgeraapt = 0. */
export function stablefordPoints(par, strokesReceived, s) {
  if (!s) return 0;
  if (s.opgeraapt) return 0;
  if (!(s.slagen > 0)) return 0;
  return Math.max(0, par + strokesReceived - s.slagen + 2);
}

/** Netto slagen op een hole, of null als niet gespeeld / opgeraapt. */
export function netStrokes(strokesReceived, s) {
  if (!s || s.opgeraapt || !(s.slagen > 0)) return null;
  return s.slagen - strokesReceived;
}

/** Klasse voor kleurcodes op de scorekaart (bruto t.o.v. par). */
export function scoreClass(par, slagen) {
  if (!(slagen > 0)) return '';
  const d = slagen - par;
  if (slagen === 1) return 'ace';
  if (d <= -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d === 0) return 'par';
  if (d === 1) return 'bogey';
  return 'double';
}

/**
 * Totalen voor één speler over een reeks holes.
 * @param {Array<{hole:number, par:number}>} holes
 * @param {Object<number,number>} strokes  hole → extra slagen
 * @param {Object<number,object>} scores   hole → score
 */
export function playerTotals(holes, strokes, scores) {
  let bruto = 0, putts = 0, punten = 0, gespeeld = 0, parGespeeld = 0, extraGespeeld = 0, opgeraapt = 0;
  for (const h of holes) {
    const s = scores[h.hole];
    if (!isPlayed(s)) continue;
    gespeeld++;
    const rec = strokes[h.hole] || 0;
    punten += stablefordPoints(h.par, rec, s);
    if (s.opgeraapt) { opgeraapt++; continue; }
    bruto += s.slagen;
    putts += s.putts || 0;
    parGespeeld += h.par;
    extraGespeeld += rec;
  }
  return {
    bruto, putts, punten, gespeeld, opgeraapt,
    netto: bruto - extraGespeeld,
    tovPar: bruto - parGespeeld,
  };
}

/** Uitslag van één hole tussen twee zijden: 1 = A wint, -1 = B wint, 0 = gedeeld, null = (nog) niet beslist. */
export function holeResult(netA, netB, pickedA = false, pickedB = false) {
  // Opgeraapt in matchplay = hole opgegeven.
  if (pickedA && pickedB) return 0;
  if (pickedA) return netB == null ? null : -1;
  if (pickedB) return netA == null ? null : 1;
  if (netA == null || netB == null) return null;
  return netA < netB ? 1 : netA > netB ? -1 : 0;
}

/** Beste netto score van een team (fourball / better ball). */
export function teamBest(entries) {
  // entries: [{ net: number|null, picked: boolean, played: boolean }]
  const nets = entries.filter((e) => e.net != null).map((e) => e.net);
  if (nets.length) return { net: Math.min(...nets), picked: false };
  const allDone = entries.length && entries.every((e) => e.played);
  return { net: null, picked: allDone }; // iedereen opgeraapt = team geeft op
}

/**
 * Matchstand na een reeks hole-uitslagen.
 * @param {Array<1|0|-1|null>} results  per hole in speelvolgorde
 * @param {number} totalHoles           holes in de match
 * @returns {{up:number, played:number, remaining:number, finished:boolean, dormie:boolean, result:string|null}}
 *          up > 0: zijde A staat voor.
 */
export function matchState(results, totalHoles) {
  let up = 0, played = 0;
  let finished = false, result = null;
  for (const r of results) {
    if (finished) break;
    if (r == null) continue; // niet gespeelde hole telt niet mee
    played++;
    up += r;
    const remaining = totalHoles - played;
    if (Math.abs(up) > remaining) {
      finished = true;
      result = remaining === 0 ? `${Math.abs(up)} up` : `${Math.abs(up)}&${remaining}`;
    } else if (remaining === 0) {
      finished = true;
      result = up === 0 ? 'AS' : `${Math.abs(up)} up`;
    }
  }
  const remaining = totalHoles - played;
  const dormie = !finished && up !== 0 && Math.abs(up) === remaining;
  return { up, played, remaining, finished, dormie, result };
}

/** Matchstand als tekst vanuit het oogpunt van zijde A (of B met flip). */
export function matchStatusText(st, flip = false) {
  const up = flip ? -st.up : st.up;
  if (st.finished) {
    if (st.result === 'AS') return 'Gelijk (AS)';
    return up > 0 ? `Gewonnen ${st.result}` : `Verloren ${st.result}`;
  }
  if (st.played === 0) return 'AS';
  if (up === 0) return `AS, nog ${st.remaining} te spelen`;
  const base = up > 0 ? `${up} up` : `${-up} down`;
  if (st.dormie) return `${base} (dormie)`;
  return `${base}, nog ${st.remaining} te spelen`;
}
