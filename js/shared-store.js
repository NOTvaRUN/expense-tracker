import { DB } from './db.js';
import { checkSharedCapacity, connectFirebase } from './firebase-sync.js';
import { applyExpenseChanges, validateSprintData } from './sprint-data.js';

export class SharedStore {
  constructor(config) {
    this.config = config;
    this.cacheKey = `current:${config.projectId}`;
    this.remote = null;
    this.cached = null;
    this.pending = [];
    this.checked = false;
  }

  async loadLocal() {
    const rows = await DB.all('sync');
    this.cached = rows.find((row) => row.key === this.cacheKey)?.data ?? null;
    this.device = rows.find((row) => row.key === this.cacheKey)?.device ?? null;
    this.pending = rows.filter((row) => row.project === this.config.projectId)
      .sort((a, b) => a.time - b.time || a.key.localeCompare(b.key));
  }

  async connect(emulator) {
    this.client ??= await connectFirebase(this.config, emulator);
    this.device = this.client.uid;
    return this.client;
  }

  subscribeChanges(onChange) {
    if (!this.client || this.unsubscribeChanges) return;
    this.unsubscribeChanges = this.client.subscribeChanges(onChange);
  }

  get active() {
    return this.cached && applyExpenseChanges(this.cached, this.pending);
  }

  get hasNewSprint() {
    return !!this.remote && this.remote.sprint.id !== this.cached?.sprint.id;
  }

  canStartNew() {
    const sprint = this.remote?.sprint ?? this.cached?.sprint;
    if (!sprint) return true;
    if (sprint.endedManually) return true;
    if (sprint.end) return sprint.end < todayIso();
    return false;
  }

  async refresh() {
    this.remote = await this.client.load();
    this.checked = true;
    if (this.remote && !this.hasNewSprint) await this.setCache(this.remote);
    return this.remote;
  }

  async setCache(data, synced = [], history = null) {
    await DB.commitSync([{ key: this.cacheKey, data, device: this.device }], synced.map((e) => e.key), history);
    this.cached = data;
    const keys = new Set(synced.map((e) => e.key));
    this.pending = this.pending.filter((e) => !keys.has(e.key));
  }

  async queue(sprintId, id, expense) {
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
    const beforeNew = new Date(Date.parse(this.remote.sprint.start) - 86400000).toISOString().slice(0, 10);
    const end = meta?.end || data.sprint.end || beforeNew;
    if (end < data.sprint.start || data.expenses.some((e) => e.date > end)) return data;
    return { ...data, sprint: { ...data.sprint, end, endedManually: meta?.endedManually ?? (data.sprint.endedManually || !data.sprint.end) } };
  }

  async keepPendingLocally() {
    if (!this.pending.length || !this.cached) throw new Error('There are no queued expenses to recover.');
    const data = this.active;
    const id = crypto.randomUUID();
    const dates = data.expenses.map((e) => e.date).sort();
    const start = dates[0] < data.sprint.start ? dates[0] : data.sprint.start;
    const end = data.sprint.end && dates.at(-1) > data.sprint.end ? dates.at(-1) : data.sprint.end;
    const copy = {
      ...data,
      sprint: { ...data.sprint, id, start, end, name: `${data.sprint.name.slice(0, 18)} (recovered)` },
      expenses: data.expenses.map((e) => ({ ...e, id: crypto.randomUUID(), sprintId: id })),
    };
    await this.setCache(this.cached, [...this.pending], copy);
  }
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
