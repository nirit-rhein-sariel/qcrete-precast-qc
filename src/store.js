// Cloud storage on Firebase (Spark / no-cost plan).
// - One shared account; the "connection code" is its password, entered once per device.
// - Reports, settings and photos live in Cloud Firestore. Photos are stored compressed
//   (base64 JPEG) as their own documents, because the Spark plan has no file storage.
// - Firestore's offline cache keeps the app working without reception and syncs later.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, getDoc, getDocFromCache, deleteDoc, onSnapshot, query, orderBy, limit,
} from 'firebase/firestore';

export const ACCOUNT_EMAIL = 'inspector@precast-qc.app';
const isInline = (r) => /^(data:|blob:|https?:)/.test(r);

// ---------- image compression ----------
export function compressImage(file, maxSide = 1280, quality = 0.7) {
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
      let q = quality, data = cv.toDataURL('image/jpeg', q);
      while (data.length > 700000 && q > 0.35) { q -= 0.1; data = cv.toDataURL('image/jpeg', q); }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('לא ניתן לקרוא את התמונה')); };
    img.src = url;
  });
}

// ---------- photo cache (photo id -> data URL) ----------
const photoCache = new Map();
const pending = new Map();
const listeners = new Set();
let fsRef = null;

export function photoUrl(ref) {
  if (!ref) return '';
  if (isInline(ref)) return ref;
  return photoCache.get(ref) || '';
}
export async function loadPhotos(refs) {
  if (!fsRef) return;
  const need = [...new Set(refs)].filter((r) => r && !isInline(r) && !photoCache.has(r));
  if (!need.length) return;
  await Promise.all(need.map((id) => {
    if (!pending.has(id)) {
      const ref = doc(fsRef, 'photos', id);
      // photos never change, so the local cache is tried first (saves daily read quota)
      pending.set(id, getDocFromCache(ref).catch(() => null)
        .then((c) => (c && c.exists() ? c : getDoc(ref)))
        .then((s) => { if (s && s.exists()) photoCache.set(id, s.data().data); })
        .catch(() => {}).finally(() => pending.delete(id)));
    }
    return pending.get(id);
  }));
  listeners.forEach((f) => f());
}
export function onPhotosLoaded(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function photoRefsOf(r) {
  const out = [];
  for (const e of r.elements || []) for (const f of Object.values(e.findings || {})) out.push(...(f.photos || []));
  return out;
}

const rid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = (o) => JSON.parse(JSON.stringify(o));

// ---------- connection (auth) ----------
export function initCloud() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) return null;
  const app = initializeApp(cfg);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  let fs;
  try {
    fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: 300 * 1024 * 1024 }) });
  } catch {
    fs = initializeFirestore(app, {});
  }
  fsRef = fs;
  return {
    onAuth(cb) { return onAuthStateChanged(auth, cb); },
    async connect(code) {
      try { await signInWithEmailAndPassword(auth, ACCOUNT_EMAIL, code.trim()); }
      catch (e) {
        const c = e?.code || '';
        if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email') || c.includes('missing-password'))
          throw new Error('קוד החיבור שגוי');
        if (c.includes('too-many-requests')) throw new Error('יותר מדי ניסיונות – נסו שוב בעוד כמה דקות');
        if (c.includes('network')) throw new Error('אין חיבור לאינטרנט – החיבור הראשון דורש רשת');
        throw new Error('החיבור נכשל');
      }
    },
    disconnect() { return signOut(auth); },
    store: () => createStore(fs),
  };
}

// ---------- data store ----------
function createStore(fs) {
  let onError = () => {};
  const report = (e) => {
    const c = e?.code || '';
    onError({ code: c.includes('resource-exhausted') ? 'quota_exceeded' : c.includes('permission') ? 'invalid_argument' : 'error' });
  };
  let reportsCache = [];

  return {
    mode: 'cloud',
    persisted: true,
    setErrorHandler(fn) { onError = fn; },
    isBusy() { return false; },

    subscribeReports(next, err) {
      const q = query(collection(fs, 'reports'), orderBy('date', 'desc'), limit(1000));
      return onSnapshot(q, { includeMetadataChanges: false }, (snap) => {
        reportsCache = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        next(reportsCache, { fromCache: snap.metadata.fromCache });
      }, (e) => { report(e); err && err(e); });
    },
    subscribeConfig(next) {
      return onSnapshot(doc(fs, 'config', 'main'), (s) => next(s.exists() ? s.data() : null), report);
    },
    // Writes are not awaited: offline they are queued locally and synced later.
    saveReport(r) { setDoc(doc(fs, 'reports', r.id), clean(r)).catch(report); },
    async deleteReport(id) {
      const r = reportsCache.find((x) => x.id === id);
      deleteDoc(doc(fs, 'reports', id)).catch(report);
      const used = new Set(reportsCache.filter((x) => x.id !== id).flatMap(photoRefsOf));
      (r ? photoRefsOf(r) : []).filter((p) => !isInline(p) && !used.has(p))
        .forEach((p) => deleteDoc(doc(fs, 'photos', p)).catch(() => {}));
    },
    async saveConfig(cfg) { setDoc(doc(fs, 'config', 'main'), clean(cfg)).catch(report); },
    async uploadPhoto(file) {
      const data = await compressImage(file);
      const id = rid();
      photoCache.set(id, data);
      setDoc(doc(fs, 'photos', id), { data, createdAt: Date.now() }).catch(report);
      return id;
    },

    // ---------- backup ----------
    async exportBackup(onProgress) {
      const ids = [...new Set(reportsCache.flatMap(photoRefsOf))].filter((p) => !isInline(p));
      const photos = {};
      let n = 0;
      for (const id of ids) {
        if (!photoCache.has(id)) await loadPhotos([id]);
        if (photoCache.has(id)) photos[id] = photoCache.get(id);
        onProgress && onProgress(++n, ids.length);
      }
      const cfgSnap = await getDoc(doc(fs, 'config', 'main')).catch(() => null);
      const data = { app: 'ramet-qc', version: 2, exportedAt: new Date().toISOString(), config: cfgSnap?.exists() ? cfgSnap.data() : null, reports: reportsCache, photos };
      return new Blob([JSON.stringify(data)], { type: 'application/json' });
    },
    async importBackup(file) {
      const data = JSON.parse(await file.text());
      if (data.app !== 'ramet-qc' || !Array.isArray(data.reports)) throw new Error('הקובץ אינו גיבוי של האפליקציה');
      const entries = Object.entries(data.photos || {});
      for (const [id, d] of entries) { photoCache.set(id, d); setDoc(doc(fs, 'photos', id), { data: d, createdAt: Date.now() }).catch(report); }
      for (const r of data.reports) setDoc(doc(fs, 'reports', r.id), clean(r)).catch(report);
      if (data.config) setDoc(doc(fs, 'config', 'main'), clean(data.config)).catch(report);
      return { reports: data.reports.length, photos: entries.length };
    },
    async usage() { return null; },
  };
}
