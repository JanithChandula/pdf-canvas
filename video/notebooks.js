// Shared by the classic service worker and the editor ES module.
(() => {
  const INSTALLATION_ID = 'sidepdf-installation';
  let opened;
  const db = () => opened ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('sidepdf-video-notes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('notebooks', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function change(id, update) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('notebooks', update ? 'readwrite' : 'readonly');
      const store = tx.objectStore('notebooks');
      const request = store.get(id);
      let value;
      request.onsuccess = () => {
        value = request.result;
        if (update) {
          try { const createdAt = value?.createdAt; value = update(value); value.createdAt ||= createdAt || Date.now(); value.updatedAt = Date.now(); store.put(value); }
          catch(error) { tx.abort(); reject(error); }
        }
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
        if (/^[a-f0-9]{64}$/.test(record.id)) items.push({id:record.id,title:record.title,imported:!!record.imported,hiddenFromLibrary:record.hiddenFromLibrary===true,captures:record.captures?.length || 0,updatedAt:record.updatedAt || 0,createdAt:record.createdAt || 0});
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
  globalThis.videoNotebooks = { get: id => change(id), change, list, remove, pruneReviews, getInstallation, proWelcome };
})();
