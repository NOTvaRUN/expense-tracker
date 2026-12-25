const DB_NAME = 'sprintsaver-db';
// Bump only when the schema changes, and add a new `if (oldVersion < N)` step in upgrade().
// Never delete stores in a migration — that is what keeps user data safe across app updates.
const DB_VERSION = 1;
const STORES = ['categories', 'sprints', 'expenses', 'meta'];

let dbPromise = null;

function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    db.createObjectStore('categories', { keyPath: 'id' });
    db.createObjectStore('sprints', { keyPath: 'id' });
    db.createObjectStore('expenses', { keyPath: 'id' }).createIndex('sprintId', 'sprintId');
    db.createObjectStore('meta', { keyPath: 'key' });
  }
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
    req.onsuccess = () => {
      const db = req.result;
      // Let a newer app version (in another tab) upgrade the schema.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => console.warn('Database upgrade blocked: close other SprintSaver tabs.');
  });
  return dbPromise;
}

const asPromise = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const completed = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error);
});

export const DB = {
  async all(store) {
    const db = await openDB();
    return asPromise(db.transaction(store).objectStore(store).getAll());
  },
  async put(store, value) {
    const db = await openDB();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    await completed(tx);
    return value;
  },
  async putMany(store, values) {
    const db = await openDB();
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    values.forEach((v) => os.put(v));
    await completed(tx);
  },
  async del(store, id) {
    const db = await openDB();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    await completed(tx);
  },
  async deleteSprint(id) {
    const db = await openDB();
    const tx = db.transaction(['sprints', 'expenses'], 'readwrite');
    tx.objectStore('sprints').delete(id);
    const idx = tx.objectStore('expenses').index('sprintId');
    idx.openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
      const cur = e.target.result;
      if (cur) { tx.objectStore('expenses').delete(cur.primaryKey); cur.continue(); }
    };
    await completed(tx);
  },
  async getMeta(key, fallback) {
    const db = await openDB();
    const row = await asPromise(db.transaction('meta').objectStore('meta').get(key));
    return row ? row.value : fallback;
  },
  setMeta(key, value) {
    return this.put('meta', { key, value });
  },
  async exportAll() {
    const [categories, sprints, expenses, meta] = await Promise.all(STORES.map((s) => this.all(s)));
    return { app: 'sprintsaver', schema: DB_VERSION, exportedAt: new Date().toISOString(), categories, sprints, expenses, meta };
  },
  async importAll(data) {
    if (!data || data.app !== 'sprintsaver') throw new Error('This is not a SprintSaver backup file.');
    const db = await openDB();
    const tx = db.transaction(STORES, 'readwrite');
    STORES.forEach((s) => {
      const os = tx.objectStore(s);
      os.clear();
      (data[s] || []).forEach((v) => os.put(v));
    });
    await completed(tx);
  },
  async clearAll() {
    const db = await openDB();
    const tx = db.transaction(STORES, 'readwrite');
    STORES.forEach((s) => tx.objectStore(s).clear());
    await completed(tx);
  },
};
