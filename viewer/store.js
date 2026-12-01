// IndexedDB persistence. chrome.storage.local is deliberately not used: it is
// JSON-only and quota-limited (~10MB), which pressure-sampled ink data and
// image blobs would exceed. Records are keyed by the PDF.js fingerprint so
// annotations reattach to a document regardless of its URL or filename.
//
// Two object stores:
//   docs   – one JSON record per document: { fingerprint, updatedAt, pages }
//   images – raw image Blobs keyed by `${fingerprint}/${imageId}`

const DB_NAME = 'infinite-margin-pdf';
const DB_VERSION = 1;

let dbPromise = null;
// Sample notebooks are a fresh, disposable playground in each editor tab.
// They use the same editor API without ever creating persistent user drafts.
const sampleDocs = new Map();
const sampleImages = new Map();
const isSample = fingerprint => typeof fingerprint === 'string' && fingerprint.startsWith('sample-');

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) {
        db.createObjectStore('docs', { keyPath: 'fingerprint' });
      }
      if (!db.objectStoreNames.contains('images')) {
        db.createObjectStore('images');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function loadDoc(fingerprint) {
  if (isSample(fingerprint)) return structuredClone(sampleDocs.get(fingerprint));
  const db = await openDb();
  return tx(db, 'docs', 'readonly', (s) => s.get(fingerprint));
}

export async function saveDoc(record) {
  record.updatedAt = Date.now();
  if (isSample(record.fingerprint)) { sampleDocs.set(record.fingerprint, structuredClone(record)); return; }
  const db = await openDb();
  return tx(db, 'docs', 'readwrite', (s) => s.put(record));
}

export async function saveImageBlob(fingerprint, imageId, blob) {
  if (isSample(fingerprint)) { sampleImages.set(`${fingerprint}/${imageId}`, blob); return; }
  const db = await openDb();
  return tx(db, 'images', 'readwrite', (s) =>
    s.put(blob, `${fingerprint}/${imageId}`)
  );
}

export async function getImageBlob(fingerprint, imageId) {
  if (isSample(fingerprint)) return sampleImages.get(`${fingerprint}/${imageId}`);
  const db = await openDb();
  return tx(db, 'images', 'readonly', (s) => s.get(`${fingerprint}/${imageId}`));
}

/** Delete stored blobs whose id is no longer referenced by the doc record. */
export async function pruneImageBlobs(fingerprint, liveImageIds) {
  if (isSample(fingerprint)) {
    const keep = new Set(liveImageIds.map(id => `${fingerprint}/${id}`));
    for (const key of sampleImages.keys()) if (key.startsWith(`${fingerprint}/`) && !keep.has(key)) sampleImages.delete(key);
    return;
  }
  const db = await openDb();
  const keep = new Set(liveImageIds.map((id) => `${fingerprint}/${id}`));
  const keys = await tx(db, 'images', 'readonly', (s) =>
    s.getAllKeys(IDBKeyRange.bound(`${fingerprint}/`, `${fingerprint}/￿`))
  );
  const stale = (keys || []).filter((k) => !keep.has(k));
  if (!stale.length) return;
  const t = db.transaction('images', 'readwrite');
  for (const k of stale) t.objectStore('images').delete(k);
  return new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

/** Commit a complete imported draft together, before publishing its library entry. */
export async function saveImportedDocument(record, images) {
  if (!/^notebook-[a-f0-9]{64}$/.test(record.fingerprint)) throw Error('Invalid imported notebook identity.');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['docs', 'images'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    try {
      const imageStore = t.objectStore('images');
      for (const [id, blob] of images) imageStore.put(blob, `${record.fingerprint}/${id}`);
      t.objectStore('docs').put({...record, updatedAt: Date.now()});
    } catch (error) { t.abort(); reject(error); }
  });
}

/** Roll back an unpublished import without touching any existing document. */
export async function removeImportedDocument(fingerprint, imageIds) {
  if (!/^notebook-[a-f0-9]{64}$/.test(fingerprint)) throw Error('Invalid imported notebook identity.');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['docs', 'images'], 'readwrite');
    t.objectStore('docs').delete(fingerprint);
    for (const id of imageIds) t.objectStore('images').delete(`${fingerprint}/${id}`);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
