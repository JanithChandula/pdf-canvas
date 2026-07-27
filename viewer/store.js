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
  const db = await openDb();
  return tx(db, 'docs', 'readonly', (s) => s.get(fingerprint));
}

export async function saveDoc(record) {
  record.updatedAt = Date.now();
  const db = await openDb();
  return tx(db, 'docs', 'readwrite', (s) => s.put(record));
}

export async function saveImageBlob(fingerprint, imageId, blob) {
  const db = await openDb();
  return tx(db, 'images', 'readwrite', (s) =>
    s.put(blob, `${fingerprint}/${imageId}`)
  );
}

export async function getImageBlob(fingerprint, imageId) {
  const db = await openDb();
  return tx(db, 'images', 'readonly', (s) => s.get(`${fingerprint}/${imageId}`));
}

/** Delete stored blobs whose id is no longer referenced by the doc record. */
export async function pruneImageBlobs(fingerprint, liveImageIds) {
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
