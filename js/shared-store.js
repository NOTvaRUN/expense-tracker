import { DB } from './db.js';
import { checkSharedCapacity, connectFirebase } from './firebase-sync.js';
import { applyExpenseChanges, closeArchivedSprint, validateSprintData } from './sprint-data.js';

export class SharedStore {
  constructor(config) {
    this.config = config;
    this.cacheKey = `current:${config.projectId}`;
    this.dismissedKey = `dismissed:${config.projectId}`;
    this.remote = null;
    this.archives = {};
    this.cached = null;
    this.pending = [];
    this.checked = false;
    this.catalog = [];
    this.pendingCatalog = [];
  }

  async loadLocal() {
    const rows = await DB.all('sync');
    this.cached = rows.find((row) => row.key === this.cacheKey)?.data ?? null;
    this.device = rows.find((row) => row.key === this.cacheKey)?.device ?? null;
    this.dismissedSprintId = rows.find((row) => row.key === this.dismissedKey)?.id;
    this.pending = rows.filter((row) => row.project === this.config.projectId && row.key.startsWith('expense:'))
      .sort((a, b) => a.time - b.time || a.key.localeCompare(b.key));
    const catalogRow = rows.find((row) => row.key === `catalog:${this.config.projectId}`);
    this.catalog = catalogRow?.data ?? [];
    this.pendingCatalog = rows.filter((row) => row.key?.startsWith(`catalogChange:${this.config.projectId}:`))
      .sort((a, b) => a.time - b.time);
  }

  async connect(emulator) {
    this.client ??= await connectFirebase(this.config, emulator);
    this.device = this.client.uid;
    return this.client;
  }

  subscribeChanges(onChange, onError) {
    if (!this.client || this.unsubscribeChanges) return;
    this.unsubscribeChanges = this.client.subscribeChanges(onChange, (err) => {
      this.unsubscribeChanges?.();
      this.unsubscribeChanges = undefined;
      onError(err);
    });
  }

  subscribeCatalogChanges(onChange, onError) {
    if (!this.client || this.unsubscribeCatalogChanges) return;
    this.unsubscribeCatalogChanges = this.client.subscribeCatalogChanges((items) => {
      const save = DB.put('sync', { key: `catalog:${this.config.projectId}`, data: items });
      this.catalog = items;
      onChange();
      void save.catch(onError);
    }, (err) => {
      this.unsubscribeCatalogChanges?.();
      this.unsubscribeCatalogChanges = undefined;
      onError(err);
    });
  }

  unsubscribeNotifications() {
    this.unsubscribeChanges?.();
    this.unsubscribeCatalogChanges?.();
    this.unsubscribeChanges = this.unsubscribeCatalogChanges = undefined;
  }

  get active() {
    return this.cached && applyExpenseChanges(this.cached, this.pending);
  }

  get hasNewSprint() {
    return !!this.remote && this.remote.sprint.id !== this.cached?.sprint.id;
  }

  get hasMissingSprint() {
    return this.checked && !this.remote && !!this.cached;
  }

  get shouldAdoptSprint() {
    return this.hasNewSprint && this.remote.sprint.id !== this.dismissedSprintId;
  }

  canStartNew() {
    const sprint = this.remote?.sprint ?? this.cached?.sprint;
    if (!sprint) return true;
    if (sprint.endedManually) return true;
    if (sprint.end) return sprint.end < todayIso();
    return false;
  }

  async refresh() {
    const workspace = await this.client.load();
    this.remote = workspace?.sprint ? workspace : null;
    this.archives = workspace?.archives ?? {};
    this.checked = true;
    if (this.remote && !this.hasNewSprint) await this.setCache(this.remote);
    return this.remote;
  }

  async setCache(data, synced = [], history = null) {
    const keys = new Set(synced.map((e) => e.key));
    const rows = data ? [{ key: this.cacheKey, data, device: this.device }] : [];
    if (!data) keys.add(this.cacheKey);
    await DB.commitSync(rows, [...keys], history);
    this.cached = data;
    this.pending = this.pending.filter((e) => !keys.has(e.key));
  }

  get activeCatalog() {
    const items = new Map(this.catalog.map((item) => [item.id, item]));
    for (const { data, create } of this.pendingCatalog) {
      for (const item of data) {
        if (create || items.has(item.id)) items.set(item.id, item);
      }
    }
    return [...items.values()];
  }

  async queueCatalog(items, { create = false } = {}) {
    const stamp = Math.max(Date.now(), (this.pendingCatalog.at(-1)?.time ?? 0) + 1);
    const data = items.map((item, order) => ({ ...item, order: item.order ?? order, updatedAt: stamp }));
    const key = `catalogChange:${this.config.projectId}:${stamp}`;
    const change = { key, project: this.config.projectId, data, time: stamp, type: 'catalog', create };
    await DB.put('sync', change);
    this.pendingCatalog.push(change);
  }

  async flushCatalog() {
    if (!this.pendingCatalog.length) return;
    const sent = [...this.pendingCatalog];
    const latest = new Map();
    const createdIds = new Set();
    sent.forEach(({ data, create }) => data.forEach((item) => {
      latest.set(item.id, item);
      if (create) createdIds.add(item.id);
    }));
    await this.client.saveCatalog([...latest.values()], createdIds);
    const keys = new Set(sent.map((change) => change.key));
    await DB.commitSync([], [...keys]);
    this.pendingCatalog = this.pendingCatalog.filter((change) => !keys.has(change.key));
  }

  async queue(sprintId, id, expense) {
    if (this.hasMissingSprint) throw new Error('This sprint no longer exists in Firebase. Remove it in Firebase connection settings.');
    if (!this.device || !this.cached || this.cached.sprint.id !== sprintId || this.hasNewSprint) {
      throw new Error('Sync and open the current shared sprint before editing its expenses.');
    }
    const isOwn = this.active.expenses.find((e) => e.id === id)?.author?.id;
    if (isOwn && isOwn !== this.device) throw new Error('Only the device that logged this expense can edit it.');
    if (expense) validateSprintData({ ...this.cached, expenses: [expense] });
    const time = Math.max(Date.now(), (this.pending.at(-1)?.time ?? 0) + 1);
    const change = { project: this.config.projectId, key: `expense:${crypto.randomUUID()}`, device: this.device, time, sprintId, id, expense };
    checkSharedCapacity(applyExpenseChanges(this.active, [change]));
    await DB.put('sync', change);
    this.pending.push(change);
  }

  async flush() {
    if (!this.pending.length) return;
    if (!this.client || !this.checked || !this.remote || this.cached?.sprint.id !== this.remote.sprint.id) {
      throw new Error('Sync the current sprint before sending queued expenses.');
    }
    if (this.pending.some((e) => e.device !== this.client.uid || e.sprintId !== this.remote.sprint.id)) {
      throw new Error('Some queued expenses belong to a different device identity or sprint.');
    }
    const sent = [...this.pending];
    const latest = [...new Map(sent.map((e) => [e.id, e])).values()];
    const data = applyExpenseChanges(this.cached, latest);
    if (data.expenses.some((e) => e.date < data.sprint.start || (data.sprint.end && e.date > data.sprint.end))) {
      throw new Error('The sprint dates changed. Adjust the dates of your queued expenses or keep them in a local copy.');
    }
    checkSharedCapacity(data);
    const server = await this.client.saveExpenses(data.sprint, latest);
    await this.setCache(server, sent);
    this.remote = server;
  }

  async viewNew(previous = null) {
    if (!this.hasNewSprint) return;
    const old = this.cached;
    let history = null;
    if (old) {
      const meta = this.remote.archives[old.sprint.id];
      history = previous?.sprint.id === old.sprint.id ? previous
        : meta && meta.expiresAt > Date.now() ? await this.client.loadArchive(old.sprint.id) : this.cachedHistory(meta);
      if (this.pending.length) {
        await this.keepPendingLocally();
      }
    }

    await this.setCache(this.remote, [], history);
  }

  cachedHistory(meta) {
    const data = this.cached;
    if (meta?.closedOn) return closeArchivedSprint(data, meta.closedOn);
    const beforeNew = new Date(Date.parse(this.remote.sprint.start) - 86400000).toISOString().slice(0, 10);
    const end = meta?.end || data.sprint.end || beforeNew;
    if (end < data.sprint.start || data.expenses.some((e) => e.date > end)) return data;
    return { ...data, sprint: { ...data.sprint, end, endedManually: meta?.endedManually ?? (data.sprint.endedManually || !data.sprint.end) } };
  }

  async keepPendingLocally() {
    if (!this.pending.length || !this.cached) throw new Error('There are no queued expenses to recover.');
    await this.setCache(this.cached, [...this.pending], this.recoveredSprint());
  }

  async removeMissingSprint() {
    if (!this.hasMissingSprint) throw new Error('Sync to confirm that the sprint no longer exists in Firebase.');
    await this.setCache(null, [...this.pending], this.pending.length ? this.recoveredSprint() : null);
  }

  async clearSprint(id, fromFirebase = false) {
    if (fromFirebase) {
      await this.client.clearSprint(id);
      this.archives = this.remote?.archives ?? this.archives;
      this.remote = null;
    }
    await DB.deleteSprint(id, this.config.projectId);
    if (!fromFirebase) {
      await DB.put('sync', { key: this.dismissedKey, id });
      this.dismissedSprintId = id;
    }
    if (this.cached?.sprint.id === id) this.cached = null;
    this.pending = this.pending.filter((e) => e.sprintId !== id);
  }

  recoveredSprint() {
    const { participants, ...data } = this.active;
    const id = crypto.randomUUID();
    const dates = data.expenses.map((e) => e.date).sort();
    const start = dates[0] < data.sprint.start ? dates[0] : data.sprint.start;
    const end = data.sprint.end && dates.at(-1) > data.sprint.end ? dates.at(-1) : data.sprint.end;
    return {
      ...data,
      sprint: { ...data.sprint, id, start, end, name: `${data.sprint.name.slice(0, 18)} (recovered)` },
      expenses: data.expenses.map((e) => ({ ...e, id: crypto.randomUUID(), sprintId: id })),
    };
  }
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
