import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversine, centroid, frontBackAlongLine, frontBackFromTee, greensFromOverpass, pickGreens, pointInPolygon } from '../app/js/core/geo.js';

// Een vierkante green van ±20 m rond (51.2, 4.5)
const d = 0.00009; // ≈ 10 m in breedtegraad
const dl = d / Math.cos((51.2 * Math.PI) / 180); // ≈ 10 m in lengtegraad
const C = { lat: 51.2, lng: 4.5 };
const square = [
  { lat: C.lat - d, lng: C.lng - dl }, { lat: C.lat - d, lng: C.lng + dl },
  { lat: C.lat + d, lng: C.lng + dl }, { lat: C.lat + d, lng: C.lng - dl },
];

test('Haversine: 1 boogminuut breedte ≈ 1853 m', () => {
  const m = haversine({ lat: 51, lng: 4.5 }, { lat: 51 + 1 / 60, lng: 4.5 });
  assert.ok(Math.abs(m - 1853) < 3, m);
  assert.equal(haversine(C, C), 0);
});

test('Zwaartepunt van een vierkant is het midden', () => {
  const c = centroid(square);
  assert.ok(haversine(c, C) < 0.1);
  assert.ok(pointInPolygon(C, square));
});

test('Voor en achter langs de speellijn (van zuid naar noord)', () => {
  const line = [{ lat: C.lat - 0.003, lng: C.lng }, { lat: C.lat - 0.001, lng: C.lng }, C];
  const fb = frontBackAlongLine(square, line);
  assert.ok(fb);
  assert.ok(Math.abs(haversine(fb.front, C) - 10) < 0.5);
  assert.ok(fb.front.lat < C.lat && fb.back.lat > C.lat);
  assert.ok(Math.abs(haversine(fb.front, fb.back) - 20) < 0.5);
});

test('Fallback zonder speellijn: dichtst en verst van de tee', () => {
  const tee = { lat: C.lat - 0.003, lng: C.lng - 0.001 };
  const fb = frontBackFromTee(square, tee);
  assert.deepEqual(fb.front, square[0]);
  assert.deepEqual(fb.back, square[2]);
});

test('Overpass: greens koppelen aan holes via ref, ook als de lijn omgekeerd getekend is', () => {
  const g = (pts) => pts.map((p) => ({ lat: p.lat, lon: p.lng }));
  const osm = {
    elements: [
      { type: 'way', id: 1, tags: { golf: 'green' }, geometry: g([...square, square[0]]) },
      // hole 7 getekend van green naar tee
      { type: 'way', id: 2, tags: { golf: 'hole', ref: '7' }, geometry: g([C, { lat: C.lat - 0.003, lng: C.lng }]) },
      // hole zonder ref wordt genegeerd
      { type: 'way', id: 3, tags: { golf: 'hole' }, geometry: g([C, { lat: C.lat - 0.002, lng: C.lng }]) },
    ],
  };
  const k = greensFromOverpass(osm);
  assert.deepEqual(Object.keys(k), ['7']);
  const h7 = k[7][0];
  assert.ok(haversine(h7.middle, C) < 0.1);
  assert.ok(h7.front.lat < C.lat, 'voorkant ligt aan de tee-kant (zuid)');
  assert.ok(Math.abs(h7.lengte - 334) < 2);
});

test('Dubbele holenummers: kies de lijn die past bij de scorekaartafstand', () => {
  const k = { 1: [{ lengte: 120, id: 'exec' }, { lengte: 268, id: 'champ' }] };
  const r = pickGreens(k, [{ nr: 1, afstand: 265 }, { nr: 2, afstand: 100 }]);
  assert.equal(r.greens[1].id, 'champ');
  assert.deepEqual(r.dubbel, [1]);
  assert.equal(r.greens[2], undefined);
});
