import assert from 'node:assert/strict';
import test from 'node:test';
import { gameProgress } from '../js/game.js';

const TODAY = '2026-12-26';
const dateAfter = (start, days) => new Date(Date.parse(start) + days * 86400000).toISOString().slice(0, 10);
const daysThrough = (count) => Array.from({ length: count }, (_, i) => i);
const score = (sprints, earned = []) => gameProgress(sprints, sprints.reduce((n, st) => n + st.expenses.length, 0), earned, TODAY);
const badge = (progress, id) => progress.badges.find((b) => b.id === id);

function sprint({
  start = '2025-01-01', days = 7, offsets = [0, 1, 2], savings = 20, status = 'completed',
  allocated = 100, unplanned = 0, overItem = false,
} = {}) {
  const spent = 100 - savings;
  const planned = spent - unplanned;
  return {
    sprint: { start, end: dateAfter(start, days - 1), budget: 100 },
    status, allocated, totalDays: days, spent, remaining: savings, rate: savings / 100,
    items: allocated ? [{ planned: true, state: overItem ? 'over' : 'ok', spent: planned, limit: allocated }] : [],
    expenses: offsets.map((offset) => ({ date: dateAfter(start, offset), amount: spent / offsets.length })),
    noSpendDays: days - new Set(offsets).size,
    unplannedTotal: unplanned, buffer: 100 - allocated,
  };
}

test('achievement rewards add to activity XP once and survive loss of qualifying data', () => {
  const active = sprint({ status: 'active', days: 1, offsets: [0], allocated: 0 });
  const progress = score([active]);
  assert.equal(progress.achievementXp, 50);
  assert.equal(progress.xp, 25 + 2 + 50);
  const earned = progress.badges.filter((b) => b.unlocked).map((b) => b.id);
  assert.equal(score([active], [...earned, 'first']).xp, progress.xp);
  assert.equal(score([], earned).xp, 50);
  const legacy = score([], ['first', 'log10', 'lvl5']);
  assert.equal(legacy.xp, 325);
  assert.equal(badge(legacy, 'log10').unlocked, true);
  assert.equal(badge(legacy, 'log10').progress, 10);
});

test('achievement XP can reach level 5 without the level reward unlocking itself', () => {
  const earned = ['planner', 'nospend', 'under'];
  const below = gameProgress([], 199, earned, TODAY);
  assert.equal(below.xp, 998);
  assert.equal(below.level, 4);
  assert.equal(badge(below, 'lvl5').unlocked, false);

  const at = gameProgress([], 200, earned, TODAY);
  assert.equal(at.xp, 1250);
  assert.equal(at.level, 5);
  assert.equal(at.toNext, 250);
  assert.equal(badge(at, 'lvl5').unlocked, true);
});

test('opening a shared sprint earns the join badge without crediting expenses', () => {
  const opened = gameProgress([], 0, [], TODAY, { joined: 1, contributed: 0 });
  assert.equal(badge(opened, 'join-shared').unlocked, true);
  assert.equal(badge(opened, 'log-shared').unlocked, false);

  const loggedTwice = gameProgress([], 0, [], TODAY, { joined: 4, contributed: 2 });
  assert.equal(badge(loggedTwice, 'log-shared').unlocked, true);
  assert.equal(badge(loggedTwice, 'log-shared3').progress, 2);
  assert.equal(badge(loggedTwice, 'log-shared3').unlocked, false);
  const loggedThree = gameProgress([], 0, [], TODAY, { joined: 4, contributed: 3 });
  assert.equal(badge(loggedThree, 'log-shared3').unlocked, true);
});

test('Hall of Fame needs seven consecutive 3-star clears with real tracked spending', () => {
  const clear = (i, overrides = {}) => sprint({ start: dateAfter('2025-01-01', i * 7), ...overrides });
  const six = daysThrough(6).map((i) => clear(i));
  for (const badClear of [
    clear(6, { savings: 19 }),
    clear(6, { overItem: true }),
    clear(6, { status: 'active' }),
    clear(6, { savings: 100, offsets: [] }),
    clear(6, { offsets: [0, 0, 1] }),
    clear(6, { days: 6 }),
    clear(6, { allocated: 0, unplanned: 80 }),
  ]) {
    const progress = score([...six, badClear]);
    assert.equal(badge(progress, 'gold7').progress, 6);
    assert.equal(badge(progress, 'gold7').unlocked, false);
  }
  const splitRun = score([...six, clear(6, { savings: -5 }), clear(7)]);
  assert.equal(badge(splitRun, 'gold7').unlocked, false);
  const seven = score([...six, clear(6)]);
  assert.equal(badge(seven, 'gold7').unlocked, true);
  assert.equal(badge(seven, 'gold7').xp, 2200);
});

test('Quarter Marathon requires 90 completed days, 30 distinct logged dates, and 20% savings', () => {
  const quarter = { days: 90, offsets: daysThrough(30) };
  for (const overrides of [{ days: 89 }, { offsets: [...daysThrough(29), 28] }, { savings: 19 }, { status: 'active' }]) {
    assert.equal(badge(score([sprint({ ...quarter, ...overrides })]), 'quarter90').unlocked, false);
  }
  assert.equal(badge(score([sprint(quarter)]), 'quarter90').unlocked, true);
  assert.equal(badge(score([sprint({ start: '2026-12-01', status: 'active', ...quarter })]), 'track30').progress, 26);
});

test('Full Orbit counts consecutive calendar months across years, not spend totals or future entries', () => {
  const start = '2025-09-01';
  const offsets = [0, 30, 61, 91, 122, 153, 181, 212, 242, 273, 303, 334];
  const exact = score([sprint({ start, days: 365, offsets })]);
  assert.equal(badge(exact, 'year').unlocked, true);
  const missingMonth = offsets.filter((offset) => offset !== 30);
  assert.equal(badge(score([sprint({ start, days: 365, offsets: missingMonth })]), 'year').progress, 10);
  const scheduled = score([sprint({
    start: '2026-05-01', status: 'active', days: 365,
    offsets: [0, 31, 61, 92, 123, 153, 184, 214, 245, 276, 304, 335],
  })]);
  assert.equal(badge(scheduled, 'year').progress, 8);
  assert.equal(badge(scheduled, 'year').unlocked, false);
});

test('Safety Net requires real planned spending and unplanned spending within the buffer', () => {
  const plan = { allocated: 80, savings: 20, unplanned: 20 };
  assert.equal(badge(score([sprint(plan)]), 'buffer1').unlocked, true);
  for (const overrides of [{ unplanned: 21 }, { unplanned: 0 }, { savings: 80 }, { status: 'active' }]) {
    assert.equal(badge(score([sprint({ ...plan, ...overrides })]), 'buffer1').unlocked, false);
  }
});
