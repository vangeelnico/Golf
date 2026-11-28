// Geometrie: afstanden en OSM-greens. Punten zijn { lat, lng }.

const R = 6371008.8; // gemiddelde aardstraal in meter
const rad = (d) => (d * Math.PI) / 180;

/** Haversine-afstand in meter. */
export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Lokale vlakke projectie (equirectangulair) rond een referentiepunt: op de
// schaal van een green (< 100 m) is de fout verwaarloosbaar.
function projector(ref) {
  const k = Math.cos(rad(ref.lat));
  return {
    to: (p) => ({ x: rad(p.lng - ref.lng) * R * k, y: rad(p.lat - ref.lat) * R }),
    from: (q) => ({ lat: ref.lat + (q.y / R) * (180 / Math.PI), lng: ref.lng + (q.x / (R * k)) * (180 / Math.PI) }),
  };
}

/** Zwaartepunt (oppervlakte-centroïde) van een polygoon. */
export function centroid(poly) {
  const pts = closedRing(poly);
  const pr = projector(pts[0]);
  const P = pts.map(pr.to);
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const c = P[i].x * P[i + 1].y - P[i + 1].x * P[i].y;
    A += c;
    cx += (P[i].x + P[i + 1].x) * c;
    cy += (P[i].y + P[i + 1].y) * c;
  }
  if (Math.abs(A) < 1e-9) {
    // ontaarde polygoon: gemiddelde van de punten
    const m = P.slice(0, -1).reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
    return pr.from({ x: m.x / (P.length - 1), y: m.y / (P.length - 1) });
  }
  A /= 2;
  return pr.from({ x: cx / (6 * A), y: cy / (6 * A) });
}

function closedRing(poly) {
  const a = poly[0], b = poly[poly.length - 1];
  return a.lat === b.lat && a.lng === b.lng ? poly : [...poly, a];
}

/** Ligt punt p in de polygoon? (ray casting) */
export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) &&
        p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

/** Kleinste afstand van punt tot de rand van een polygoon (0 als erin). */
export function distanceToPolygon(p, poly) {
  if (pointInPolygon(p, poly)) return 0;
  const pr = projector(p);
  const P = closedRing(poly).map(pr.to);
  let best = Infinity;
  for (let i = 0; i < P.length - 1; i++) best = Math.min(best, segDist({ x: 0, y: 0 }, P[i], P[i + 1]));
  return best;
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Voor- en achterkant van de green: de snijpunten van de speellijn met de
 * polygoon. De speellijn is het laatste segment van de hole-lijn dat de green
 * raakt, verlengd tot een rechte. Voor = eerste snijpunt gezien vanaf de tee,
 * achter = laatste.
 * @returns {{front, back}|null}
 */
export function frontBackAlongLine(poly, line) {
  if (!line || line.length < 2) return null;
  const ref = centroid(poly);
  const pr = projector(ref);
  const P = closedRing(poly).map(pr.to);
  // Zoek het laatste segment waarvan het eindpunt dicht bij/in de green ligt.
  const L = line.map(pr.to);
  let a = L[L.length - 2], b = L[L.length - 1];
  for (let i = L.length - 1; i > 0; i--) {
    if (Math.hypot(L[i - 1].x, L[i - 1].y) > 15) { a = L[i - 1]; b = L[i]; break; }
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  const ts = [];
  for (let i = 0; i < P.length - 1; i++) {
    const t = intersectLineSegment(a, dx, dy, P[i], P[i + 1]);
    if (t != null) ts.push(t);
  }
  if (ts.length < 2) return null;
  const tMin = Math.min(...ts), tMax = Math.max(...ts);
  return {
    front: pr.from({ x: a.x + tMin * dx, y: a.y + tMin * dy }),
    back: pr.from({ x: a.x + tMax * dx, y: a.y + tMax * dy }),
  };
}

// Snijpunt van de rechte a + t·d met segment [p,q]; geeft t of null.
function intersectLineSegment(a, dx, dy, p, q) {
  const ex = q.x - p.x, ey = q.y - p.y;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
  const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
  return u >= 0 && u <= 1 ? t : null;
}

/** Fallback zonder speellijn: polygoonpunten het dichtst bij en het verst van de tee. */
export function frontBackFromTee(poly, tee) {
  let near = null, far = null, dn = Infinity, df = -1;
  for (const p of poly) {
    const d = haversine(tee, p);
    if (d < dn) { dn = d; near = p; }
    if (d > df) { df = d; far = p; }
  }
  return { front: near, back: far };
}

/**
 * Verwerkt een Overpass-antwoord (`out geom`) tot greens per holenummer.
 * Koppeling: een golf=hole-lijn met `ref` geeft het holenummer; de green is de
 * green-polygoon waarin of het dichtst bij (≤ 40 m) het eindpunt van die lijn.
 * Lijnen worden in OSM soms van green naar tee getekend: we keren ze om als
 * het startpunt dichter bij de green ligt dan het eindpunt.
 *
 * @returns {Object<string, Array<{front, middle, back, polygon, lengte, bron}>>} sleutel = holenummer
 */
export function greensFromOverpass(osm) {
  const els = osm?.elements || [];
  const greens = [];
  const holes = [];
  for (const e of els) {
    const tags = e.tags || {};
    if (tags.golf === 'green') {
      const poly = polygonOf(e);
      if (poly && poly.length >= 3) greens.push({ id: e.id, poly, c: centroid(poly) });
    } else if (tags.golf === 'hole' && e.type === 'way' && e.geometry?.length >= 2) {
      holes.push({ ref: parseInt(tags.ref, 10), line: e.geometry.map((g) => ({ lat: g.lat, lng: g.lon })) });
    }
  }
  const out = {};
  for (const h of holes) {
    if (!Number.isFinite(h.ref)) continue;
    let line = h.line;
    const pick = (pt) => {
      let best = null, bd = Infinity;
      for (const g of greens) {
        const d = distanceToPolygon(pt, g.poly);
        if (d < bd) { bd = d; best = g; }
      }
      return bd <= 40 ? { g: best, d: bd } : null;
    };
    let end = pick(line[line.length - 1]);
    const start = pick(line[0]);
    if (start && (!end || start.d < end.d) && start.g !== end?.g) {
      line = [...line].reverse();
      end = start;
    }
    if (!end) continue;
    const g = end.g;
    const fb = frontBackAlongLine(g.poly, line) || frontBackFromTee(g.poly, line[0]);
    const lengte = line.slice(1).reduce((s, p, k) => s + haversine(line[k], p), 0);
    (out[h.ref] ||= []).push({ front: fb.front, middle: g.c, back: fb.back, polygon: g.poly, lengte: Math.round(lengte), bron: 'osm' });
  }
  return out;
}

/**
 * Kiest per hole de beste OSM-kandidaat. Op een terrein met meerdere banen
 * (bv. Championship + Executive) kan hetzelfde holenummer meerdere keren
 * voorkomen: we nemen de hole-lijn waarvan de lengte het best overeenkomt
 * met de afstand op de scorekaart.
 * @param {Object<string, Array>} kandidaten  uitvoer van greensFromOverpass
 * @param {Array<{nr:number, afstand:number|null}>} holes
 * @returns {{greens: Object<number, object>, dubbel: number[]}}
 */
export function pickGreens(kandidaten, holes) {
  const greens = {}, dubbel = [];
  for (const h of holes) {
    const c = kandidaten[h.nr];
    if (!c || !c.length) continue;
    if (c.length > 1) dubbel.push(h.nr);
    const best = Number.isFinite(h.afstand)
      ? [...c].sort((a, b) => Math.abs(a.lengte - h.afstand) - Math.abs(b.lengte - h.afstand))[0]
      : c[0];
    greens[h.nr] = best;
  }
  return { greens, dubbel };
}

function polygonOf(e) {
  if (e.type === 'way' && e.geometry) return e.geometry.map((g) => ({ lat: g.lat, lng: g.lon }));
  if (e.type === 'relation' && e.members) {
    const outer = e.members.find((m) => m.role === 'outer' && m.geometry);
    return outer ? outer.geometry.map((g) => ({ lat: g.lat, lng: g.lon })) : null;
  }
  return null;
}

/** Overpass-query voor greens en hole-lijnen binnen `radius` meter. */
export function overpassQuery(lat, lng, radius = 1500) {
  const a = `(around:${radius},${lat},${lng})`;
  return `[out:json][timeout:25];(way["golf"="green"]${a};relation["golf"="green"]${a};way["golf"="hole"]${a};);out geom;`;
}
