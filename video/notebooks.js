// Shared by the classic service worker and the editor ES module.
(() => {
  const INSTALLATION_ID = 'sidepdf-installation';
  const FREE_NOTEBOOK_LIMIT = 5;
  const isNotebookId = id => /^[a-f0-9]{64}$/.test(id);
  // Older automatic captures and slide notebooks have a source URL. Regular
  // notebooks keep their own allowance even after video pages are added.
  const isVideoNotebook = record => record.videoNotebook === true || !!record.url;
  let opened;
  const db = () => opened ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('sidepdf-video-notes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('notebooks', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function change(id, update, { freeCreation = false } = {}) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('notebooks', update ? 'readwrite' : 'readonly');
      const store = tx.objectStore('notebooks');
      const request = store.get(id);
      let value;
      request.onsuccess = () => {
        value = request.result;
        if (!update) return;
        const previous = value;
        try {
          value = update(previous);
          value.createdAt ||= previous?.createdAt || Date.now();
          value.updatedAt = Date.now();
        } catch (error) {
          tx.abort();
          reject(error);
          return;
        }
        const save = () => {
          try { store.put(value); }
          catch(error) { tx.abort(); reject(error); }
        };
        if (previous || !freeCreation || !isNotebookId(id)) {
          save();
          return;
        }
        // Count and write in the same transaction, including across editor tabs.
        let count = 0;
        const video = isVideoNotebook(value);
        const records = store.openCursor();
        records.onsuccess = () => {
          const cursor = records.result;
          if (!cursor) { save(); return; }
          if (isNotebookId(cursor.key) && isVideoNotebook(cursor.value) === video && ++count >= FREE_NOTEBOOK_LIMIT) {
            tx.abort();
            reject(Object.assign(new Error('You’re out of your free limit.'), {code:'FREE_LIMIT'}));
            return;
          }
          cursor.continue();
        };
      };
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  async function list() {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('notebooks', 'readonly');
      const request = tx.objectStore('notebooks').openCursor();
      const items = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const record = cursor.value;
        if (isNotebookId(record.id)) items.push({id:record.id,title:record.title,videoNotebook:isVideoNotebook(record),imported:!!record.imported,hiddenFromLibrary:record.hiddenFromLibrary===true,captures:record.captures?.length || 0,updatedAt:record.updatedAt || 0,createdAt:record.createdAt || 0});
        cursor.continue();
      };
      tx.oncomplete = () => resolve(items);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function remove(id) {
    const database=await db();
    return new Promise((resolve,reject)=>{
      const tx=database.transaction('notebooks','readwrite');tx.objectStore('notebooks').delete(id);
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async function pruneReviews(before) {
    const database=await db();
    return new Promise((resolve,reject)=>{
      const tx=database.transaction('notebooks','readwrite'),request=tx.objectStore('notebooks').openCursor();
      request.onsuccess=()=>{const c=request.result;if(!c)return;if(c.value.id.startsWith('slide-review-') && (c.value.updatedAt||0)<before)c.delete();c.continue();};
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async function getInstallation() {
    const existing = await change(INSTALLATION_ID);
    // A concurrent editor or update may have recorded the date after the read.
    return existing || change(INSTALLATION_ID, record => record || {id:INSTALLATION_ID});
  }
  async function proWelcome(userId, pending) {
    const id = 'sidepdf-pro-welcome:' + userId;
    const existing = await change(id);
    if (existing || pending === undefined) return existing;
    return change(id, record => record || {id, pending});
  }
  globalThis.videoNotebooks = { get: id => change(id), change, list, remove, pruneReviews, getInstallation, proWelcome, freeNotebookLimit:FREE_NOTEBOOK_LIMIT };
})();
