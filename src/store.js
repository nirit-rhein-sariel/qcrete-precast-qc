// On-device storage: reports, settings and photos are kept in the phone's
// browser database (IndexedDB). Single user, no login.

const DB_NAME = 'ramet-qc';
const DB_VER = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('reports')) db.createObjectStore('reports', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('abort'));
  });
}

// ---------- image compression ----------
export function compressImage(file, maxSide = 1600, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width: w, height: h } = img;
      const k = Math.min(1, maxSide / Math.max(w, h));
      w = Math.round(w * k); h = Math.round(h * k);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('compress'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('לא ניתן לקרוא את התמונה')); };
    img.src = url;
  });
}

// ---------- photo URL cache (photo id -> blob: URL) ----------
const urlCache = new Map();
const listeners = new Set();
let dbRef = null;

export function photoUrl(ref) {
  if (!ref) return '';
  if (/^(data:|blob:|https?:)/.test(ref)) return ref;
  return urlCache.get(ref) || '';
}

export async function loadPhotos(refs) {
  const need = refs.filter((r) => r && !/^(data:|blob:|https?:)/.test(r) && !urlCache.has(r));
  if (!need.length || !dbRef) return;
  await Promise.all(need.map(async (id) => {
    const blob = await tx(dbRef, 'photos', 'readonly', (s) => s.get(id));
    if (blob) urlCache.set(id, URL.createObjectURL(blob));
  }));
  listeners.forEach((f) => f());
}
export function onPhotosLoaded(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
async function dataURLToBlob(d) {
  const r = await fetch(d);
  return r.blob();
}

const rid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- store ----------
export async function createStore() {
  const db = await openDB();
  dbRef = db;
  let persisted = false;
  try { persisted = await navigator.storage?.persisted?.(); } catch {}
  if (!persisted) { try { persisted = await navigator.storage?.persist?.(); } catch {} }

  const repSubs = new Set(), cfgSubs = new Set();
  let reports = await tx(db, 'reports', 'readonly', (s) => s.getAll()) || [];
  let config = await tx(db, 'kv', 'readonly', (s) => s.get('config')) || null;
  let onError = () => {};
  const sorted = () => [...reports].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const emitReports = () => repSubs.forEach((f) => f(sorted(), { fromCache: false }));
  const emitConfig = () => cfgSubs.forEach((f) => f(config, { fromCache: false }));

  const queues = {};

  return {
    mode: 'device',
    persisted,
    setErrorHandler(fn) { onError = fn; },
    isBusy(id) { const q = queues[id]; return !!(q && (q.busy || q.next)); },
    subscribeReports(next) { repSubs.add(next); setTimeout(() => next(sorted(), { fromCache: false }), 0); return () => repSubs.delete(next); },
    subscribeConfig(next) { cfgSubs.add(next); setTimeout(() => next(config, { fromCache: false }), 0); return () => cfgSubs.delete(next); },

    saveReport(r) {
      const copy = JSON.parse(JSON.stringify(r));
      const i = reports.findIndex((x) => x.id === r.id);
      if (i >= 0) reports[i] = copy; else reports.push(copy);
      const q = queues[r.id] || (queues[r.id] = { busy: false, next: null });
      q.next = copy;
      if (!q.busy) {
        (async () => {
          q.busy = true;
          while (q.next) {
            const data = q.next; q.next = null;
            try { await tx(db, 'reports', 'readwrite', (s) => s.put(data)); }
            catch (e) { onError({ code: e?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'error' }); }
          }
          q.busy = false;
          emitReports();
        })();
      }
    },
    async deleteReport(id) {
      const r = reports.find((x) => x.id === id);
      reports = reports.filter((x) => x.id !== id);
      await tx(db, 'reports', 'readwrite', (s) => s.delete(id));
      // remove photos that belonged only to this report
      const used = new Set(reports.flatMap(photoRefsOf));
      const gone = (r ? photoRefsOf(r) : []).filter((p) => !used.has(p) && !/^(data:|blob:|https?:)/.test(p));
      if (gone.length) await tx(db, 'photos', 'readwrite', (s) => { gone.forEach((p) => s.delete(p)); });
      emitReports();
    },
    async saveConfig(cfg) {
      config = JSON.parse(JSON.stringify(cfg));
      await tx(db, 'kv', 'readwrite', (s) => s.put(config, 'config'));
      emitConfig();
    },
    async uploadPhoto(file) {
      const blob = await compressImage(file);
      const id = rid();
      try { await tx(db, 'photos', 'readwrite', (s) => s.put(blob, id)); }
      catch (e) { throw { code: e?.name === 'QuotaExceededError' ? 'quota_or_state' : 'error' }; }
      urlCache.set(id, URL.createObjectURL(blob));
      return id;
    },

    // ---------- backup ----------
    async exportBackup(onProgress) {
      const ids = [...new Set(reports.flatMap(photoRefsOf))].filter((p) => !/^(data:|blob:|https?:)/.test(p));
      const photos = {};
      let n = 0;
      for (const id of ids) {
        const blob = await tx(db, 'photos', 'readonly', (s) => s.get(id));
        if (blob) photos[id] = await blobToDataURL(blob);
        onProgress && onProgress(++n, ids.length);
      }
      const data = { app: 'ramet-qc', version: 1, exportedAt: new Date().toISOString(), config, reports, photos };
      return new Blob([JSON.stringify(data)], { type: 'application/json' });
    },
    async importBackup(file) {
      const data = JSON.parse(await file.text());
      if (data.app !== 'ramet-qc' || !Array.isArray(data.reports)) throw new Error('הקובץ אינו גיבוי של האפליקציה');
      const entries = Object.entries(data.photos || {});
      for (const [id, d] of entries) {
        const blob = await dataURLToBlob(d);
        await tx(db, 'photos', 'readwrite', (s) => s.put(blob, id));
      }
      await tx(db, 'reports', 'readwrite', (s) => { data.reports.forEach((r) => s.put(r)); });
      const byId = new Map(reports.map((r) => [r.id, r]));
      data.reports.forEach((r) => byId.set(r.id, r));
      reports = [...byId.values()];
      if (data.config) { config = data.config; await tx(db, 'kv', 'readwrite', (s) => s.put(config, 'config')); emitConfig(); }
      emitReports();
      return { reports: data.reports.length, photos: entries.length };
    },
    async usage() {
      try { const e = await navigator.storage.estimate(); return e; } catch { return null; }
    },
  };
}

export function photoRefsOf(r) {
  const out = [];
  for (const e of r.elements || []) for (const f of Object.values(e.findings || {})) out.push(...(f.photos || []));
  return out;
}
