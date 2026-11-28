import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';

class KV {
  constructor() { this.m = new Map(); }
  async get(k) { return this.m.has(k) ? this.m.get(k) : null; }
  async put(k, v) { this.m.set(k, v); }
}
const ORIGIN = 'https://voorbeeld.github.io';
let env, calls;
beforeEach(() => {
  env = { GOLFCORE_KEY: 'gc_live_test', APP_TOKEN: 'geheim', ALLOWED_ORIGIN: ORIGIN, MAANDLIMIET: '3', MINUUTLIMIET: '8', GOLF_KV: new KV() };
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/courses/onbekend')) return new Response('{}', { status: 404 });
    if (url.includes('/courses?')) return Response.json({ total: 1, courses: [{ slug: 'x', name: 'X', extra: 'weg', coverage: {} }] });
    return Response.json({ slug: 'x', name: 'X', layouts: [] });
  };
});
const req = (path, h = {}) => new Request('https://w.dev' + path, { headers: { Origin: ORIGIN, 'X-App-Token': 'geheim', ...h } });

test('Sleutel gaat als Bearer naar GolfCore, nooit terug naar de browser', async () => {
  const r = await worker.fetch(req('/baan?slug=x'), env);
  assert.equal(r.status, 200);
  assert.equal(calls[0].url, 'https://api.golfcore.org/v1/courses/x');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer gc_live_test');
  const body = await r.text();
  assert.ok(!body.includes('gc_live'));
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('CORS: vreemde origin wordt geweigerd', async () => {
  const r = await worker.fetch(req('/zoek?q=ternesse', { Origin: 'https://evil.example' }), env);
  assert.equal(r.status, 403);
  assert.equal(calls.length, 0);
});

test('Toegangscode verplicht', async () => {
  const r = await worker.fetch(req('/zoek?q=ternesse', { 'X-App-Token': 'fout' }), env);
  assert.equal(r.status, 401);
});

test('Zoeken: resultaat wordt ingekort en gecachet (cache-hit kost niets)', async () => {
  const r1 = await worker.fetch(req('/zoek?q=Ternesse'), env);
  const d = await r1.json();
  assert.equal(d.courses[0].extra, undefined);
  assert.equal(r1.headers.get('X-Cache'), 'MISS');
  const r2 = await worker.fetch(req('/zoek?q=ternesse%20'), env);
  assert.equal(r2.headers.get('X-Cache'), 'HIT');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/courses\?q=ternesse&limit=20$/);
});

test('Baan blijft in cache tot vernieuw=1', async () => {
  await worker.fetch(req('/baan?slug=x'), env);
  await worker.fetch(req('/baan?slug=x'), env);
  assert.equal(calls.length, 1);
  await worker.fetch(req('/baan?slug=x&vernieuw=1'), env);
  assert.equal(calls.length, 2);
});

test('Maandlimiet: weigert boven het maximum', async () => {
  for (const s of ['a', 'b', 'c']) assert.equal((await worker.fetch(req('/baan?slug=' + s), env)).status, 200);
  const r = await worker.fetch(req('/baan?slug=d'), env);
  assert.equal(r.status, 429);
  assert.equal(calls.length, 3);
  // gecachete baan blijft wel werken
  assert.equal((await worker.fetch(req('/baan?slug=a'), env)).status, 200);
});

test('Minuutlimiet', async () => {
  env.MAANDLIMIET = '100'; env.MINUUTLIMIET = '2';
  await worker.fetch(req('/baan?slug=a'), env);
  await worker.fetch(req('/baan?slug=b'), env);
  const r = await worker.fetch(req('/baan?slug=c'), env);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('Retry-After'), '60');
});

test('Invoercontrole en onbekende endpoints', async () => {
  assert.equal((await worker.fetch(req('/baan?slug=../../usage'), env)).status, 400);
  assert.equal((await worker.fetch(req('/zoek?q=a'), env)).status, 400);
  assert.equal((await worker.fetch(req('/usage'), env)).status, 404);
  assert.equal((await worker.fetch(req('/baan?slug=onbekend'), env)).status, 404);
});

test('Preflight', async () => {
  const r = await worker.fetch(new Request('https://w.dev/zoek', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('Access-Control-Allow-Headers'), 'X-App-Token');
});
