const ID = /^[a-zA-Z0-9_-]{1,100}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const text = (value, size) => typeof value === 'string' && value.length <= size;
const id = (value) => typeof value === 'string' && ID.test(value);
const amount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const day = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
};
const span = (start, end) => (Date.parse(end) - Date.parse(start)) / 86400000;

export const RETENTION_MS = 30 * 86400000;
export const MAX_SHARED_EXPENSES = 1000;

export function canActivateSprint(sprint, date) {
  return sprint.start <= date && (!sprint.end || date <= sprint.end);
}

export function closeArchivedSprint(data, date) {
  if (!data || !date || data.sprint.endedManually || (data.sprint.end && data.sprint.end < date)) return data;
  const end = data.expenses.reduce((last, expense) => expense.date > last ? expense.date : last,
    date < data.sprint.start ? data.sprint.start : date);
  return { ...data, sprint: { ...data.sprint, end, endedManually: true } };
}

export function sprintParticipation(participants = {}, expenses = []) {
  const users = new Map(Object.entries(participants).map(([id, profile]) => [
    id, { ...profile, amount: 0, count: 0, latest: Infinity },
  ]));
  for (const { author, amount, createdAt } of expenses) {
    const id = author?.id ?? null;
    const user = users.get(id) ?? { name: 'Not attributed', emoji: '-', amount: 0, count: 0, latest: -1 };
    if (author && (createdAt ?? 0) >= user.latest) {
      user.name = author.name;
      user.emoji = author.emoji;
      user.latest = createdAt ?? 0;
    }
    user.amount += amount;
    user.count++;
    users.set(id, user);
  }
  return {
    people: [...users.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
    participantCount: users.size - Number(users.has(null)),
    contributorCount: [...users].filter(([id, user]) => id !== null && user.count).length,
  };
}

export function validateSprintData({ sprint, categories, expenses, currency } = {}) {
  if (!sprint || !id(sprint.id) || !text(sprint.name, 30) || !sprint.name.trim()
    || !day(sprint.start) || (sprint.end !== null && (!day(sprint.end) || span(sprint.start, sprint.end) < 0 || span(sprint.start, sprint.end) > 3660))
    || !amount(sprint.budget) || !sprint.budget || (sprint.endedManually && !sprint.end)
    || (sprint.end === null && span(sprint.start, new Date().toISOString().slice(0, 10)) > 3660)
    || !Array.isArray(sprint.allocations) || sprint.allocations.length > 200
    || !sprint.allocations.every((a) => a && id(a.categoryId) && amount(a.amount))
    || !/^[A-Z]{3}$/.test(currency) || typeof currency !== 'string'
    || !Array.isArray(categories) || categories.length > 200
    || !categories.every((c) => c && id(c.id) && text(c.name, 40) && text(c.emoji, 160) && COLOR.test(c.color)
      && text(c.color, 7) && amount(c.defaultAmount ?? 0) && Number.isFinite(c.order ?? 0))
    || !Array.isArray(expenses) || expenses.length > 10000
    || !expenses.every((e) => e && id(e.id) && e.sprintId === sprint.id && day(e.date) && e.date >= sprint.start
      && (!sprint.end || e.date <= sprint.end) && amount(e.amount) && e.amount > 0 && text(e.note ?? '', 60)
      && (e.unplanned ? text(e.title, 40) && e.title.trim() : id(e.categoryId))
      && (!e.author || (id(e.author.id) && text(e.author.name, 20) && e.author.name.trim() && text(e.author.emoji, 160) && e.author.emoji)))) {
    throw new Error('Invalid or unsupported sprint data.');
  }
  for (const records of [categories, expenses]) {
    if (new Set(records.map((r) => r.id)).size !== records.length) throw new Error('Sprint data contains duplicate IDs.');
  }
  const authors = (author) => ({ id: author.id, name: author.name, emoji: author.emoji });
  return {
    currency,
    sprint: {
      id: sprint.id, name: sprint.name, start: sprint.start, end: sprint.end, budget: sprint.budget,
      createdAt: Number.isFinite(sprint.createdAt) ? sprint.createdAt : 0,
      ...(sprint.endedManually ? { endedManually: true } : {}),
      allocations: sprint.allocations.map(({ categoryId, amount }) => ({ categoryId, amount })),
    },
    categories: categories.map(({ id, name, emoji, color, defaultAmount = 0, order = 0, archived }) => ({
      id, name, emoji, color, defaultAmount, order, archived: archived === true,
    })),
    expenses: expenses.map((e) => ({
      id: e.id, sprintId: e.sprintId, amount: e.amount, date: e.date, note: e.note ?? '',
      createdAt: Number.isFinite(e.createdAt) ? e.createdAt : 0,
      ...(e.unplanned ? { unplanned: true, title: e.title, categoryId: null } : { categoryId: e.categoryId }),
      ...(e.author ? { author: authors(e.author) } : {}),
    })),
  };
}

export function readSprintFile(value) {
  if (value?.app !== 'sprintsaver-sprint' || value.version !== 1) throw new Error('Choose a SprintSaver sprint history file (.json).');
  return validateSprintData(value);
}

export function writeSprintFile(data) {
  return { app: 'sprintsaver-sprint', version: 1, ...validateSprintData(data) };
}

export function applyExpenseChanges(data, changes) {
  const expenses = new Map(data.expenses.map((e) => [e.id, e]));
  for (const change of changes) {
    if (change.sprintId !== data.sprint.id) continue;
    if (change.expense) expenses.set(change.id, change.expense);
    else expenses.delete(change.id);
  }
  return { ...data, expenses: [...expenses.values()] };
}
