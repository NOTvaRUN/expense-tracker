const DB_NAME = 'sprintsaver-db';
// Bump only when the schema changes, and add a new `if (oldVersion < N)` step in upgrade().
// Never delete stores in a migration — that is what keeps user data safe across app updates.
const DB_VERSION = 2;
const STORES = ['categories', 'sprints', 'expenses', 'meta'];

let dbPromise = null;

function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    db.createObjectStore('categories', { keyPath: 'id' });
    db.createObjectStore('sprints', { keyPath: 'id' });
    db.createObjectStore('expenses', { keyPath: 'id' }).createIndex('sprintId', 'sprintId');
    db.createObjectStore('meta', { keyPath: 'key' });
  }
  if (oldVersion < 2) db.createObjectStore('sync', { keyPath: 'key' });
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
  async deleteSprint(id, projectId) {
    const db = await openDB();
    const stores = ['sprints', 'expenses', 'meta'];
    if (projectId) stores.push('sync');
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore('sprints').delete(id);
    const idx = tx.objectStore('expenses').index('sprintId');
    idx.openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
      const cur = e.target.result;
      if (cur) { tx.objectStore('expenses').delete(cur.primaryKey); cur.continue(); }
    };
    const meta = tx.objectStore('meta');
    const celebrated = meta.get('celebrated');
    celebrated.onsuccess = () => {
      const ids = celebrated.result?.value;
      if (ids?.includes(id)) meta.put({ key: 'celebrated', value: ids.filter((sprintId) => sprintId !== id) });
    };
    if (projectId) {
      tx.objectStore('sync').openCursor().onsuccess = (e) => {
        const cur = e.target.result;
        if (!cur) return;
        const row = cur.value;
        if ((row.key === `current:${projectId}` && row.data?.sprint?.id === id)
          || (row.key.startsWith('expense:') && row.project === projectId && row.sprintId === id)) {
          cur.delete();
        }
        cur.continue();
      };
    }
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
  async recordGameProgress(ids, level) {
    const db = await openDB();
    const tx = db.transaction('meta', 'readwrite');
    const meta = tx.objectStore('meta');
    const savedBadges = meta.get('badges'), savedLevel = meta.get('level');
    let record;
    savedLevel.onsuccess = () => {
      const badges = new Set(savedBadges.result?.value || []);
      const oldLevel = savedLevel.result?.value ?? 1;
      const fresh = ids.filter((id) => !badges.has(id));
      fresh.forEach((id) => badges.add(id));
      record = { badges: [...badges], fresh, level: Math.max(level, oldLevel), levelUp: level > oldLevel };
      if (fresh.length) meta.put({ key: 'badges', value: record.badges });
      if (record.levelUp) meta.put({ key: 'level', value: record.level });
    };
    await completed(tx);
    return record;
  },
  async commitSync(rows, keys = [], history = null) {
    const db = await openDB();
    const tx = db.transaction(history ? ['sync', 'categories', 'sprints', 'expenses'] : ['sync'], 'readwrite');
    const sync = tx.objectStore('sync');
    rows.forEach((row) => sync.put(row));
    keys.forEach((key) => sync.delete(key));
    if (history) saveHistory(tx, history);
    await completed(tx);
  },
  async addSprintHistory(history, newOnly = true) {
    const db = await openDB();
    const tx = db.transaction(['categories', 'sprints', 'expenses'], 'readwrite');
    saveHistory(tx, history, newOnly);
    await completed(tx);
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
    const stores = [...STORES, 'sync'];
    const tx = db.transaction(stores, 'readwrite');
    stores.forEach((s) => tx.objectStore(s).clear());
    await completed(tx);
  },
};

function saveHistory(tx, { sprint, categories, expenses, participants }, newOnly = false) {
  const sprints = tx.objectStore('sprints'), items = tx.objectStore('categories'), entries = tx.objectStore('expenses');
  const add = () => {
    sprints.add({ ...sprint, historyCategories: categories, ...(participants ? { participants } : {}) });
    categories.forEach((item) => {
      const existing = items.getKey(item.id);
      existing.onsuccess = () => { if (existing.result === undefined) items.add({ ...item, archived: true }); };
    });
    expenses.forEach((e) => entries.add(e));
  };
  if (newOnly) add();
  else {
    const existing = sprints.getKey(sprint.id);
    existing.onsuccess = () => { if (existing.result === undefined) add(); };
  }
}
