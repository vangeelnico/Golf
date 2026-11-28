import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { courseHandicap, playingHandicap, strokesPerHole, whsRound, parseHcp, formatHcp, matchHandicaps } from '../app/js/core/handicap.js';
import { stablefordPoints, matchState, matchStatusText, holeResult, teamBest, playerTotals } from '../app/js/core/scoring.js';
import { fromGolfCore, teeHoles, holeOrder, whichNine, toMeters } from '../app/js/core/course.js';
import { assignHandicaps, evaluate } from '../app/js/core/round.js';

const si18 = [16, 18, 4, 14, 2, 10, 6, 8, 12, 7, 5, 11, 17, 9, 3, 1, 15, 13]; // Ternesse Mbt
const holes18 = si18.map((si, i) => ({ hole: i + 1, si }));
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('WHS-afronding, ook voor plus-handicaps', () => {
  assert.equal(whsRound(12.5), 13);
  assert.equal(whsRound(12.49), 12);
  assert.equal(whsRound(-0.5), -1); // +0,5 → +1
  assert.equal(whsRound(-2.4), -2);
  assert.equal(whsRound(0.4), 0);
  assert.equal(parseHcp('+2,4'), -2.4);
  assert.equal(parseHcp('18.3'), 18.3);
  assert.equal(formatHcp(-2.4, 1), '+2,4');
});

test('Course handicap 18 holes: Ternesse White heren 71.2/127, par 71', () => {
  // 18.4 × 127/113 + (71.2 − 71) = 20.68 + 0.2 = 20.88 → 21
  const r = courseHandicap({ index: 18.4, tee: { rating: 71.2, slope: 127, par: 71 }, parPlayed: 71 });
  assert.equal(r.ch, 21);
  // dames White 75.7/134: 18.4 × 134/113 + 4.7 = 26.52 → 27
  assert.equal(courseHandicap({ index: 18.4, tee: { rating: 75.7, slope: 134, par: 71 }, parPlayed: 71 }).ch, 27);
});

test('Course handicap zonder rating: HI × slope/113', () => {
  // Blue: slope 122, geen rating → 10 × 122/113 = 10.80 → 11
  const r = courseHandicap({ index: 10, tee: { rating: null, slope: 122, par: 71 }, parPlayed: 71 });
  assert.equal(r.ch, 11);
  assert.match(r.regel, /geen course rating/);
  // geen rating, geen slope → slope 113 → CH = HI
  assert.equal(courseHandicap({ index: 24.6, tee: { par: 33 }, layoutHoles: 9, holesPlayed: 9, parPlayed: 33 }).ch, 12);
});

test('Manuele course handicap wint', () => {
  assert.equal(courseHandicap({ index: 30, tee: { rating: 70, slope: 130, par: 71 }, manual: 14 }).ch, 14);
});

test('Plus-handicap course handicap', () => {
  // +2.0 × 127/113 + 0.2 = -2.048 → -2 (dus +2)
  assert.equal(courseHandicap({ index: -2, tee: { rating: 71.2, slope: 127, par: 71 }, parPlayed: 71 }).ch, -2);
});

test('9 holes op 18: halve index en (CR − par)/2 als benadering', () => {
  // 18.4/2 × 127/113 + 0.2/2 = 10.34 + 0.1 = 10.44 → 10
  const r = courseHandicap({ index: 18.4, tee: { rating: 71.2, slope: 127, par: 71 }, layoutHoles: 18, holesPlayed: 9, parPlayed: 35, nine: 'front' });
  assert.equal(r.ch, 10);
  assert.match(r.regel, /benadering/);
  // met een echte 9-holes rating voor de voorste negen
  const r2 = courseHandicap({
    index: 18.4, tee: { rating: 71.2, slope: 127, par: 71, nines: { front: { rating: 35.9, slope: 125 } } },
    layoutHoles: 18, holesPlayed: 9, parPlayed: 35, nine: 'front',
  });
  // 9.2 × 125/113 + 0.9 = 10.18 + 0.9 = 11.08 → 11
  assert.equal(r2.ch, 11);
});

test('9-holes baan (Executive) met rating: halve index', () => {
  // 20/2 × 110/113 + (32.0 − 33) = 9.73 − 1 = 8.73 → 9
  assert.equal(courseHandicap({ index: 20, tee: { rating: 32.0, slope: 110, par: 33 }, layoutHoles: 9, holesPlayed: 9, parPlayed: 33 }).ch, 9);
});

test('Playing handicap met allowance', () => {
  assert.equal(playingHandicap(21, 0.95), 20); // 19.95 → 20
  assert.equal(playingHandicap(13, 0.95), 12); // 12.35 → 12
  assert.equal(playingHandicap(-3, 0.95), -3); // -2.85 → -3
});

test('Slagenverdeling: handicap ≤ 18 volgt de stroke index', () => {
  const s = strokesPerHole(5, holes18);
  assert.equal(sum(s), 5);
  // SI 1..5 = holes 16, 5, 15, 3, 11
  for (const h of [16, 5, 15, 3, 11]) assert.equal(s[h], 1);
  assert.equal(s[1], 0);
});

test('Slagenverdeling: handicap > 18', () => {
  const s = strokesPerHole(22, holes18);
  assert.equal(sum(s), 22);
  // SI 1..4 krijgen 2 slagen, de rest 1
  for (const h of [16, 5, 15, 3]) assert.equal(s[h], 2);
  assert.equal(s[11], 1); // SI 5
  assert.equal(s[2], 1); // SI 18
});

test('Slagenverdeling: handicap > 36', () => {
  const s = strokesPerHole(40, holes18);
  assert.equal(sum(s), 40);
  assert.equal(s[16], 3); // SI 1
  assert.equal(s[5], 3); // SI 2
  assert.equal(s[15], 3); // SI 3
  assert.equal(s[3], 3); // SI 4
  assert.equal(s[11], 2); // SI 5
  assert.equal(s[2], 2); // SI 18
});

test('Slagenverdeling: plus-handicap geeft terug op de hoogste SI', () => {
  const s = strokesPerHole(-2, holes18);
  assert.equal(sum(s), -2);
  assert.equal(s[2], -1); // SI 18
  assert.equal(s[13], -1); // SI 17
  assert.equal(s[17], 0); // SI 15
  assert.equal(s[16], 0); // SI 1
});

test('Slagenverdeling 9 holes van een 18-holes baan: rang binnen de negen', () => {
  const back = holes18.slice(9); // holes 10-18
  const s = strokesPerHole(3, back);
  // laagste SI op de achternegen: 1 (h16), 3 (h15), 5 (h11)
  assert.deepEqual([s[16], s[15], s[11]], [1, 1, 1]);
  assert.equal(sum(s), 3);
});

test('Stableford-punten', () => {
  assert.equal(stablefordPoints(4, 1, { slagen: 5 }), 2); // netto par
  assert.equal(stablefordPoints(4, 1, { slagen: 4 }), 3); // netto birdie
  assert.equal(stablefordPoints(4, 0, { slagen: 7 }), 0); // nooit negatief
  assert.equal(stablefordPoints(5, 2, { slagen: 4 }), 5);
  assert.equal(stablefordPoints(4, 0, { slagen: 6, opgeraapt: true }), 0); // opgeraapt
  assert.equal(stablefordPoints(4, -1, { slagen: 4 }), 1); // plus-handicap
  assert.equal(stablefordPoints(4, 1, { slagen: 0 }), 0); // niet gespeeld
});

test('Totalen met bruto, netto, putts en opgeraapt', () => {
  const holes = [{ hole: 1, par: 4 }, { hole: 2, par: 3 }, { hole: 3, par: 5 }];
  const t = playerTotals(holes, { 1: 1, 2: 0, 3: 1 }, { 1: { slagen: 5, putts: 2 }, 2: { slagen: 3, putts: 1 }, 3: { slagen: 8, opgeraapt: true } });
  assert.equal(t.bruto, 8);
  assert.equal(t.netto, 7);
  assert.equal(t.putts, 3);
  assert.equal(t.punten, 2 + 2 + 0);
  assert.equal(t.opgeraapt, 1);
});

test('Matchstand: up, down, AS en resterende holes', () => {
  const st = matchState([1, 1, 0, -1], 18);
  assert.equal(st.up, 1);
  assert.equal(st.remaining, 14);
  assert.equal(matchStatusText(st), '1 up, nog 14 te spelen');
  assert.equal(matchStatusText(st, true), '1 down, nog 14 te spelen');
  assert.equal(matchStatusText(matchState([1, -1], 18)), 'AS, nog 16 te spelen');
});

test('Einde match: 3&2', () => {
  // A wint holes 1-3 en speelt de rest gelijk tot hole 16: 3 up, nog 2 te spelen → 3&2
  const r = [1, 1, 1, ...Array(13).fill(0)];
  const st = matchState(r, 18);
  assert.equal(st.finished, true);
  assert.equal(st.result, '3&2');
  assert.equal(matchStatusText(st), 'Gewonnen 3&2');
  assert.equal(matchStatusText(st, true), 'Verloren 3&2');
});

test('Holes na het einde van de match tellen niet meer', () => {
  const st = matchState([...Array(10).fill(1), -1, -1], 18);
  assert.equal(st.result, '10&8'); // 10 up na hole 10, nog 8: beslist
  assert.equal(st.played, 10); // holes 11 en 12 tellen niet meer
});

test('Dormie', () => {
  const r = [1, 1, ...Array(14).fill(0)]; // 2 up met nog 2
  const st = matchState(r, 18);
  assert.equal(st.dormie, true);
  assert.equal(st.finished, false);
  assert.match(matchStatusText(st), /2 up \(dormie\)/);
});

test('Einde op de laatste hole: 1 up of AS', () => {
  assert.equal(matchState([...Array(17).fill(0), 1], 18).result, '1 up');
  assert.equal(matchState(Array(18).fill(0), 18).result, 'AS');
  assert.equal(matchState([1, ...Array(8).fill(0)], 9).result, '1 up');
});

test('Hole-uitslag met opgeraapt en team-best', () => {
  assert.equal(holeResult(4, 5), 1);
  assert.equal(holeResult(5, 5), 0);
  assert.equal(holeResult(null, 5, true, false), -1);
  assert.equal(teamBest([{ net: 5, played: true }, { net: 4, played: true }]).net, 4);
  assert.equal(teamBest([{ net: null, picked: true, played: true }, { net: null, picked: true, played: true }]).picked, true);
});

test('Matchplay handicaps: verschil met de laagste', () => {
  const r = matchHandicaps([10, 18], 1);
  assert.deepEqual(r.match, [0, 8]);
  const f = matchHandicaps([4, 12, 20, -1], 0.9); // ph: 4, 11, 18, -1
  assert.deepEqual(f.match, [5, 12, 19, 0]);
});

test('Omzetting yards → meter', () => {
  assert.equal(toMeters(293), 268);
  assert.equal(toMeters(null), null);
});

// ---- Integratie op de Ternesse-seed (indien aanwezig, staat niet in git) ----
const seedPath = new URL('../seed/ternesse.json', import.meta.url);
const raw = existsSync(seedPath) ? JSON.parse(readFileSync(seedPath, 'utf8')) : null;

test('Ternesse-seed: layouts, tees en meters', { skip: !raw && 'seed/ternesse.json ontbreekt' }, () => {
  const b = fromGolfCore(raw);
  assert.equal(b.layouts.length, 2);
  const ch = b.layouts.find((l) => l.naam === '18 Holes');
  const ex = b.layouts.find((l) => l.naam === 'Executive');
  assert.equal(ch.par, 71);
  assert.equal(ex.par, 33);
  assert.equal(ex.holes.length, 9);
  const wm = ch.tees.find((t) => t.naam === 'White' && t.geslacht === 'M');
  assert.deepEqual([wm.rating, wm.slope], [71.2, 127]);
  const wf = ch.tees.find((t) => t.naam === 'White' && t.geslacht === 'F');
  assert.deepEqual([wf.rating, wf.slope], [75.7, 134]);
  assert.equal(wm.holes[0].afstand, Math.round(313 * 0.9144));
  // Blue heeft geen SI per hole → referentiekaart, gemarkeerd
  const blue = teeHoles(ch, ch.tees.find((t) => t.naam === 'Blue'));
  assert.equal(blue[0].si, 16);
  assert.equal(blue[0].siUitReferentie, true);
});

test('Volledige ronde: stableford en matchplay singles', () => {
  const holes = si18.map((si, i) => ({ nr: i + 1, par: [4, 3, 4, 3, 5, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 4, 3, 5][i], si, afstand: 300 }));
  const tee = { rating: 71.2, slope: 127, par: 71 };
  const ronde = {
    spelvorm: 'match', aantalHoles: 18, layoutHoles: 18, volgorde: holeOrder(holes.map((h) => h.nr), 1, 18),
    spelers: [
      { naam: 'A', hi: 5, tee, holes },
      { naam: 'B', hi: 15, tee, holes },
    ],
    scores: [{}, {}],
  };
  assignHandicaps(ronde);
  // CH A: 5×127/113+0.2 = 5.82 → 6; B: 15×1.1239+0.2 = 17.06 → 17; verschil 11
  assert.equal(ronde.spelers[0].ch, 6);
  assert.equal(ronde.spelers[1].ch, 17);
  assert.equal(ronde.spelers[1].matchHcp, 11);
  assert.equal(sum(ronde.spelers[1].slagen), 11);
  assert.equal(sum(ronde.spelers[0].slagen), 0);
  // hole 16 (SI 1): A 4, B 5 met een slag → gedeeld; hole 1 (SI 16): A 4, B 5 → A wint
  ronde.scores[0][16] = { slagen: 4 }; ronde.scores[1][16] = { slagen: 5 };
  ronde.scores[0][1] = { slagen: 4 }; ronde.scores[1][1] = { slagen: 5 };
  const ev = evaluate(ronde);
  assert.equal(ev.match.up, 1);
  assert.equal(ev.match.played, 2);
  assert.match(ev.match.tekst[1], /1 down/);
});

test('Starthole 10 en shotgun-volgorde, en welke negen', () => {
  const nrs = Array.from({ length: 18 }, (_, i) => i + 1);
  assert.deepEqual(holeOrder(nrs, 10, 9), [10, 11, 12, 13, 14, 15, 16, 17, 18]);
  assert.deepEqual(holeOrder(nrs, 15, 18).slice(0, 5), [15, 16, 17, 18, 1]);
  assert.equal(whichNine([10, 11, 12, 13, 14, 15, 16, 17, 18]), 'back');
});
