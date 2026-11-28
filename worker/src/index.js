// Cloudflare Worker: kleine proxy naar de GolfCore Course Data API.
// - De API-sleutel staat enkel hier, als secret GOLFCORE_KEY.
// - Twee endpoints: /zoek?q=  en  /baan?slug=[&vernieuw=1]
// - CORS enkel voor ALLOWED_ORIGIN (je GitHub Pages-domein).
// - Toegangscode APP_TOKEN (header X-App-Token), zodat niemand anders je quotum opmaakt.
// - Cache in KV: een baan wordt bewaard tot je "Vernieuwen" vraagt; zoekresultaten 30 dagen.
// - Quotum: weigert boven MAANDLIMIET (450) upstream-requests per kalendermaand (UTC,
//   zoals GolfCore) en boven MINUUTLIMIET (8) per minuut. Cache-hits tellen niet mee.
//
// Endpoints volgens https://www.golfcore.org/developers/docs/ :
//   GET https://api.golfcore.org/v1/courses?q=...      (zoeken)
//   GET https://api.golfcore.org/v1/courses/{slug}     (volledige scorekaart)
//   Authorization: Bearer gc_live_…

const UPSTREAM = 'https://api.golfcore.org/v1';
const ZOEK_TTL = 60 * 60 * 24 * 30;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = origin && allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'X-App-Token', 'Access-Control-Expose-Headers': 'X-Quota, X-Cache', Vary: 'Origin' }
      : {};
    const json = (data, status = 200, extra = {}) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors, ...extra } });

    if (origin && !allowed.includes(origin)) return json({ fout: 'Origin niet toegelaten' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'GET') return json({ fout: 'Enkel GET' }, 405);
    if (!env.APP_TOKEN || !safeEqual(request.headers.get('X-App-Token') || '', env.APP_TOKEN)) return json({ fout: 'Ongeldige toegangscode (zie Instellingen in de app)' }, 401);
    if (!env.GOLFCORE_KEY) return json({ fout: 'GOLFCORE_KEY ontbreekt in de Worker' }, 500);

    const url = new URL(request.url);
    const pad = url.pathname.replace(/^\/+|\/+$/g, '');
    let cacheKey, upstreamPath, ttl, trim;
    if (pad === 'zoek') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (q.length < 2 || q.length > 80) return json({ fout: 'Zoekterm van 2 tot 80 tekens' }, 400);
      cacheKey = `zoek:${q}`;
      upstreamPath = `/courses?${new URLSearchParams({ q, limit: '20' })}`;
      ttl = ZOEK_TTL;
      trim = trimZoek;
    } else if (pad === 'baan') {
      const slug = url.searchParams.get('slug') || '';
      if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(slug)) return json({ fout: 'Ongeldige slug' }, 400);
      cacheKey = `baan:${slug}`;
      upstreamPath = `/courses/${slug}`;
    } else {
      return json({ fout: 'Onbekend endpoint. Gebruik /zoek?q= of /baan?slug=' }, 404);
    }

    const kv = env.GOLF_KV;
    const maand = new Date().toISOString().slice(0, 7);
    const minuut = new Date().toISOString().slice(0, 16);
    const limiet = parseInt(env.MAANDLIMIET || '450', 10);
    const perMin = parseInt(env.MINUUTLIMIET || '8', 10);
    const teller = parseInt((await kv.get(`teller:${maand}`)) || '0', 10);
    const quota = `${teller}/${limiet}`;

    const vernieuw = url.searchParams.get('vernieuw') === '1';
    if (!vernieuw) {
      const hit = await kv.get(cacheKey);
      if (hit) return new Response(hit, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Cache': 'HIT', 'X-Quota': quota, ...cors } });
    }

    if (teller >= limiet) return json({ fout: `Maandquotum bereikt (${limiet}). Opgeslagen banen blijven werken; nieuwe downloads kunnen weer vanaf de 1e van de maand.` }, 429, { 'X-Quota': quota });
    const minTeller = parseInt((await kv.get(`min:${minuut}`)) || '0', 10);
    if (minTeller >= perMin) return json({ fout: 'Te veel aanvragen deze minuut. Probeer zo dadelijk opnieuw.' }, 429, { 'Retry-After': '60', 'X-Quota': quota });

    // Tel vóór de call: liever een request te veel tellen dan het quotum overschrijden.
    await kv.put(`teller:${maand}`, String(teller + 1), { expirationTtl: 60 * 60 * 24 * 40 });
    await kv.put(`min:${minuut}`, String(minTeller + 1), { expirationTtl: 120 });
    const nieuwQuota = `${teller + 1}/${limiet}`;

    let res;
    try {
      res = await fetch(UPSTREAM + upstreamPath, {
        headers: {
          Authorization: `Bearer ${env.GOLFCORE_KEY}`,
          Accept: 'application/json',
          'User-Agent': `golf-pwa-proxy/1.0 (persoonlijk gebruik${env.CONTACT ? '; ' + env.CONTACT : ''})`,
        },
      });
    } catch {
      return json({ fout: 'GolfCore niet bereikbaar' }, 502, { 'X-Quota': nieuwQuota });
    }
    if (res.status === 404) return json({ fout: 'Baan niet gevonden' }, 404, { 'X-Quota': nieuwQuota });
    if (res.status === 429) return json({ fout: 'GolfCore-limiet bereikt. Probeer later opnieuw.' }, 429, { 'Retry-After': res.headers.get('Retry-After') || '60', 'X-Quota': nieuwQuota });
    if (res.status === 401) return json({ fout: 'GolfCore weigert de API-sleutel (controleer GOLFCORE_KEY)' }, 502, { 'X-Quota': nieuwQuota });
    if (!res.ok) return json({ fout: `GolfCore gaf fout ${res.status}` }, 502, { 'X-Quota': nieuwQuota });

    const data = await res.json();
    const body = JSON.stringify(trim ? trim(data) : data);
    await kv.put(cacheKey, body, ttl ? { expirationTtl: ttl } : undefined);
    return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Cache': 'MISS', 'X-Quota': nieuwQuota, ...cors } });
  },
};

function trimZoek(d) {
  return {
    total: d.total,
    courses: (d.courses || []).map((c) => ({
      slug: c.slug, name: c.name, url: c.url, city: c.city, region: c.region, country: c.country,
      lat: c.lat, lng: c.lng, hole_count: c.hole_count, par_total: c.par_total, coverage: c.coverage,
    })),
  };
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
