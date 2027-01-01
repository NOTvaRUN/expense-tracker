import assert from 'node:assert/strict';
import test from 'node:test';
import { DB } from '../js/db.js';
import { mergeCatalogItems, parseFirebaseConfig } from '../js/firebase-sync.js';
import { SharedStore } from '../js/shared-store.js';
import { canActivateSprint, closeArchivedSprint, readSprintFile, sprintParticipation, writeSprintFile } from '../js/sprint-data.js';

const project = { projectId: 'demo-sprintsaver' };
const fixture = (id = 'one') => ({
  sprint: { id, name: 'Test sprint', start: '2026-01-01', end: '2026-01-14', budget: 100, allocations: [] },
  categories: [], expenses: [], currency: 'INR', archives: {},
});
const expense = (sprintId, amount) => ({
  id: 'expense-1', sprintId, date: '2026-01-02', amount, categoryId: null, unplanned: true,
  title: 'Test', author: { id: 'device-owner', name: 'Alex', emoji: '⭐' },
});

function storage(t, data) {
  const rows = new Map([[`current:${project.projectId}`, { key: `current:${project.projectId}`, data, device: 'device-owner' }]]);
  const history = [];
  t.mock.method(DB, 'all', async () => [...rows.values()]);
  t.mock.method(DB, 'put', async (_, row) => { rows.set(row.key, row); });
  t.mock.method(DB, 'commitSync', async (saved, keys, backup) => {
    saved.forEach((row) => rows.set(row.key, row));
    keys.forEach((key) => rows.delete(key));
    if (backup) history.push(backup);
  });
  return { rows, history };
}

test('a failed upload stays on the device; retry coalesces edits to one write', async (t) => {
  const current = fixture();
  const { rows } = storage(t, current);
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 2));
  await store.queue('one', 'expense-1', expense('one', 9));
  const reopened = new SharedStore(project);
  await reopened.loadLocal();
  assert.equal(reopened.active.expenses[0].amount, 9);
  const writes = [];
  reopened.client = {
    uid: 'device-owner', load: async () => current,
    saveExpenses: async (sprint, changes) => {
      writes.push({ id: sprint.id, changes });
      if (writes.length === 1) throw new Error('Offline');
      return { ...current, expenses: [expense('one', 9)], archives: {} };
    },
  };
  await reopened.refresh();
  await assert.rejects(reopened.flush(), /Offline/);
  assert.equal(rows.size, 3);
  await reopened.flush();
  assert.equal(writes[1].id, 'one');
  assert.equal(writes[1].changes.length, 1);
  assert.equal(writes[1].changes[0].expense.amount, 9);
  assert.equal(rows.size, 1);
});

test('a missing Firebase sprint can be removed without losing queued expenses', async (t) => {
  const { rows, history } = storage(t, fixture());
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 30));
  store.client = { load: async () => null, saveExpenses: t.mock.fn() };
  await store.refresh();
  assert.equal(store.hasMissingSprint, true);
  await assert.rejects(store.queue('one', 'expense-1', expense('one', 40)), /no longer exists/);
  await store.removeMissingSprint();

  const reopened = new SharedStore(project);
  await reopened.loadLocal();
  assert.equal(reopened.active, null);
  assert.equal(reopened.pending.length, 0);
  assert.equal(rows.size, 0);
  assert.equal(history.length, 1);
  assert.notEqual(history[0].sprint.id, 'one');
  assert.equal(history[0].expenses[0].amount, 30);
  assert.equal(history[0].expenses[0].sprintId, history[0].sprint.id);
  assert.equal(store.client.saveExpenses.mock.callCount(), 0);
});

test('a failed Firebase read does not authorize removal of the cached sprint', async (t) => {
  const { rows, history } = storage(t, fixture());
  const store = new SharedStore(project);
  await store.loadLocal();
  store.client = { load: async () => { throw new Error('Offline'); } };
  await assert.rejects(store.refresh(), /Offline/);
  await assert.rejects(store.removeMissingSprint(), /Sync to confirm/);
  assert.equal(rows.size, 1);
  assert.equal(store.active.sprint.id, 'one');

  store.client.load = async () => null;
  await store.refresh();
  await store.removeMissingSprint();
  assert.equal(store.active, null);
  assert.equal(rows.size, 0);
  assert.equal(history.length, 0);
});

test('clearing the device leaves the cloud sprint available without restoring its local cache', async (t) => {
  const current = fixture();
  storage(t, current);
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 30));
  const deleteSprint = t.mock.method(DB, 'deleteSprint', async () => {});
  const clearSprint = t.mock.fn();
  store.client = { load: async () => current, clearSprint };
  await store.refresh();

  await store.clearSprint('one');
  await store.refresh();
  assert.equal(clearSprint.mock.callCount(), 0);
  assert.deepEqual(deleteSprint.mock.calls[0].arguments, ['one', project.projectId]);
  assert.equal(store.active, null);
  assert.equal(store.pending.length, 0);
  assert.equal(store.hasNewSprint, true);
  assert.equal(store.shouldAdoptSprint, false);
  await store.viewNew();
  assert.equal(store.active.sprint.id, 'one');
  assert.equal(store.active.expenses.length, 0);
});

test('cloud clear keeps the local sprint on failure and preserves the archive list on success', async (t) => {
  const archives = { older: { name: 'Older sprint', expiresAt: Date.now() + 10000 } };
  let current = { ...fixture(), archives };
  storage(t, current);
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 30));
  const deleteSprint = t.mock.method(DB, 'deleteSprint', async () => {});
  store.client = {
    load: async () => current,
    clearSprint: async (id) => {
      assert.equal(id, 'one');
      throw new Error('Permission denied');
    },
  };
  await store.refresh();
  await assert.rejects(store.clearSprint('one', true), /Permission denied/);
  assert.equal(deleteSprint.mock.callCount(), 0);
  assert.equal(store.active.expenses[0].amount, 30);

  store.client.clearSprint = async (id) => {
    assert.equal(id, 'one');
    current = { sprint: null, currency: 'INR', archives };
  };
  await store.clearSprint('one', true);
  assert.equal(store.remote, null);
  assert.equal(store.active, null);
  assert.equal(store.pending.length, 0);
  await store.refresh();
  assert.deepEqual(store.archives, archives);
  assert.equal(store.canStartNew(), true);
});

test('viewing a new sprint keeps the final archive and recovers unsynced edits separately', async (t) => {
  const old = fixture();
  const { history } = storage(t, old);
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 30));
  const archive = { ...old, expenses: [expense('one', 10)] };
  const next = { ...fixture('two'), archives: { one: { expiresAt: Date.now() + 10000 } } };
  let archiveReads = 0;
  store.client = { load: async () => next, loadArchive: async () => { archiveReads++; return archive; } };
  await store.refresh();
  assert.equal(archiveReads, 0);
  assert.equal(store.active.sprint.id, 'one');
  await store.viewNew();
  assert.equal(archiveReads, 1);
  assert.equal(store.active.sprint.id, 'two');
  assert.equal(history.find((s) => s.sprint.id === 'one').expenses[0].amount, 10);
  assert.equal(history.find((s) => s.sprint.id !== 'one').expenses[0].amount, 30);
  assert.equal(store.pending.length, 0);
});

test('activating an overlapping sprint keeps the selected dates and persists the outgoing sprint and roster', async (t) => {
  const old = { ...fixture(), participants: { 'device-owner': { name: 'Alex', emoji: '⭐' } } };
  old.expenses = [{ ...expense('one', 30), date: '2026-01-10' }];
  const { history } = storage(t, old);
  const today = '2026-01-05';
  const next = { ...fixture('two'), archives: { one: { closedOn: today, expiresAt: Date.now() + 10000 } } };
  next.sprint.start = '2026-01-03';
  assert.equal(canActivateSprint(next.sprint, today), true);
  assert.equal(canActivateSprint(next.sprint, next.sprint.start), true);
  assert.equal(canActivateSprint(next.sprint, next.sprint.end), true);
  assert.equal(canActivateSprint(next.sprint, '2026-01-02'), false);
  assert.equal(canActivateSprint(next.sprint, '2026-01-15'), false);
  assert.equal(canActivateSprint({ ...next.sprint, end: null }, '2026-01-15'), true);
  const store = new SharedStore(project);
  await store.loadLocal();
  store.client = { load: async () => next, loadArchive: async () => closeArchivedSprint(old, today) };
  await store.refresh();
  assert.equal(store.shouldAdoptSprint, true);
  await store.viewNew();
  const reopened = new SharedStore(project);
  await reopened.loadLocal();
  assert.deepEqual(reopened.active.sprint, next.sprint);
  assert.deepEqual(reopened.active.expenses, []);
  assert.equal(history[0].sprint.endedManually, true);
  assert.equal(history[0].sprint.end, '2026-01-10');
  assert.deepEqual(history[0].expenses, old.expenses);
  assert.deepEqual(history[0].participants, old.participants);
  assert.equal(closeArchivedSprint({ ...old, expenses: [] }, today).sprint.end, today);
});

test('participation separates contributors from people who opened without logging', () => {
  const roster = { viewer: { name: 'Sam', emoji: 'S' }, logger: { name: 'Alex', emoji: 'A' } };
  const team = sprintParticipation(roster, [
    { author: { id: 'logger' }, amount: 3 },
    { author: { id: 'logger' }, amount: 7 },
    { author: { id: 'legacy', name: 'Jo', emoji: 'J' }, amount: 5 },
    { amount: 4 },
  ]);
  assert.equal(team.participantCount, 3);
  assert.equal(team.contributorCount, 2);
  assert.deepEqual(team.people.map(({ name, amount, count }) => [name, amount, count]), [
    ['Alex', 10, 2], ['Jo', 5, 1], ['Not attributed', 4, 1], ['Sam', 0, 0],
  ]);
});

test('catalog snapshots subscribe independently of sprint notifications and only once per connection', async (t) => {
  storage(t, fixture());
  const store = new SharedStore(project);
  const listeners = new Map(), received = [];
  const subscribe = (key, handler) => {
    assert.equal(listeners.has(key), false);
    listeners.set(key, handler);
    return () => listeners.delete(key);
  };
  const onCatalogChange = () => received.push(store.activeCatalog);
  store.subscribeCatalogChanges(onCatalogChange);
  store.client = {
    subscribeChanges: (handler) => subscribe('sprint', handler),
    subscribeCatalogChanges: (handler) => subscribe('catalog', handler),
  };
  store.subscribeChanges(() => assert.fail('Catalog updates must not notify the sprint listener'));
  store.subscribeCatalogChanges(onCatalogChange);
  store.subscribeCatalogChanges(onCatalogChange);
  const change = [{ id: 'food', name: 'Food' }];
  listeners.get('catalog')(change);
  assert.deepEqual(received, [change]);

  store.unsubscribeNotifications();
  assert.equal(listeners.size, 0);
  store.subscribeCatalogChanges(onCatalogChange);
  listeners.get('catalog')(change);
  assert.deepEqual(received, [change, change]);
});

test('the shared item catalog is queued separately and flushes once', async (t) => {
  storage(t, fixture());
  let stamp = Date.now();
  t.mock.method(Date, 'now', () => stamp++);
  const store = new SharedStore(project);
  await store.loadLocal();
  const sent = [];
  store.client = {
    uid: 'device-owner',
    saveCatalog: async (items, creates) => { sent.push(mergeCatalogItems([], items, creates)); },
  };
  await store.queueCatalog([
    { id: 'food', name: 'Food', emoji: '🍔', color: '#ff0000', defaultAmount: 500, order: 0, archived: false },
  ], { create: true });
  await store.queueCatalog([
    { id: 'food', name: 'Food', emoji: '🍔', color: '#ff0000', defaultAmount: 750, order: 0, archived: false },
  ]);
  const reopened = new SharedStore(project);
  await reopened.loadLocal();
  reopened.client = store.client;
  assert.equal(reopened.pending.length, 0);
  assert.equal(reopened.pendingCatalog.length, 2);
  await reopened.flushCatalog();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0].defaultAmount, 750);
  assert.equal(reopened.pendingCatalog.length, 0);
});

test('catalog sync rejects names already saved by another device and keeps the edit for retry', async (t) => {
  storage(t, fixture());
  const store = new SharedStore(project);
  await store.loadLocal();
  let server = [{ id: 'remote-food', name: 'Food', archived: true }];
  store.client = { saveCatalog: async (items, creates) => { server = mergeCatalogItems(server, items, creates); } };
  await store.queueCatalog([{ id: 'local-food', name: '  fOoD  ' }], { create: true });
  await assert.rejects(store.flushCatalog(), /already exists in Firebase/);
  assert.deepEqual(server.map((item) => item.id), ['remote-food']);
  assert.equal(store.pendingCatalog.length, 1);
  await store.queueCatalog([{ id: 'local-food', name: 'Lunch' }]);
  await store.flushCatalog();
  assert.deepEqual(server.map((item) => item.name), ['Food', 'Lunch']);
  assert.equal(store.pendingCatalog.length, 0);
});

test('catalog sync allows edits to the same item but rejects duplicate names in a batch', () => {
  const food = { id: 'food', name: 'Food', defaultAmount: 100 };
  assert.deepEqual(mergeCatalogItems([food], [{ ...food, defaultAmount: 500 }], new Set()), [{ ...food, defaultAmount: 500 }]);
  assert.throws(() => mergeCatalogItems([], [food, { id: 'other', name: 'food' }], new Set(['food', 'other'])), /already exists/);
});

test('a missing Firebase catalog clears both devices and a queued edit cannot recreate it', async (t) => {
  const { rows } = storage(t, fixture());
  const catalogKey = `catalog:${project.projectId}`;
  const old = { id: 'old', name: 'Old item' };
  const added = { id: 'new', name: 'New item' };
  rows.set(catalogKey, { key: catalogKey, data: [old] });
  const listeners = [];
  const publish = (items) => listeners.forEach((handler) => handler(items));
  let server = [];
  const client = {
    subscribeCatalogChanges(handler) { listeners.push(handler); return () => {}; },
    saveCatalog: t.mock.fn(async (items, creates) => {
      server = mergeCatalogItems(server, items, creates);
      publish(server);
    }),
  };
  const devices = [new SharedStore(project), new SharedStore(project)];
  for (const device of devices) {
    await device.loadLocal();
    device.client = client;
    device.subscribeCatalogChanges(() => {}, assert.fail);
    assert.deepEqual(device.activeCatalog, [old]);
  }
  const [first, second] = devices;
  await first.queueCatalog([{ ...old, name: 'Pending edit' }]);
  publish([]);
  assert.deepEqual(first.activeCatalog, []);
  assert.deepEqual(second.activeCatalog, []);
  assert.deepEqual(rows.get(catalogKey).data, []);
  assert.equal(client.saveCatalog.mock.callCount(), 0);

  await first.queueCatalog([added], { create: true });
  assert.deepEqual(second.activeCatalog, []);
  await first.flushCatalog();
  assert.deepEqual(server.map(({ id }) => id), [added.id]);
  assert.deepEqual(first.activeCatalog, second.activeCatalog);
  assert.equal(first.pendingCatalog.length, 0);
  const reopened = new SharedStore(project);
  await reopened.loadLocal();
  assert.deepEqual(reopened.activeCatalog, second.activeCatalog);

  publish([]);
  assert.deepEqual(first.activeCatalog, []);
  assert.deepEqual(second.activeCatalog, []);
});

test('a running sprint blocks replacement; closed and naturally expired sprints allow it', async (t) => {
  for (const [sprint, expected] of [
    [{ id: 'open', name: 'Open', start: '2026-12-01', end: null, budget: 100, allocations: [] }, false],
    [{ id: 'future', name: 'Future', start: '2026-12-01', end: '2099-12-31', budget: 100, allocations: [] }, false],
    [{ id: 'closed', name: 'Closed', start: '2026-12-01', end: '2026-12-24', budget: 100, allocations: [] }, true],
    [{ id: 'manual', name: 'Manual', start: '2026-12-01', end: '2026-12-31', endedManually: true, budget: 100, allocations: [] }, true],
  ]) {
    const data = { sprint, categories: [], expenses: [], currency: 'INR', archives: {} };
    const store = new SharedStore(project);
    store.cached = data;
    assert.equal(store.canStartNew(), expected, sprint.name);
  }
});

test('queued expenses outside a changed plan stay local and do not trigger a write', async (t) => {
  const old = fixture();
  const { history } = storage(t, old);
  const store = new SharedStore(project);
  await store.loadLocal();
  await store.queue('one', 'expense-1', expense('one', 30));
  store.client = {
    uid: 'device-owner',
    load: async () => ({ ...old, sprint: { ...old.sprint, start: '2026-01-03' } }),
    saveExpenses: t.mock.fn(),
  };
  await store.refresh();
  await assert.rejects(store.flush(), /dates changed/);
  assert.equal(store.client.saveExpenses.mock.callCount(), 0);
  await store.keepPendingLocally();
  assert.equal(history[0].sprint.start, '2026-01-02');
});

test('sprint history only carries its own data and rejects unrelated entries', () => {
  const data = { ...fixture(), expenses: [expense('one', 10)], settings: { apiKey: 'should-not-travel' } };
  const serialized = JSON.stringify(writeSprintFile(data));
  assert.doesNotMatch(serialized, /apiKey|archives/);
  assert.equal(readSprintFile(JSON.parse(serialized)).expenses[0].author.name, 'Alex');
  assert.throws(() => writeSprintFile({ ...data, expenses: [expense('other', 10)] }), /Invalid/);
  assert.throws(() => parseFirebaseConfig('{"private_key":"not-a-key"}'), /service-account/);
  assert.equal(parseFirebaseConfig(JSON.stringify({
    apiKey: 'A'.repeat(39), projectId: 'demo-sprintsaver', appId: '1:123456:web:abcdef',
    databaseURL: 'https://demo-sprintsaver-default-rtdb.firebaseio.com',
  })).databaseURL, 'https://demo-sprintsaver-default-rtdb.firebaseio.com');
});
