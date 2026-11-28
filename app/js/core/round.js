// Ronde-logica: handicaps toekennen en de stand berekenen. Pure functies.
import { courseHandicap, playingHandicap, strokesPerHole, DEFAULT_ALLOWANCES } from './handicap.js';
import { playerTotals, netStrokes, holeResult, teamBest, matchState, matchStatusText, isPlayed, stablefordPoints } from './scoring.js';
import { whichNine } from './course.js';

export const SPELVORMEN = {
  stroke: 'Strokeplay',
  stableford: 'Stableford',
  match: 'Matchplay singles',
  fourball: 'Matchplay fourball',
};

/** Holes van een speler in speelvolgorde: [{hole, par, si, afstand}] */
export function playerHoles(ronde, i) {
  const sp = ronde.spelers[i];
  const byNr = new Map(sp.holes.map((h) => [h.nr, h]));
  return ronde.volgorde.map((nr) => {
    const h = byNr.get(nr) || { nr, par: 4, si: null, afstand: null };
    return { hole: nr, par: h.par, si: h.si, afstand: h.afstand, siUitReferentie: h.siUitReferentie };
  });
}

/**
 * Berekent course handicap, playing handicap en de slagen per hole voor elke
 * speler en zet ze op de ronde (muteert en geeft de ronde terug).
 */
export function assignHandicaps(ronde) {
  const allowances = { ...DEFAULT_ALLOWANCES, ...(ronde.allowances || {}) };
  const allowance = allowances[ronde.spelvorm] ?? 1;
  const nine = ronde.aantalHoles === 9 && ronde.layoutHoles >= 18 ? whichNine(ronde.volgorde) : null;

  ronde.spelers.forEach((sp, i) => {
    const holes = playerHoles(ronde, i);
    const parPlayed = holes.reduce((s, h) => s + h.par, 0);
    const r = courseHandicap({
      index: sp.hi, tee: sp.tee, layoutHoles: ronde.layoutHoles, holesPlayed: ronde.aantalHoles,
      parPlayed, nine, manual: sp.chManueel,
    });
    sp.ch = r.ch;
    sp.chRegel = r.regel;
    sp.ph = playingHandicap(r.ch, allowance);
  });

  if (ronde.spelvorm === 'match' || ronde.spelvorm === 'fourball') {
    // Matchplay: iedereen speelt op het verschil met de laagste playing handicap.
    const low = Math.min(...ronde.spelers.map((s) => s.ph));
    ronde.spelers.forEach((s) => { s.matchHcp = s.ph - low; });
  }

  ronde.spelers.forEach((sp, i) => {
    const holes = playerHoles(ronde, i);
    const given = sp.matchHcp ?? sp.ph;
    sp.slagen = strokesPerHole(given, holes.map((h) => ({ hole: h.hole, si: h.si })));
  });
  ronde.allowanceGebruikt = allowance;
  return ronde;
}

const scoreOf = (ronde, i, nr) => ronde.scores?.[i]?.[nr];

/** Stand per speler (bruto/netto/punten) + matchstand. */
export function evaluate(ronde) {
  const spelers = ronde.spelers.map((sp, i) => {
    const holes = playerHoles(ronde, i);
    const t = playerTotals(holes, sp.slagen || {}, ronde.scores?.[i] || {});
    return { ...t, naam: sp.naam, ph: sp.matchHcp ?? sp.ph };
  });
  let match = null;
  if (ronde.spelvorm === 'match' && ronde.spelers.length === 2) match = singlesMatch(ronde);
  if (ronde.spelvorm === 'fourball' && ronde.spelers.length === 4) match = fourballMatch(ronde);
  return { spelers, match };
}

function sideNet(ronde, i, nr) {
  const s = scoreOf(ronde, i, nr);
  return { net: netStrokes(ronde.spelers[i].slagen?.[nr] || 0, s), picked: !!s?.opgeraapt, played: isPlayed(s) };
}

function singlesMatch(ronde) {
  const results = ronde.volgorde.map((nr) => {
    const a = sideNet(ronde, 0, nr), b = sideNet(ronde, 1, nr);
    return holeResult(a.net, b.net, a.picked, b.picked);
  });
  return wrapMatch(ronde, results, [[0], [1]]);
}

export function teams(ronde) {
  const A = [], B = [];
  ronde.spelers.forEach((s, i) => ((s.team ?? (i < 2 ? 0 : 1)) === 0 ? A : B).push(i));
  return [A, B];
}

function fourballMatch(ronde) {
  const [A, B] = teams(ronde);
  const results = ronde.volgorde.map((nr) => {
    const ea = A.map((i) => sideNet(ronde, i, nr));
    const eb = B.map((i) => sideNet(ronde, i, nr));
    // Hole pas beslissen als elke speler klaar is (of opgeraapt), behalve als
    // een team al niet meer kan winnen is dat hier niet nodig: eenvoud boven alles.
    if (![...ea, ...eb].every((e) => e.played)) return null;
    const ta = teamBest(ea), tb = teamBest(eb);
    return holeResult(ta.net, tb.net, ta.picked, tb.picked);
  });
  return wrapMatch(ronde, results, [A, B]);
}

function wrapMatch(ronde, results, sides) {
  const st = matchState(results, ronde.volgorde.length);
  const names = sides.map((s) => s.map((i) => ronde.spelers[i].naam).join(' & '));
  let samenvatting;
  if (st.finished) {
    samenvatting = st.result === 'AS' ? 'Gelijkspel (AS)' : `${st.up > 0 ? names[0] : names[1]} wint ${st.result}`;
  } else if (st.up === 0) samenvatting = st.played ? `AS, nog ${st.remaining} te spelen` : 'AS';
  else samenvatting = `${st.up > 0 ? names[0] : names[1]} ${Math.abs(st.up)} up${st.dormie ? ' (dormie)' : ''}, nog ${st.remaining} te spelen`;
  return {
    ...st, results, sides, names, samenvatting,
    tekst: sides.map((_, k) => matchStatusText(st, k === 1)),
  };
}

/** Stableford-punten op één hole voor speler i. */
export function holePoints(ronde, i, nr) {
  const sp = ronde.spelers[i];
  const h = sp.holes.find((x) => x.nr === nr);
  return stablefordPoints(h?.par ?? 4, sp.slagen?.[nr] || 0, scoreOf(ronde, i, nr));
}

/** Ranking voor Stableford (hoogste eerst) of strokeplay netto (laagste eerst). */
export function ranking(ronde, ev = evaluate(ronde)) {
  const rows = ev.spelers.map((s, i) => ({ i, ...s }));
  if (ronde.spelvorm === 'stableford') rows.sort((a, b) => b.punten - a.punten);
  else rows.sort((a, b) => a.netto - b.netto);
  return rows;
}
