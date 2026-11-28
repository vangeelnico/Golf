// Kleine IndexedDB-wrapper. Stores: banen, spelers, rondes, greens, instellingen.
const DB_NAAM = 'golf-pwa';
const VERSIE = 1;
export const STORES = ['banen', 'spelers', 'rondes', 'greens', 'instellingen'];

let dbPromise;
function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAAM, VERSIE);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const get = (store, id) => tx(store, 'readonly', (s) => wrap(s.get(id)));
export const all = (store) => tx(store, 'readonly', (s) => wrap(s.getAll()));
export const put = (store, obj) => tx(store, 'readwrite', (s) => { s.put(obj); return obj; });
export const del = (store, id) => tx(store, 'readwrite', (s) => { s.delete(id); });

export async function getSetting(key, fallback = null) {
  const r = await get('instellingen', key);
  return r ? r.waarde : fallback;
}
export const setSetting = (key, waarde) => put('instellingen', { id: key, waarde });

/** Alle data als één object voor de back-up. */
export async function exportAll() {
  const out = { app: 'golf-pwa', versie: 1, datum: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  return out;
}

/** Back-up terugzetten. mode 'samenvoegen' overschrijft per id, 'vervangen' wist eerst alles. */
export async function importAll(data, mode = 'samenvoegen') {
  if (!data || data.app !== 'golf-pwa') throw new Error('Dit is geen back-up van deze app.');
  const db = await open();
  await new Promise((resolve, reject) => {
    const t = db.transaction(STORES, 'readwrite');
    for (const s of STORES) {
      const os = t.objectStore(s);
      if (mode === 'vervangen') os.clear();
      for (const obj of data[s] || []) if (obj && obj.id != null) os.put(obj);
    }
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

/** Vraag de browser om de opslag niet op te ruimen (Safari ruimt anders na 7 dagen niet-gebruik op). */
export async function persist() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
