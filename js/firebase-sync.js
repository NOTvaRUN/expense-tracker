import { MAX_SHARED_EXPENSES, RETENTION_MS, validateSprintData } from './sprint-data.js';

const SDK = 'https://www.gstatic.com/firebasejs/12.5.0/';
const ITEM_ID = /^[a-zA-Z0-9_-]{1,100}$/;
const ITEM_COLOR = /^#[0-9a-f]{6}$/i;

export const catalogNameKey = (name) => name.trim().toLowerCase();

export function mergeCatalogItems(current, changes, createdIds) {
  const items = new Map(current.map((item) => [item.id, item]));
  changes.forEach((item) => {
    if (items.has(item.id) || createdIds.has(item.id)) items.set(item.id, item);
  });
  const names = new Set();
  for (const { name } of items.values()) {
    const key = catalogNameKey(name);
    if (names.has(key)) throw new Error(`An item named "${name.trim()}" already exists in Firebase. Use a different name and sync again.`);
    names.add(key);
  }
  return [...items.values()];
}

export function parseFirebaseConfig(input) {
  let value;
  try { value = JSON.parse(input); } catch { throw new Error('Paste the Firebase web app configuration as JSON, not JavaScript.'); }
  const { apiKey, projectId, appId, databaseURL } = value ?? {};
  if (value?.private_key || value?.client_email || typeof apiKey !== 'string' || !/^[\w-]{25,80}$/.test(apiKey)
    || typeof projectId !== 'string' || !/^[a-z][a-z0-9-]{4,29}$/.test(projectId)
    || typeof appId !== 'string' || !/^\d+:\d+:web:[a-f\d]+$/i.test(appId)) {
    throw new Error('Enter the web app apiKey, projectId and appId only. Never use a service-account key.');
  }
  if (databaseURL !== undefined && (typeof databaseURL !== 'string'
    || !/^https:\/\/[a-z0-9.-]+(?:\.[a-z]+)?(?:\.firebaseio\.com|\.firebasedatabase\.app)$/i.test(databaseURL))) {
    throw new Error('databaseURL must be a Firebase Realtime Database HTTPS URL.');
  }
  return { apiKey, projectId, appId, ...(databaseURL ? { databaseURL } : {}) };
}

export async function connectFirebase(config, emulator) {
  const [app, auth, fs, rtdb] = await Promise.all([
    import(`${SDK}firebase-app.js`), import(`${SDK}firebase-auth.js`), import(`${SDK}firebase-firestore.js`),
    import(`${SDK}firebase-database.js`),
  ]);
  const firebase = app.initializeApp(config, config.projectId);
  const authClient = auth.getAuth(firebase);
  const db = fs.getFirestore(firebase);
  const realtime = rtdb.getDatabase(firebase, config.databaseURL || `https://${config.projectId}-default-rtdb.firebaseio.com`);
  if (emulator) {
    auth.connectAuthEmulator(authClient, 'http://127.0.0.1:9099', { disableWarnings: true });
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  await authClient.authStateReady();
  const user = authClient.currentUser || (await auth.signInAnonymously(authClient)).user;
  const current = fs.doc(db, 'shared', 'current');
  const catalog = fs.doc(db, 'sharedCatalog', 'items');
  const archive = (id) => fs.doc(db, 'sprintArchives', id);
  const changeRef = rtdb.ref(realtime, 'sprintChanges/current');

  const readCatalog = (snapshot) => {
    if (!snapshot.exists()) return null;
    const { items } = snapshot.data();
    if (!Array.isArray(items) || items.length > 200 || items.some((item) => typeof item?.name !== 'string'
      || typeof item.id !== 'string' || !ITEM_ID.test(item.id)
      || typeof item.color !== 'string' || !ITEM_COLOR.test(item.color))) {
      throw new Error('Firebase item catalog is invalid.');
    }
    return items;
  };

  const read = (snapshot) => {
    if (!snapshot.exists()) return null;
    const { sprint, categories, currency, owners, archives: index = {} } = snapshot.data();
    const archives = Object.fromEntries(Object.entries(index).map(([id, entry]) => [
      id, { name: entry.name, end: entry.end, endedManually: entry.endedManually, expiresAt: entry.archivedAt.toMillis() + RETENTION_MS },
    ]));
    if (sprint === null) return { sprint, currency, archives };
    const expenses = Object.entries(owners).flatMap(([device, entries]) =>
      Object.values(entries).map((e) => ({ ...e, author: { ...e.author, id: device } })));
    return { ...validateSprintData({ sprint, categories, expenses, currency }), archives };
  };

  return {
    uid: user.uid,
    async isOwner() {
      const member = await fs.getDocFromServer(fs.doc(db, 'members', user.uid));
      return member.data()?.role === 'owner';
    },
    subscribeChanges(onChange) {
      return rtdb.onValue(changeRef, (snapshot) => {
        onChange(snapshot.exists() ? snapshot.val() : null);
      }, (err) => onChange({ error: err.code || err.message }));
    },
    subscribeCatalogChanges(onChange, onError) {
      return fs.onSnapshot(catalog, { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        let items;
        try {
          items = readCatalog(snapshot) ?? [];
        } catch (err) {
          onError(err);
          return;
        }
        onChange(items);
      }, onError);
    },
    async saveCatalog(items, createdIds) {
      const clean = items.map((item, order) => ({
        id: item.id,
        name: String(item.name || '').trim().slice(0, 40).trimEnd(),
        emoji: String(item.emoji || '').slice(0, 160),
        color: ITEM_COLOR.test(item.color) ? item.color : '#777777',
        defaultAmount: Number.isFinite(item.defaultAmount) ? Math.max(0, item.defaultAmount) : 0,
        order: Number.isFinite(item.order) ? item.order : order,
        archived: item.archived === true,
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
      })).filter((item) => ITEM_ID.test(item.id) && item.name);
      await fs.runTransaction(db, async (tx) => {
        const current = readCatalog(await tx.get(catalog)) ?? [];
        const currentIds = new Set(current.map(({ id }) => id));
        if (!clean.some(({ id }) => createdIds.has(id) || currentIds.has(id))) return;
        const items = mergeCatalogItems(current, clean, createdIds);
        if (items.length > 200) throw new Error('The Firebase item catalog has reached its 200-item limit.');
        tx.set(catalog, { items, updatedAt: fs.serverTimestamp(), updatedBy: user.uid });
      });
    },
    async publishChange(sprintId) {
      await rtdb.runTransaction(changeRef, (before) => {
        if (before && before.sprintId === sprintId && before.actor === user.uid) {
          return { ...before, revision: (before.revision || 0) + 1, changedAt: Date.now() };
        }
        return { revision: (before?.revision || 0) + 1, sprintId, actor: user.uid, changedAt: Date.now() };
      });
    },
    async publishSprintCleared(id) {
      await rtdb.runTransaction(changeRef, (before) => {
        if (before?.sprintId && before.sprintId !== id) return;
        return { revision: (before?.revision || 0) + 1, sprintId: '', actor: user.uid, changedAt: Date.now() };
      });
    },
    async load() {
      return read(await fs.getDocFromServer(current));
    },
    async loadArchive(id) {
      const data = read(await fs.getDocFromServer(archive(id)));
      if (!data?.sprint) throw new Error('This shared archive is no longer available.');
      return data;
    },
    async saveExpenses(sprint, changes) {
      const fields = ['writeSprintId', sprint.id, 'writeStart', sprint.start, 'writeEnd', sprint.end];
      for (const { id, expense } of changes) {
        const value = expense ? { ...expense, author: { name: expense.author.name, emoji: expense.author.emoji } } : fs.deleteField();
        fields.push(new fs.FieldPath('owners', user.uid, id), value);
      }
      await fs.runTransaction(db, async (tx) => { tx.update(current, ...fields); });
      const server = read(await fs.getDocFromServer(current));
      if (server?.sprint?.id !== sprint.id) throw new Error('Firestore did not confirm the saved expense changes.');
      await this.publishChange(sprint.id);
      return server;
    },
    async saveSprint(data, expectedId) {
      const clean = validateSprintData({ ...data, expenses: [] });
      checkSharedCapacity(clean);
      const result = await fs.runTransaction(db, async (tx) => {
        const snapshot = await tx.get(current);
        const workspace = read(snapshot);
        const before = workspace?.sprint ? workspace : null;
        if ((before?.sprint.id ?? null) !== expectedId) throw new Error('The shared sprint changed. Sync before making changes.');
        const { sprint, categories, currency } = clean;
        if (workspace && workspace.currency !== currency) throw new Error('Use the shared workspace currency.');
        const same = before?.sprint.id === sprint.id;
        if (same) {
          const expenses = before.expenses;
          validateSprintData({ ...clean, expenses });
          checkSharedCapacity({ ...clean, expenses });
          tx.update(current, { sprint, categories, writeSprintId: sprint.id, writeStart: sprint.start, writeEnd: sprint.end });
          return { current: { ...clean, expenses, archives: before.archives } };
        }
        if (before && (!before.sprint.end || before.sprint.end >= sprint.start)) {
          throw new Error('End the previous shared sprint before starting a new one, and choose a later start date.');
        }
        const index = { ...snapshot.data()?.archives };
        const archives = { ...workspace?.archives };
        if (before) {
          const { sprint: oldSprint, categories: oldCategories, owners } = snapshot.data();
          tx.set(archive(oldSprint.id), { sprint: oldSprint, categories: oldCategories, owners, currency, archivedAt: fs.serverTimestamp() });
          const details = { name: oldSprint.name, end: oldSprint.end, endedManually: oldSprint.endedManually === true };
          index[oldSprint.id] = { ...details, archivedAt: fs.serverTimestamp() };
          archives[oldSprint.id] = { ...details, expiresAt: Date.now() + RETENTION_MS };
        }
        tx.set(current, { sprint, categories, currency, archives: index, owners: {},
          writeSprintId: sprint.id, writeStart: sprint.start, writeEnd: sprint.end });
        return { current: { ...clean, archives }, previous: before };
      });
      const server = read(await fs.getDocFromServer(current));
      if (server?.sprint?.id !== clean.sprint.id) throw new Error('Firestore did not confirm the sprint update.');
      await this.publishChange(clean.sprint.id);
      return { ...result, current: server };
    },
    async clearSprint(expectedId) {
      await fs.runTransaction(db, async (tx) => {
        const snapshot = await tx.get(current);
        const data = snapshot.data();
        if (!data || data.sprint === null) return;
        if (data.sprint.id !== expectedId) throw new Error('The shared sprint changed. Sync before clearing it.');
        tx.set(current, { sprint: null, currency: data.currency, archives: data.archives });
      });
    },
    async removeExpired(id) {
      await fs.runTransaction(db, async (tx) => {
        tx.delete(archive(id));
        tx.update(current, new fs.FieldPath('archives', id), fs.deleteField());
      });
    },
  };
}

export function checkSharedCapacity(data) {
  if (data.expenses.length > MAX_SHARED_EXPENSES || new Blob([JSON.stringify(data)]).size > 750_000) {
    throw new Error(`This shared sprint has reached its storage limit (${MAX_SHARED_EXPENSES} expenses or 750 KB).`);
  }
}
