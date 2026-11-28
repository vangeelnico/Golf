import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats } from '../app/js/core/stats.js';
import { assignHandicaps } from '../app/js/core/round.js';

function ronde(datum, slagen, putts) {
  const holes = Array.from({ length: 9 }, (_, i) => ({ nr: i + 1, par: 4, si: i + 1, afstand: 300 }));
  const r = {
    id: datum, datum, status: 'klaar', spelvorm: 'stableford', baanNaam: 'Test', layoutNaam: 'A',
    aantalHoles: 9, layoutHoles: 9, volgorde: holes.map((h) => h.nr),
    spelers: [{ naam: 'Ik', mij: true, hi: 0, tee: { rating: null, slope: null, par: 36 }, holes }],
    scores: [Object.fromEntries(holes.map((h) => [h.nr, { slagen, putts }]))],
  };
  return assignHandicaps(r);
}

test('Statistieken: gemiddelden per baan, putts en verloop', () => {
  const s = stats([ronde('2026-05-01', 4, 2), ronde('2026-05-08', 5, 1), { ...ronde('2026-05-09', 5, 1), status: 'bezig' }]);
  assert.equal(s.aantal, 2);
  assert.equal(s.perBaan[0].gemBruto, (36 + 45) / 2);
  assert.equal(s.perBaan[0].gemPunten, (18 + 9) / 2);
  assert.equal(s.puttsPerHole, 1.5);
  assert.equal(s.puttsPerRonde, ((18 + 9) * 2) / 2); // omgerekend naar 18 holes
  assert.deepEqual(s.verloop.map((v) => v.punten), [18, 9]);
});
