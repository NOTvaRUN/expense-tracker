import { DB } from './db.js';
import * as Chart from './charts.js';
import { confetti, coinBurst, countUp, odometer, flyTo, floatText, flash, replay, spotlight, spotlightIdle, sfx, setSound, initFx, reduceMotion } from './fx.js';
import { catalogNameKey, parseFirebaseConfig } from './firebase-sync.js';
import { SharedStore } from './shared-store.js';
import { canActivateSprint, readSprintFile, sprintParticipation, writeSprintFile } from './sprint-data.js';
import { ACHIEVEMENT_TIERS, gameProgress, objectives, starCount } from './game.js';

/* ---------------------------------- helpers ---------------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const haptic = (p = 8) => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* unsupported */ } };
const sum = (arr, f = (x) => x) => arr.reduce((s, x) => s + f(x), 0);
const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? round2(n) : 0; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => toStr(new Date());
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return toStr(d); };
const addMonths = (s, n) => {
  const d = toDate(s), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toStr(d);
};
const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
const fmtD = (s, o = { day: 'numeric', month: 'short' }) => toDate(s).toLocaleDateString(undefined, o);
const monthName = (s) => toDate(s).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }).replace(' ', " '");

const PALETTE = ['#3ef0b0', '#8b7bff', '#ffb547', '#ff6b9a', '#4cc9ff', '#f5d77a', '#ff7a45', '#b8f55b', '#c77dff', '#5eead4'];
const EMOJIS = ['🍫', '🥤', '🍔', '🛒', '🚕', '🎮', '☕', '🍕', '🎬', '👕', '💡', '📱', '🏋️', '✈️', '🎁', '💊', '📚', '🐶', '⛽', '🍺', '💄', '🏠', '🧾', '💸'];
const PROFILE_EMOJIS = ['😎', '🦊', '🐱', '🐶', '🦁', '🐼', '🐸', '🚀', '🌟', '🍀'];
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'CAD', 'CHF'];

// Keep flags, keycaps and joined emoji together in both the picker and toasts.
const LEAD_EMOJI = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/u;
const emojiKey = (emoji) => emoji.replaceAll('\uFE0F', '');
function parseEmoji(value) {
  let emoji = value.trim();
  if (/^(?:(?:U\+|0x)?[0-9a-f]{1,6})(?:\s+(?:U\+|0x)?[0-9a-f]{1,6})*$/i.test(emoji)) {
    const points = emoji.split(/\s+/).map((part) => parseInt(part.replace(/^(?:U\+|0x)/i, ''), 16));
    if (points.some((point) => point > 0x10FFFF || (point >= 0xD800 && point <= 0xDFFF))) return null;
    emoji = points.map((point) => String.fromCodePoint(point)).join('');
  }
  return LEAD_EMOJI.exec(emoji)?.[0] === emoji ? emoji : null;
}

/* ----------------------------------- state ----------------------------------- */
const state = {
  categories: [], localCategories: [], sprints: [], expenses: [],
  customEmojis: [],
  settings: { currency: 'INR', name: '', emoji: '', sound: true },
  viewId: null, tab: 'home', statsId: null,
  seenBadges: [], lastLevel: 1,
};
let statCache = new Map(), statDate = today();
const dirty = () => { statCache = new Map(); };
const FIREBASE_CONFIG = 'sprintsaver-firebase';
let shared, sharedError = '', sharedBusy = false, syncTimer, catalogTimer, sharedRefreshTimer, joiningSprint;
let syncCancelled = false, syncLockControls = [];
const syncIndicator = () => $('#sync-indicator');
function setSyncIndicator(active, label = 'Syncing with Firebase…') {
  document.body.classList.toggle('sync-lock', !!active);
  const el = syncIndicator();
  if (!el) return;
  el.classList.toggle('show', !!active);
  el.setAttribute('aria-hidden', active ? 'false' : 'true');
  $('#sync-label', el).textContent = label;
  if (active) {
    syncLockControls = $$('button,input,select,textarea,a', document)
      .filter((control) => !control.disabled)
      .map((control) => { control.disabled = true; return control; });
  } else {
    syncLockControls.forEach((control) => { if (control.isConnected) control.disabled = false; });
    syncLockControls = [];
  }
}
const isShared = (id) => !!id && id === shared?.cached?.sprint.id;
const hasProfile = () => !!state.settings.name?.trim() && !!parseEmoji(state.settings.emoji || '');
const errorText = (err) => esc(err?.message || err || 'Unknown error');
const emulator = () => shared?.config.projectId === 'demo-sprintsaver' && ['localhost', '127.0.0.1'].includes(location.hostname)
  && new URLSearchParams(location.search).has('firebase-emulator');

function addSharedToState() {
  const data = shared?.active;
  if (!data || data.currency !== state.settings.currency) return;
  state.sprints = [...state.sprints.filter((s) => s.id !== data.sprint.id), data.sprint];
  state.expenses = [...state.expenses.filter((e) => e.sprintId !== data.sprint.id), ...data.expenses];
  dirty();
}

async function sharedAction(work, { refreshView = true, background = false } = {}) {
  if (sharedBusy) {
    toast('Shared sprint sync is already running', { type: 'warn' });
    return false;
  }
  sharedBusy = true;
  if (!background) setSyncIndicator(true);
  try {
    await work();
    sharedError = '';
    return true;
  } catch (err) {
    sharedError = err?.code === 'permission-denied'
      ? 'Firebase denied access. Check device approval and permissions, then sync again.'
      : err?.message || String(err || 'Unknown error');
    toast(esc(sharedError), { type: 'warn', duration: 5000 });
    return false;
  } finally {
    sharedBusy = false;
    if (!background) setSyncIndicator(false);
    if (refreshView) render({ animate: false });
  }
}

function useCatalog() {
  state.categories = shared ? shared.activeCatalog : [...state.localCategories];
  state.categories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  dirty();
}

async function saveItemEdit(items, { create = false } = {}) {
  try {
    if (shared) {
      if (!hasProfile()) throw new Error('Save your name and emoji in Settings to sync shared items.');
      if (!create && items.some((item) => !state.categories.some((c) => c.id === item.id))) {
        throw new Error('This item is no longer in the shared list.');
      }
      await shared.queueCatalog(items, { create });
      scheduleCatalogSync();
    } else {
      await DB.putMany('categories', items);
      state.localCategories = mergeCategories(items, state.localCategories);
    }
    useCatalog();
    return true;
  } catch (err) {
    toast(`Could not save items: ${errorText(err)}`, { type: 'warn', duration: 5000 });
    return false;
  }
}

function scheduleCatalogSync() {
  if (catalogTimer || !shared?.client || !shared.pendingCatalog.length || !navigator.onLine) return;
  catalogTimer = setTimeout(async () => {
    catalogTimer = undefined;
    if (sharedBusy) return scheduleCatalogSync();
    if (!navigator.onLine) return;
    await sharedAction(async () => {
      await shared.flushCatalog();
      useCatalog();
    });
  }, 5000);
}

function scheduleSharedRefresh() {
  if (sharedRefreshTimer) return;
  sharedRefreshTimer = setTimeout(() => {
    sharedRefreshTimer = undefined;
    if (sharedBusy) scheduleSharedRefresh();
    else void refreshShared({ background: true });
  }, 300);
}

async function refreshShared({ background = false } = {}) {
  if (!shared || !hasProfile()) return false;
  const ok = await sharedAction(async () => {
    await shared.connect(emulator());
    shared.subscribeChanges(scheduleSharedRefresh, (err) => {
      toast(`Could not watch the shared sprint: ${errorText(err)}`, { type: 'warn', duration: 5000 });
    });
    shared.subscribeCatalogChanges(() => {
      useCatalog();
      if (!sharedBusy) render({ animate: false });
    }, (err) => toast(`Could not sync item catalog: ${errorText(err)}`, { type: 'warn', duration: 5000 }));
    scheduleCatalogSync();
    await shared.refresh();
    if (shared.shouldAdoptSprint && shared.remote.currency === state.settings.currency) {
      await adoptSharedSprint();
    } else addSharedToState();
  }, { background });
  if (ok && !shared.hasNewSprint && shared.pending.length) scheduleSync();
  return ok;
}

function scheduleSync() {
  if (syncTimer) return;
  syncTimer = setTimeout(async () => {
    syncTimer = undefined;
    if (!shared?.pending.length || shared.hasNewSprint || !shared.checked || !shared.remote || !navigator.onLine) return;
    if (sharedBusy) return scheduleSync();
    const ok = await sharedAction(() => shared.flush());
    if (ok && shared.pending.length) scheduleSync();
  }, 5000);
}

async function showNewShared() {
  await sharedAction(async () => {
    if (!shared?.hasNewSprint) throw new Error('Sync to check for a new shared sprint.');
    if (shared.remote.currency !== state.settings.currency) {
      throw new Error(`Set currency to ${shared.remote.currency} in Settings before opening this shared sprint.`);
    }
    await adoptSharedSprint();
    state.viewId = shared.active.sprint.id;
    state.tab = 'home';
  });
}

async function adoptSharedSprint() {
  const oldId = shared.cached?.sprint.id;
  const switchView = !state.viewId || state.viewId === oldId;
  const recovered = shared.pending.length > 0;
  await shared.viewNew();
  await load();
  if (switchView) state.viewId = shared.cached.sprint.id;
  if (recovered) toast('Unsynced expenses from the previous sprint were kept in a local copy.', { type: 'info' });
}

function joinOpenedSprint(sprint) {
  if (!shared?.checked || !shared.client || sharedBusy || shared.hasNewSprint || shared.hasMissingSprint
    || !navigator.onLine || !hasProfile() || !sprint || !isShared(sprint.id) || status(sprint) !== 'active'
    || shared.cached.participants?.[shared.device] || joiningSprint === sprint.id) return;
  joiningSprint = sprint.id;
  const profile = { name: state.settings.name.trim(), emoji: state.settings.emoji };
  void shared.client.joinSprint(sprint.id, profile).catch((err) => {
    if (joiningSprint === sprint.id) joiningSprint = undefined;
    toast(`Could not join the shared sprint: ${errorText(err)}`, { type: 'warn', duration: 5000 });
  });
}

let nf, nfCompact, curSymbol;
function setupMoney() {
  const cur = state.settings.currency || 'INR';
  const loc = cur === 'INR' ? 'en-IN' : undefined;
  nf = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 2 });
  nfCompact = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, notation: 'compact', maximumFractionDigits: 1 });
  curSymbol = nf.formatToParts(0).find((p) => p.type === 'currency')?.value || cur;
}
const money = (n) => nf.format(n);
const moneyC = (n) => nfCompact.format(n);

async function load() {
  [state.localCategories, state.sprints, state.expenses] = await Promise.all([DB.all('categories'), DB.all('sprints'), DB.all('expenses')]);
  state.settings = { ...state.settings, ...(await DB.getMeta('settings', {})) };
  setSound(state.settings.sound !== false);
  state.seenBadges = await DB.getMeta('badges', []);
  state.lastLevel = await DB.getMeta('level', 1);
  state.customEmojis = await DB.getMeta('customEmojis', []);
  if (!(await DB.getMeta('seeded', false))) {
    const seed = [['🍫', 'Chocolates'], ['🥤', 'Drinks'], ['🍔', 'Food'], ['🛒', 'Groceries'], ['🚕', 'Transport'], ['🎮', 'Fun']]
      .map(([emoji, name], i) => ({ id: uid(), emoji, name, color: PALETTE[i], defaultAmount: 0, order: i, archived: false }));
    await DB.putMany('categories', seed);
    await DB.setMeta('seeded', true);
    state.localCategories = seed;
  }
  useCatalog();
  addSharedToState();
  setupMoney();
}

/* -------------------------------- computations ------------------------------- */
const status = (s, t = today()) => {
  return s.endedManually ? 'completed' : t < s.start ? 'upcoming' : s.end && t > s.end ? 'completed' : 'active';
};
const sprintDates = (s, format) => s.end
  ? `${fmtD(s.start, format)} – ${fmtD(s.end, format)}`
  : `From ${fmtD(s.start, format)} · No end date`;
const canEndSprint = (s) => !s.end && status(s) === 'active';
const STATUS_LABEL = { active: 'Live', upcoming: 'Upcoming', completed: 'Completed' };
const sprintById = (id) => state.sprints.find((s) => s.id === id);
const sprintCategories = (sprintId) => isShared(sprintId) ? shared.cached.categories : sprintById(sprintId)?.historyCategories;
const sprintParticipants = (sprint) => isShared(sprint.id) ? shared.cached.participants : sprint.participants;
const sprintScope = (sprint) => isShared(sprint.id) ? 'Shared current' : sprint.participants ? 'Shared history' : shared ? 'On this device' : '';
const catById = (id, sprintId) => sprintCategories(sprintId)?.find((c) => c.id === id)
  || state.categories.find((c) => c.id === id) || state.localCategories.find((c) => c.id === id)
  || { id, name: 'Deleted item', emoji: '❔', color: '#777777', archived: true };
const mergeCategories = (primary, extra = []) => [...new Map([...extra, ...primary].map((c) => [c.id, c])).values()];
const sprintsAsc = () => [...state.sprints].sort((a, b) => a.start.localeCompare(b.start));
const sprintsDesc = () => sprintsAsc().reverse();

const UNP_COLOR = '#a78bfa';
// Unplanned = free-title expense, or spending on a global item that isn't in this sprint's plan.
const expMeta = (e) => (e.unplanned ? { emoji: '🎲', name: e.title || 'Unplanned', color: UNP_COLOR } : catById(e.categoryId, e.sprintId));
const unpKey = (e) => expMeta(e).name.trim().toLowerCase();

function stats(s) {
  const t = today();
  if (t !== statDate) { statDate = t; dirty(); }
  if (statCache.has(s.id)) return statCache.get(s.id);
  const ex = state.expenses.filter((e) => e.sprintId === s.id);
  const spent = round2(sum(ex, (e) => e.amount));
  const alloc = {};
  (s.allocations || []).forEach((a) => { if (a.amount > 0) alloc[a.categoryId] = a.amount; });
  const allocated = round2(sum(Object.values(alloc)));
  const isUnplanned = (e) => e.unplanned || !(e.categoryId in alloc);
  const unplanned = ex.filter(isUnplanned);
  const byCat = {};
  ex.filter((e) => !isUnplanned(e)).forEach((e) => { byCat[e.categoryId] = (byCat[e.categoryId] || 0) + e.amount; });
  const items = Object.keys(alloc).map((id) => {
    const limit = alloc[id], sp = round2(byCat[id] || 0);
    const pct = (sp / limit) * 100;
    const st = sp > limit ? 'over' : pct >= 80 ? 'near' : 'ok';
    return { id, cat: catById(id, s.id), limit, spent: sp, left: round2(limit - sp), pct, state: st, planned: true };
  }).sort((a, b) => (b.limit - a.limit) || (b.spent - a.spent));
  const groups = new Map();
  unplanned.forEach((e) => {
    const k = unpKey(e), m = expMeta(e);
    const g = groups.get(k) || { key: k, title: m.name, emoji: m.emoji, color: m.color, total: 0, count: 0, isItem: !e.unplanned };
    g.total = round2(g.total + e.amount); g.count++;
    groups.set(k, g);
  });
  const unplannedTotal = round2(sum(unplanned, (e) => e.amount));

  const st = status(s, t);
  const totalDays = s.end ? diffDays(s.start, s.end) + 1 : null;
  const elapsed = st === 'upcoming' ? 0 : st === 'completed' ? totalDays : diffDays(s.start, t) + 1;
  const daysLeft = totalDays === null ? null : st === 'active' ? diffDays(t, s.end) + 1 : st === 'upcoming' ? totalDays : 0;
  const remaining = round2(s.budget - spent);
  const dayCount = totalDays ?? elapsed;
  const daily = new Array(dayCount).fill(0);
  ex.forEach((e) => {
    if (!s.end && e.date > t) return;
    daily[clamp(diffDays(s.start, e.date), 0, dayCount - 1)] += e.amount;
  });
  const spentDays = new Set(ex.map((e) => e.date));
  let noSpendDays = 0;
  const fullDays = st === 'active' ? elapsed - 1 : elapsed; // today isn't over yet
  for (let i = 0; i < fullDays; i++) if (!spentDays.has(addDays(s.start, i))) noSpendDays++;
  const pace = totalDays === null ? null : elapsed / totalDays;
  const result = {
    sprint: s, status: st, expenses: ex, spent, remaining, allocated, items, alloc,
    unplanned, unplannedTotal, unplannedGroups: [...groups.values()].sort((a, b) => b.total - a.total),
    buffer: round2(Math.max(0, s.budget - allocated)),
    totalDays, elapsed, daysLeft, daily, noSpendDays,
    rate: s.budget > 0 ? remaining / s.budget : 0,
    spentPct: s.budget > 0 ? (spent / s.budget) * 100 : 0,
    pacePct: pace === null ? null : pace * 100,
    underPace: pace === null ? null : round2(s.budget * pace - spent),
    safePerDay: daysLeft > 0 ? Math.max(0, remaining) / daysLeft : null,
    overItems: items.filter((i) => i.state === 'over'),
    nearItems: items.filter((i) => i.state === 'near'),
  };
  statCache.set(s.id, result);
  return result;
}

// Unplanned titles across all sprints — reveals what keeps sneaking in every month.
function unplannedHistory() {
  const map = new Map();
  for (const s of sprintsAsc()) {
    for (const e of stats(s).unplanned) {
      const k = unpKey(e), m = expMeta(e);
      const r = map.get(k) || { key: k, sprints: new Set(), total: 0, count: 0, last: '', isItem: !e.unplanned };
      r.sprints.add(s.id); r.total += e.amount; r.count++;
      if (e.date >= r.last) Object.assign(r, { last: e.date, title: m.name, emoji: m.emoji, color: m.color, isItem: !e.unplanned, categoryId: e.categoryId });
      map.set(k, r);
    }
  }
  return [...map.values()]
    .map((r) => ({ ...r, total: round2(r.total), nSprints: r.sprints.size, avg: round2(r.total / r.sprints.size) }))
    .sort((a, b) => (b.nSprints - a.nSprints) || (b.total - a.total));
}

function game() {
  const sprints = sprintsAsc().map(stats);
  let joined = 0, contributed = 0;
  if (shared?.device) {
    for (const { sprint, expenses } of sprints) {
      const roster = sprintParticipants(sprint);
      const live = isShared(sprint.id);
      if (!live && !roster) continue;
      const logged = (live ? shared.cached.expenses : expenses).some((e) => e.author?.id === shared.device);
      if (logged || roster?.[shared.device]) joined++;
      if (logged) contributed++;
    }
  }
  return gameProgress(sprints, state.expenses.length, state.seenBadges, today(), { joined, contributed });
}

// "Saver score" 300–900, inspired by credit scores: savings rate + item discipline.
function saverScore() {
  const done = state.sprints.filter((s) => status(s) === 'completed').map(stats);
  let pool = done;
  if (!pool.length) {
    const act = state.sprints.map(stats).find((st) => st.status === 'active' && st.totalDays !== null);
    if (!act) return null;
    const projected = (act.spent / act.elapsed) * act.totalDays;
    pool = [{ ...act, rate: act.sprint.budget ? (act.sprint.budget - projected) / act.sprint.budget : 0 }];
  }
  const avgRate = sum(pool, (p) => clamp(p.rate, -1, 1)) / pool.length;
  const planned = pool.flatMap((p) => p.items.filter((i) => i.planned));
  const discipline = planned.length ? planned.filter((i) => i.spent <= i.limit).length / planned.length : 0.5;
  const raw = 0.65 * clamp((avgRate + 0.1) / 0.4, 0, 1) + 0.35 * discipline;
  return Math.round(300 + 600 * clamp(raw, 0, 1));
}
const scoreLabel = (s) => (s < 500 ? 'Needs work' : s < 650 ? 'Getting there' : s < 780 ? 'Great' : 'Elite');
const scoreTier = (s) => (s < 500 ? 1 : s < 650 ? 2 : s < 780 ? 3 : 4);

const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.83 5.97 6.55.78-4.85 4.47 1.29 6.47L12 17.06 6.18 20.3l1.29-6.47L2.62 9.35l6.55-.78z"/></svg>';
const starsHtml = (n, cls = '') => `<span class="stars-row ${cls}" role="img" aria-label="${n} of 3 stars">${[0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}" style="--n:${i}">${STAR_SVG}</i>`).join('')}</span>`;
const sectionH = (ico, title, side = '') => `<div class="section-h"><h2><span class="sh-ico" aria-hidden="true">${ico}</span>${title}</h2>${side}</div>`;
const pageH = (ico, title, sub) => `<div class="page-h"><span class="page-ico" aria-hidden="true">${ico}</span><div><h1>${title}</h1><p class="muted">${sub}</p></div></div>`;

function pickCurrent() {
  const sharedSprint = sprintById(shared?.cached?.sprint.id);
  if (sharedSprint && status(sharedSprint) !== 'completed') return sharedSprint;
  const live = state.sprints.find((s) => status(s) === 'active');
  if (live) return live;
  const past = state.sprints.filter((s) => status(s) === 'completed').sort((a, b) => b.end.localeCompare(a.end))[0];
  return past || sprintsAsc().find((s) => status(s) === 'upcoming') || null;
}
const viewSprint = () => sprintById(state.viewId) || pickCurrent();

function mood(st) {
  if (st.status === 'upcoming') return '🌱';
  if (st.remaining < 0) return '😱';
  if (st.status === 'completed') return '🏆';
  if (st.overItems.length) return '😬';
  if (st.pacePct === null) return '😎';
  if (st.spentPct > st.pacePct + 10) return '🤔';
  if (st.spentPct < st.pacePct - 10) return '🤩';
  return '😎';
}

function motivation(st) {
  if (st.status === 'upcoming') return `Starts in ${diffDays(today(), st.sprint.start)} day(s). Plan like a pro.`;
  if (st.status === 'completed') return st.remaining >= 0 ? `You saved ${money(st.remaining)} this sprint. Legendary!` : `Overspent by ${money(-st.remaining)}. Fresh sprint, fresh start 💪`;
  if (st.remaining < 0) return 'Damage control mode — every coin saved now still counts.';
  if (st.underPace === null) return 'Your sprint, your finish line. Keep saving at your own pace.';
  if (st.underPace >= 0) return `${money(Math.round(st.underPace))} under pace. Future you says thanks 🙌`;
  return `${money(Math.round(-st.underPace))} ahead of pace — slow down a little 🐢`;
}

/* ---------------------------------- render ----------------------------------- */
const view = $('#view');
const TAB_ORDER = ['home', 'stats', 'sprints', 'items'];
const stableTabMotion = matchMedia('(pointer: coarse), (display-mode: standalone)');
let heroPrev = { key: null, v: null };
const openBadgeTiers = new Set();
view.addEventListener('toggle', (e) => {
  const { badgeTier } = e.target.dataset;
  if (!badgeTier) return;
  if (e.target.open) openBadgeTiers.add(badgeTier);
  else openBadgeTiers.delete(badgeTier);
}, true);

function render({ animate = true, dir = 0, celebrate = true } = {}) {
  setupMoney();
  const g = game();
  renderHeader(g);
  const sharedNotice = state.tab === 'home' && shared?.hasNewSprint
    ? `<section class="card row"><span>${shared.cached ? 'New shared sprint' : 'Shared sprint available'}: <b>${esc(shared.remote.sprint.name)}</b></span><button class="mini" data-act="view-shared">View</button></section>` : '';
  const missingNotice = state.tab === 'home' && shared?.hasMissingSprint
    ? '<section class="card row"><span class="small">This sprint no longer exists in Firebase.</span><button class="mini" data-act="firebase">Manage</button></section>' : '';
  const queueNotice = state.tab === 'home' && shared?.pending.length && !shared.hasMissingSprint
    ? `<section class="card row"><span class="small">${shared.pending.length} shared change(s) saved locally; syncing automatically.</span></section>` : '';
  view.innerHTML = sharedNotice + missingNotice + queueNotice + { home: renderHome, stats: renderStats, sprints: renderSprints, items: renderItems }[state.tab](g);
  [...view.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 10)));
  view.style.setProperty('--dir', dir);
  // Quiet re-renders (after logging/editing) skip the entrance stagger so feedback effects stand out.
  view.classList.remove('enter');
  if (animate) { void view.offsetWidth; view.classList.add('enter'); }
  const odo = $('[data-odo]', view);
  if (odo) {
    const v = Number(odo.dataset.odo), key = odo.dataset.key;
    odometer(odo, v, money, !animate && heroPrev.key === key ? heroPrev.v : null);
    heroPrev = { key, v };
  }
  countUp(view, money);
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.tab));
  moveTabGlow();
  if (state.tab === 'home') joinOpenedSprint(viewSprint());
  if (state.tab === 'stats') joinOpenedSprint(sprintById(state.statsId) || viewSprint());
  return checkAchievements(g, celebrate);
}

function renderHeader(g) {
  const h = new Date().getHours();
  const [ico, hi] = h < 5 ? ['🌙', 'Up late'] : h < 12 ? ['☀️', 'Good morning'] : h < 17 ? ['🌤️', 'Good afternoon'] : ['🌆', 'Good evening'];
  $('#greeting').textContent = `${ico} ${state.settings.name ? `${hi}, ${state.settings.name}` : hi}`;
  const s = viewSprint();
  $('#sprint-title').textContent = s ? s.name : 'SprintSaver';
  const pill = $('#lvl-pill');
  if (!pill.firstElementChild) {
    pill.innerHTML = `<span class="lvl-orb"><svg viewBox="0 0 38 38" aria-hidden="true"><circle class="lvl-track" cx="19" cy="19" r="17"/>
      <circle class="lvl-prog" cx="19" cy="19" r="17" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><b></b></span>
      <span class="lvl-meta"><small>Level</small><i></i></span>`;
  }
  const prog = $('.lvl-prog', pill), off = 100 - clamp(g.progress, 0, 100);
  requestAnimationFrame(() => { prog.style.strokeDashoffset = off; });
  $('.lvl-orb b', pill).textContent = g.level;
  $('.lvl-meta i', pill).textContent = `${g.xp.toLocaleString()} XP`;
  pill.setAttribute('aria-label', `Level ${g.level}, ${g.xp} XP. Open dashboard`);
}

let glowX = null;
let glowAnimation;
function moveTabGlow(instant = false) {
  const active = $('.tab.active'), glow = $('.tab-glow');
  if (!active || !glow) return;
  const x = active.offsetLeft, to = `translateX(${x}px)`;
  glow.style.width = `${active.offsetWidth}px`;
  if (instant || glowX !== x) {
    const from = getComputedStyle(glow).transform;
    glowAnimation?.cancel();
    if (!instant && glowX !== null && !reduceMotion()) {
      glowAnimation = stableTabMotion.matches
        ? glow.animate([{ transform: from }, { transform: to }], { duration: 220, easing: 'ease-out' })
        : glow.animate([
          { transform: from },
          { transform: `translateX(${(glowX + x) / 2}px) scale(1.3, .8)`, offset: 0.45 },
          { transform: to },
        ], { duration: 520, easing: 'cubic-bezier(.3,1.35,.5,1)' });
    }
  }
  glow.style.transform = to;
  glowX = x;
}

function emptyHome() {
  return `
  <section class="card hero empty">
    <div class="hero-fx" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="empty-art" aria-hidden="true">🚀</div>
    <h1>Start your first sprint</h1>
    <p class="muted">Pick your own start and end dates, set a budget and split it into items. Spend smart, save more, level up.</p>
    <button class="btn primary block" data-act="new-sprint">Create a sprint 🚀</button>
  </section>
  ${sectionH('🗺️', 'Your first quests')}
  <section class="card steps">
    <div class="step"><span>1</span><div><b>Set a sprint</b><p class="muted">Like a month, but on your terms — e.g. 25th to 24th.</p></div></div>
    <div class="step"><span>2</span><div><b>Split your budget</b><p class="muted">₹500 chocolates, ₹500 drinks… from your global item list.</p></div></div>
    <div class="step"><span>3</span><div><b>Log &amp; level up</b><p class="muted">Stay within limits to earn XP, badges, stars and a higher Saver Score.</p></div></div>
  </section>`;
}

function itemCard(i, k = 0) {
  const color = i.state === 'over' ? 'var(--danger)' : i.state === 'near' ? 'var(--amber)' : i.cat.color;
  const leftTxt = i.state === 'over' ? `Over by ${money(-i.left)}` : `${money(i.left)} left`;
  return `<button class="item-card ${i.state}" data-act="add-expense" data-cat="${i.id}" style="--accent:${i.cat.color};--k:${Math.min(k, 8)}" aria-label="${esc(i.cat.name)}: ${money(i.spent)} of ${money(i.limit)}. Log expense">
    ${i.state === 'over' ? '<span class="item-flag" aria-hidden="true">!</span>' : '<span class="item-plus" aria-hidden="true">+</span>'}
    <div class="item-ring">${Chart.ring(i.pct, { color })}<span class="item-emoji">${esc(i.cat.emoji)}</span></div>
    <div class="item-name">${esc(i.cat.name)}</div>
    <div class="item-amt"><b>${money(i.spent)}</b><span>/ ${money(i.limit)}</span></div>
    <div class="item-left">${leftTxt}</div>
  </button>`;
}

function txList(expenses, limit = Infinity) {
  if (!expenses.length) return '<p class="muted center pad">No expenses yet. Tap ＋ to log one.</p>';
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, limit);
  const groups = {};
  sorted.forEach((e) => { (groups[e.date] = groups[e.date] || []).push(e); });
  const t = today(), y = addDays(t, -1);
  let k = 0;
  return Object.entries(groups).map(([d, list]) => `
    <div class="tx-group">
      <div class="tx-date"><span>${d === t ? 'Today' : d === y ? 'Yesterday' : fmtD(d, { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>${money(sum(list, (e) => e.amount))}</span></div>
      ${list.map((e) => { const c = expMeta(e); return `
        <button class="tx" data-act="edit-expense" data-id="${e.id}" style="--accent:${c.color};--k:${Math.min(k++, 12)}">
          <span class="tx-ico">${esc(c.emoji)}</span>
          <span class="tx-main"><b>${esc(c.name)}${e.unplanned ? '<i class="tag-unp">Unplanned</i>' : ''}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span>
          ${e.author ? `<span class="tag-rec" aria-label="Logged by ${esc(e.author.name)}" title="${esc(e.author.name)}">${esc(e.author.emoji)}</span>` : ''}
          <span class="tx-amt">−${money(e.amount)}</span>
        </button>`; }).join('')}
    </div>`).join('');
}

function renderHome(g) {
  const s = viewSprint();
  if (!s) return emptyHome();
  const st = stats(s);
  const over = st.remaining < 0;
  const meterCls = over ? 'over' : st.pacePct !== null && st.spentPct > st.pacePct + 10 ? 'warn' : '';
  const alerts = [];
  if (over) alerts.push(`<div class="alert danger shake-once"><span class="alert-ico">🚨</span><div><b>Sprint budget exceeded</b><p>You're ${money(-st.remaining)} over your ${money(s.budget)} budget.</p></div></div>`);
  if (st.overItems.length) alerts.push(`<div class="alert warn"><span class="alert-ico">⚠️</span><div><b>${st.overItems.length} item${st.overItems.length > 1 ? 's' : ''} over limit</b><p>${st.overItems.map((i) => `${esc(i.cat.emoji)} ${esc(i.cat.name)} <span class="neg">+${money(-i.left)}</span>`).join(' · ')}</p></div></div>`);
  if (!over && st.nearItems.length) alerts.push(`<div class="alert info"><span class="alert-ico">👀</span><div><b>Almost there</b><p>${st.nearItems.map((i) => `${esc(i.cat.emoji)} ${esc(i.cat.name)} (${Math.round(i.pct)}%)`).join(' · ')}</p></div></div>`);
  if (s.budget > 0 && st.allocated > s.budget) alerts.push(`<div class="alert info"><span class="alert-ico">🧮</span><div><b>Plan exceeds budget</b><p>Items add up to ${money(st.allocated)} — ${money(st.allocated - s.budget)} more than the budget.</p></div></div>`);

  // Main figure ignores unplanned spend; the secondary row shows what's left once unplanned is deducted.
  const plannedSpent = round2(st.spent - st.unplannedTotal);
  const mainLeft = round2(s.budget - plannedSpent);
  const mainOver = mainLeft < 0;
  const hasUnp = st.unplannedTotal > 0;
  const plannedPct = s.budget > 0 ? Math.min(100, (plannedSpent / s.budget) * 100) : 0;
  const unpPct = s.budget > 0 ? Math.min(100 - plannedPct, (st.unplannedTotal / s.budget) * 100) : 0;
  const heroLabel = st.status === 'completed' ? (mainOver ? 'Overspent by' : 'You saved') : mainOver ? 'Over budget by' : 'Left to spend';
  const safe = st.status === 'active' && st.safePerDay !== null
    ? `<div class="safe"><span class="safe-ico" aria-hidden="true">🎯</span><span class="safe-txt"><small>Daily quest</small>Safe to spend today</span><b>${money(st.safePerDay)}</b></div>`
    : st.status === 'upcoming' ? `<div class="safe"><span class="safe-ico" aria-hidden="true">⏳</span><span class="safe-txt"><small>Get ready</small>Sprint starts</span><b>${fmtD(s.start, { weekday: 'short', day: 'numeric', month: 'short' })}</b></div>` : '';
  const stars = st.status === 'completed' ? starsHtml(starCount(st)) : '';

  return `
  <section class="card hero ${over ? 'is-over' : ''}">
    <div class="hero-fx" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="hero-top">
      <span class="chip status-${st.status}">${STATUS_LABEL[st.status]}${isShared(s.id) ? ' · Shared' : ''}</span>
      ${stars || `<span class="hero-dates">📅 ${sprintDates(s)}</span>`}
    </div>
    <p class="eyebrow">${heroLabel}${hasUnp ? ' <span class="excl">excl. unplanned</span>' : ''}</p>
    <h1 class="big ${mainOver ? 'neg' : ''}" data-odo="${Math.abs(mainLeft)}" data-key="${s.id}">${money(0)}</h1>
    ${hasUnp ? `<div class="hero-unp">
      <div><small>🎲 Unplanned</small><b class="unp-txt" data-count="${st.unplannedTotal}">${money(0)}</b></div>
      <span class="hero-unp-arrow" aria-hidden="true">→</span>
      <div><small>${st.remaining < 0 ? 'Over after unplanned' : st.status === 'completed' ? 'Saved after unplanned' : 'Left after unplanned'}</small>
        <b class="${st.remaining < 0 ? 'neg' : 'pos'}" data-count="${Math.abs(st.remaining)}">${money(0)}</b></div>
    </div>` : ''}
    <div class="meter" role="progressbar" aria-label="Budget used" aria-valuenow="${Math.round(st.spentPct)}" aria-valuemin="0" aria-valuemax="100">
      <span class="${meterCls}" style="--w:${plannedPct}%"></span>
      ${unpPct > 0 ? `<span class="unp-seg" style="left:${plannedPct}%;--w:${unpPct}%"></span>` : ''}
      ${st.status === 'active' && st.pacePct !== null ? `<i class="pace" style="left:${st.pacePct}%" title="Ideal pace"></i>` : ''}
    </div>
    <div class="hero-stats">
      <div><span class="hs-ico" aria-hidden="true">💸</span><small>${hasUnp ? 'Planned spent' : 'Spent'}</small><b data-count="${plannedSpent}">${money(0)}</b></div>
      <div><span class="hs-ico" aria-hidden="true">💰</span><small>Budget</small><b>${money(s.budget)}</b></div>
      <div><span class="hs-ico" aria-hidden="true">${s.endedManually ? '🏁' : '⏳'}</span>${s.endedManually
        ? `<small>Ended</small><b>${fmtD(s.end)}</b>`
        : `<small>${s.end ? 'Days left' : 'Days elapsed'}</small><b data-count="${st.daysLeft ?? st.elapsed}" data-fmt="int">0</b>`}</div>
    </div>
    ${safe}
    ${canEndSprint(s) ? `<div class="safe sprint-finish">
      <span class="safe-ico" aria-hidden="true">🏁</span>
      <span class="safe-txt"><small>Open-ended sprint</small>Finish when you're ready</span>
      <button class="mini" data-act="end-sprint" data-id="${s.id}">End sprint</button>
    </div>` : ''}
  </section>
  ${alerts.join('')}
  <section class="card level-card" data-act="tab" data-tab="stats" role="button" tabindex="0" aria-label="Level ${g.level} ${esc(g.name)}. Open dashboard">
    <div class="avatar">
      ${Chart.ring(g.progress, { size: 66, stroke: 5, color: 'var(--gold)' })}
      <span class="mood" aria-hidden="true">${mood(st)}</span>
      <span class="avatar-lv">${g.level}</span>
    </div>
    <div class="lvl-info">
      <div class="lvl-row"><b>${g.name}</b><span class="xp-txt">${g.xp.toLocaleString()} XP</span></div>
      <div class="xpbar"><span style="--w:${g.progress}%"></span></div>
      <span class="xp-next">${g.toNext.toLocaleString()} XP to Lv ${g.level + 1}</span>
      <p class="motto">${motivation(st)}</p>
    </div>
    ${g.streak ? `<div class="streak" title="Sprints under budget in a row"><span class="flame" aria-hidden="true">🔥</span><b>${g.streak}</b><small>streak</small></div>` : ''}
  </section>
  ${sectionH('🎒', 'Items', `<button class="link" data-act="edit-sprint" data-id="${s.id}">✏️ Edit plan</button>`)}
  ${st.items.length
    ? `<section class="items-grid">${st.items.map(itemCard).join('')}</section>`
    : `<section class="card center pad"><p class="muted">No items planned for this sprint yet.</p><br><button class="btn ghost" data-act="edit-sprint" data-id="${s.id}">Split budget into items</button></section>`}
  ${sectionH('🎲', 'Unplanned', '<button class="link" data-act="add-unplanned">＋ Add</button>')}
  ${unplannedCard(st)}
  ${sectionH('📜', 'Activity', st.expenses.length > 15 ? `<button class="link" data-act="all-tx" data-id="${s.id}">See all</button>` : '')}
  <section class="card tx-card">${txList(st.expenses, 15)}</section>`;
}

function unplannedCard(st) {
  if (!st.unplanned.length) {
    return `<section class="card unp-card empty-unp" data-act="add-unplanned">
      <span class="unp-big-ico">🧭</span>
      <div><b>No surprises so far</b><p class="muted small">Life happens — log anything you didn't plan for here. It counts toward the sprint total without breaking your item limits.</p></div>
    </section>`;
  }
  const hist = new Map(unplannedHistory().map((r) => [r.key, r]));
  const beyond = round2(st.unplannedTotal - st.buffer);
  const pctOfSpent = st.spent ? Math.round((st.unplannedTotal / st.spent) * 100) : 0;
  const bufPct = st.buffer ? Math.min(100, (st.unplannedTotal / st.buffer) * 100) : 100;
  return `<section class="card unp-card">
    <div class="unp-head">
      <div><small class="eyebrow">This sprint</small><b data-count="${st.unplannedTotal}">${money(0)}</b>
        <span class="muted small">${st.unplanned.length} entr${st.unplanned.length === 1 ? 'y' : 'ies'} · ${pctOfSpent}% of spending</span></div>
      <span class="unp-big-ico">🎲</span>
    </div>
    <div class="meter sm unp"><span class="${beyond > 0 ? 'warn' : ''}" style="--w:${bufPct}%"></span></div>
    <p class="small ${beyond > 0 ? 'amber' : 'muted'}">${st.buffer > 0
      ? (beyond > 0 ? `${money(beyond)} beyond your ${money(st.buffer)} unplanned buffer — it's eating into planned money.` : `Covered by your ${money(st.buffer)} unplanned buffer (${money(-beyond)} spare).`)
      : 'Tip: leave part of the budget unsplit to create an unplanned buffer.'}</p>
    <div class="unp-list">${st.unplannedGroups.map((g) => {
      const h = hist.get(g.key);
      return `<button class="unp-row" data-act="unp-group" data-key="${esc(g.key)}" style="--accent:${g.color}">
        <span class="tx-ico">${esc(g.emoji)}</span>
        <span class="tx-main"><b>${esc(g.title)}</b><small>${g.count}× this sprint${g.isItem ? ' · not in plan' : ''}</small></span>
        ${h && h.nSprints > 1 ? `<span class="tag-rec" title="Seen in ${h.nSprints} sprints">↻ ${h.nSprints}</span>` : ''}
        <span class="tx-amt">${money(g.total)}</span>
      </button>`;
    }).join('')}</div>
  </section>`;
}

const badgeXp = (xp) => `+${xp.toLocaleString()} XP`;
const badgeProgress = (b) => `${b.progress.toLocaleString()} / ${b.target.toLocaleString()}`;

function renderAchievements(g) {
  const earned = g.badges.filter((b) => b.unlocked).length;
  return `
    ${sectionH('🏅', 'Achievements', `<span class="chip">${earned}/${g.badges.length} earned</span>`)}
    <section class="achievement-list" aria-label="Achievement tiers">
      <p class="small muted"><b class="badge-xp">${g.achievementXp.toLocaleString()} XP earned from achievements.</b> A tracked sprint lasts 7+ days and has expenses on at least 3 different days.</p>
      ${ACHIEVEMENT_TIERS.map((tier) => {
        const badges = g.badges.filter((b) => b.tier === tier.id);
        return `<details class="card badge-tier" data-badge-tier="${tier.id}" ${openBadgeTiers.has(tier.id) ? 'open' : ''}>
          <summary><strong>${tier.name}</strong><span class="muted small">${badges.filter((b) => b.unlocked).length}/${badges.length} earned</span></summary>
          <div class="badges">${badges.map((b, k) => `
            <button class="badge ${b.unlocked ? 'on' : ''}" data-act="badge" data-id="${b.id}" style="--k:${Math.min(k, 8)}"
              aria-label="${b.name}: ${b.desc}. ${b.unlocked ? 'Earned' : `Locked, ${b.progress} of ${b.target}`}. ${badgeXp(b.xp)}">
              <span class="medal" aria-hidden="true"><span class="medal-ico">${b.icon}</span>${b.unlocked ? '' : '<span class="medal-lock">🔒</span>'}</span>
              <b>${b.name}</b><small>${b.unlocked ? 'Earned' : badgeProgress(b)}</small><span class="badge-xp">${badgeXp(b.xp)}</span>
            </button>`).join('')}</div>
        </details>`;
      }).join('')}
    </section>`;
}

function renderStats(g) {
  if (!state.sprints.length) return emptyHome() + renderAchievements(g);
  const asc = sprintsAsc();
  const all = asc.map(stats);
  const done = all.filter((x) => x.status === 'completed');
  const score = saverScore();
  const totalSpent = sum(all, (x) => x.spent);
  const avgRate = done.length ? sum(done, (x) => x.rate) / done.length : null;
  const best = done.length ? done.reduce((a, b) => (b.remaining > a.remaining ? b : a)) : null;
  const focus = sprintById(state.statsId) || viewSprint();
  const fs = stats(focus);
  const team = sprintParticipation(sprintParticipants(focus), fs.expenses);
  const showIdeal = !!focus.end && !focus.endedManually;
  const recent = all.slice(-8);
  const shortLabel = (x) => (x.sprint.name.length > 7 ? x.sprint.name.slice(0, 6) + '…' : x.sprint.name);
  const segs = fs.items.filter((i) => i.spent > 0).map((i) => ({ value: i.spent, color: i.cat.color, label: i.cat.name, emoji: i.cat.emoji }));
  if (fs.unplannedTotal > 0) segs.push({ value: fs.unplannedTotal, color: UNP_COLOR, label: 'Unplanned', emoji: '🎲' });
  const cumulative = [];
  fs.daily.slice(0, Math.max(fs.elapsed, 0)).reduce((acc, v) => { acc += v; cumulative.push(round2(acc)); return acc; }, 0);

  const unpTotal = round2(sum(all, (x) => x.unplannedTotal));
  const unpShare = totalSpent ? Math.round((unpTotal / totalSpent) * 100) : 0;
  const history = unplannedHistory();
  const recurring = history.filter((r) => r.nSprints > 1);
  // Trend: latest sprint (projected if still running) vs the average of earlier ones.
  const started = all.filter((x) => x.elapsed > 0);
  const lastS = started[started.length - 1];
  const prevS = started.slice(0, -1);
  let trend = null;
  if (lastS && prevS.length) {
    const prevAvg = sum(prevS, (x) => x.unplannedTotal) / prevS.length;
    const live = lastS.status === 'active';
    // A live sprint is only projected after a week of data; before that, only flag if it has already overtaken the average.
    const canProject = live && lastS.totalDays !== null && lastS.elapsed >= 7;
    const lastVal = canProject ? (lastS.unplannedTotal / lastS.elapsed) * lastS.totalDays : lastS.unplannedTotal;
    if (lastVal > prevAvg * 1.1 + 0.01) trend = 'up';
    else if (!live || canProject) trend = lastVal < prevAvg * 0.9 ? 'down' : 'flat';
  }
  const trendChip = trend === 'up' ? '<span class="chip trend-up">▲ Piling up</span>' : trend === 'down' ? '<span class="chip trend-down">▼ Easing</span>' : trend === 'flat' ? '<span class="chip">● Steady</span>' : '';
  const globalNames = new Set(state.categories.map((c) => c.name.trim().toLowerCase()));

  return `
  ${pageH('📊', 'Dashboard', 'Your money game, at a glance.')}
  <section class="card score-card">
    <p class="eyebrow">Saver Score</p>
    <div class="gauge-wrap">${Chart.gauge(score)}
      <div class="gauge-center"><b ${score ? `data-count="${score}" data-fmt="int"` : ''}>${score ? 300 : '—'}</b>${score ? `<span class="tier tier-${scoreTier(score)}">${scoreLabel(score)}</span>` : '<span>Finish a sprint to unlock</span>'}</div>
    </div>
    <div class="gauge-scale"><span>300</span><span>900</span></div>
  </section>
  <section class="kpis">
    <div class="kpi card" style="--k:0"><span class="kpi-ico" aria-hidden="true">💰</span><small>Lifetime saved</small><b class="${g.saved < 0 ? 'neg' : 'pos'}" data-count="${Math.abs(g.saved)}">${money(0)}</b><span class="muted small">${g.saved < 0 ? 'net overspent' : `${g.doneCount} completed sprint${g.doneCount === 1 ? '' : 's'}`}</span></div>
    <div class="kpi card" style="--k:1"><span class="kpi-ico" aria-hidden="true">💸</span><small>Total spent</small><b data-count="${totalSpent}">${money(0)}</b><span class="muted small">across ${all.length} sprint${all.length === 1 ? '' : 's'}</span></div>
    <div class="kpi card" style="--k:2"><span class="kpi-ico" aria-hidden="true">📈</span><small>Avg savings rate</small><b class="${avgRate != null && avgRate < 0 ? 'neg' : ''}">${avgRate == null ? '—' : `${Math.round(avgRate * 100)}%`}</b><span class="muted small">completed sprints</span></div>
    <div class="kpi card" style="--k:3"><span class="kpi-ico" aria-hidden="true">🏆</span><small>Best sprint</small><b>${best ? esc(best.sprint.name) : '—'}</b><span class="muted small">${best ? `saved ${money(best.remaining)}` : 'finish one to see'}</span></div>
    <div class="kpi card unp-kpi" style="--k:4"><span class="kpi-ico" aria-hidden="true">🎲</span><small>Unplanned total</small><b data-count="${unpTotal}">${money(0)}</b><span class="muted small">${unpShare}% of all spending</span></div>
    <div class="kpi card unp-kpi" style="--k:5"><span class="kpi-ico" aria-hidden="true">🔁</span><small>Recurring unplanned</small><b>${recurring.length}</b><span class="muted small">title${recurring.length === 1 ? '' : 's'} in 2+ sprints</span></div>
  </section>
  <section class="card chart-card">
    <div class="chart-h"><h3>Budget vs spent</h3><div class="legend-inline"><i style="--c:#8b7bff"></i>Budget<i style="--c:#3ef0b0"></i>Spent</div></div>
    ${Chart.bars(recent.map((x) => ({ label: shortLabel(x), budget: x.sprint.budget, spent: x.spent, active: x.status === 'active' })), { fmt: moneyC })}
  </section>
  <section class="card chart-card">
    <div class="chart-h"><h3>Savings per sprint</h3><span class="muted small">budget − spent</span></div>
    ${Chart.savingsBars(recent.map((x) => ({ label: shortLabel(x), value: x.remaining })), { fmt: moneyC })}
  </section>
  <section class="card chart-card">
    <div class="chart-h"><h3>Unplanned per sprint</h3>${trendChip}</div>
    ${unpTotal > 0
      ? Chart.savingsBars(recent.map((x) => ({ label: shortLabel(x), value: x.unplannedTotal })), { fmt: moneyC, color: UNP_COLOR, label: 'Unplanned spending per sprint' })
      : '<p class="muted center pad">No unplanned spending yet — nice discipline 🧭</p>'}
    <div class="mini-stats">
      <div><small>Lifetime</small><b>${moneyC(unpTotal)}</b></div>
      <div><small>Share</small><b>${unpShare}%</b></div>
      <div><small>Avg / sprint</small><b>${money(Math.round(started.length ? unpTotal / started.length : 0))}</b></div>
    </div>
  </section>
  ${sectionH('🔁', 'Unplanned titles', '<span class="muted small">↻ = sprints seen in</span>')}
  <section class="card list recurring">${history.length ? history.slice(0, 12).map((r) => `
    <div class="rec-row" style="--accent:${r.color}">
      <span class="tx-ico">${esc(r.emoji)}</span>
      <span class="tx-main"><b>${esc(r.title)}${r.nSprints > 1 ? '<i class="tag-rec">Recurring</i>' : ''}</b>
        <small>↻ ${r.nSprints} of ${started.length || 1} sprints · ${r.count}× · avg ${money(Math.round(r.avg))}/sprint</small></span>
      <span class="rec-side"><b>${moneyC(r.total)}</b>${r.nSprints > 1
        ? (r.isItem || globalNames.has(r.key)
          ? `<button class="mini" data-act="plan-unp" data-key="${esc(r.key)}">Add to plan</button>`
          : `<button class="mini" data-act="plan-unp" data-key="${esc(r.key)}">Make it an item</button>`)
        : ''}</span>
    </div>`).join('') : '<p class="muted center pad">Unplanned titles you log will be tracked here, so you can spot what keeps coming back every sprint.</p>'}
    ${recurring.length ? `<p class="hint pad-top">💡 ${recurring.length} unplanned expense${recurring.length === 1 ? ' keeps' : 's keep'} coming back. Planning ${recurring.length === 1 ? 'it' : 'them'} turns surprises into budget.</p>` : ''}
  </section>
  ${sectionH('🔍', 'Sprint deep-dive')}
  <div class="chips-scroll">${sprintsDesc().map((s) => `<button class="pick ${s.id === focus.id ? 'on' : ''}" data-act="stats-focus" data-id="${s.id}">${esc(s.name)}${sprintScope(s) ? ` · ${sprintScope(s)}` : ''}</button>`).join('')}</div>
  ${isShared(focus.id) || team.participantCount ? `<section class="card chart-card">
    <div class="chart-h"><h3>Sprint participation</h3><span class="muted small">${esc(focus.name)}</span></div>
    <p class="small muted">${team.participantCount} joined · ${team.contributorCount} logged expenses</p>
    <ul class="legend">${team.people.map((u) => `<li><span>${esc(u.emoji)} ${esc(u.name)} · ${u.count} logged</span><b>${money(u.amount)}</b></li>`).join('')}</ul>
  </section>` : ''}
  <section class="card chart-card">
    <div class="chart-h"><h3>Where it went</h3><span class="muted small">${esc(focus.name)}</span></div>
    ${segs.length ? `<div class="donut-row">
      ${Chart.donut(segs, { center: `<small>Spent</small><b>${moneyC(fs.spent)}</b><small>${Math.round(fs.spentPct)}% of budget</small>` })}
      <ul class="legend">${segs.sort((a, b) => b.value - a.value).map((x) => `<li><i style="--c:${x.color}"></i><span>${esc(x.emoji)} ${esc(x.label)}</span><b>${Math.round((x.value / fs.spent) * 100)}%</b></li>`).join('')}</ul>
    </div>` : '<p class="muted center pad">No spending in this sprint yet.</p>'}
  </section>
  <section class="card chart-card">
    <div class="chart-h"><h3>Spending pace</h3><span class="muted small">${showIdeal ? 'dashed = ideal' : 'actual spending'}</span></div>
    ${fs.elapsed > 0 ? Chart.burn({ days: fs.totalDays ?? fs.elapsed, budget: focus.budget, cumulative, fmt: moneyC, showIdeal }) : '<p class="muted center pad">Sprint hasn\'t started yet.</p>'}
    <div class="mini-stats four">
      <div><small>Avg / day</small><b>${money(fs.elapsed ? round2(fs.spent / fs.elapsed) : 0)}</b></div>
      <div><small>No-spend days</small><b>${fs.noSpendDays}</b></div>
      <div><small>Items in limit</small><b>${fs.items.filter((i) => i.state !== 'over').length}/${fs.items.length}</b></div>
      <div><small>Unplanned</small><b class="unp-txt">${money(fs.unplannedTotal)}</b></div>
    </div>
  </section>
  ${renderAchievements(g)}
  ${sectionH('🗂️', 'All sprints')}
  <section class="card table-card">
    <table><thead><tr><th>Sprint</th><th>Budget</th><th>Spent</th><th>Saved</th></tr></thead>
    <tbody>${[...all].reverse().map((x) => `<tr data-act="stats-focus" data-id="${x.sprint.id}">
      <td><b>${esc(x.sprint.name)}</b><small>${sprintDates(x.sprint)}</small>${x.status === 'completed' ? starsHtml(starCount(x), 'sm') : ''}</td>
      <td>${moneyC(x.sprint.budget)}</td><td>${moneyC(x.spent)}${x.unplannedTotal ? `<small class="unp-txt">🎲 ${moneyC(x.unplannedTotal)}</small>` : ''}</td>
      <td class="${x.remaining < 0 ? 'neg' : 'pos'}">${moneyC(x.remaining)}<small>${Math.round(x.rate * 100)}%</small></td></tr>`).join('')}</tbody></table>
  </section>`;
}

function renderSprints() {
  const cur = viewSprint();
  const list = sprintsDesc();
  return `
  ${pageH('🗓️', 'Sprints', 'Your budget cycles — you decide where each one starts and ends.')}
  <div class="actions-row">
    <button class="btn primary" data-act="new-sprint">＋ New sprint</button>
    ${cur ? `<button class="btn ghost" data-act="dup-sprint" data-id="${cur.id}">⧉ Copy plan</button>` : ''}
  </div>
  ${list.length ? list.map((s) => {
    const st = stats(s);
    const over = st.remaining < 0;
    const done = st.status === 'completed';
    return `<button class="card sprint-card ${st.status} ${s.id === cur?.id ? 'viewing' : ''}" data-act="sprint-menu" data-id="${s.id}">
      <div class="row"><span class="row-l"><b>${esc(s.name)}</b>${done ? starsHtml(starCount(st)) : ''}</span>
        ${done ? `<span class="stage-tag ${over ? 'lost' : 'won'}">${over ? 'Busted' : 'Cleared'}</span>` : `<span class="chip status-${st.status}">${STATUS_LABEL[st.status]}</span>`}</div>
      <div class="muted small">${sprintScope(s) ? `${sprintScope(s)} · ` : ''}${sprintDates(s, { day: 'numeric', month: 'short', year: 'numeric' })}${s.end ? ` · ${st.totalDays} days` : ''} · ${st.items.length} items${st.unplannedTotal ? ` · <span class="unp-txt">🎲 ${money(st.unplannedTotal)} unplanned</span>` : ''}</div>
      <div class="meter sm"><span class="${over ? 'over' : ''}" style="--w:${Math.min(100, st.spentPct)}%"></span></div>
      <div class="row small"><span>Spent <b>${money(st.spent)}</b> of ${money(s.budget)}</span>
      <span class="${over ? 'neg' : 'pos'}">${over ? 'Over' : done ? 'Saved' : 'Left'} <b>${money(Math.abs(st.remaining))}</b></span></div>
    </button>`;
  }).join('') : '<section class="card center pad"><p class="muted">No sprints yet.</p></section>'}`;
}

function renderItems() {
  const active = state.categories.filter((c) => !c.archived);
  const archived = state.categories.filter((c) => c.archived);
  const lifetime = (id) => sum(state.expenses.filter((e) => e.categoryId === id), (e) => e.amount);
  const row = (c, k = 0) => `<button class="cat-row" data-act="edit-cat" data-id="${c.id}" style="--accent:${c.color};--k:${Math.min(k, 12)}">
    <span class="cat-ico">${esc(c.emoji)}</span>
    <span class="cat-main"><b>${esc(c.name)}</b><small>Default ${money(c.defaultAmount || 0)} · Lifetime ${money(lifetime(c.id))}</small></span>
    <span class="chev" aria-hidden="true">›</span></button>`;
  return `
  ${pageH('🎒', 'Items', 'Your global list. Every sprint picks from here; default amounts pre-fill new plans.')}
  <div class="actions-row">
    <button class="btn primary" data-act="new-cat">＋ Add item</button>
    <button class="btn ghost" data-act="emoji-library">Emoji library</button>
  </div>
  <section class="card list">${active.length ? active.map(row).join('') : '<p class="muted center pad">No items yet.</p>'}</section>
  <p class="hint">Default plan total: <b>${money(sum(active, (c) => c.defaultAmount || 0))}</b></p>
  ${archived.length ? `${sectionH('📦', 'Archived')}<section class="card list dim">${archived.map(row).join('')}</section>` : ''}`;
}

/* ------------------------------ sheets & toasts ------------------------------ */
const sheetStack = [];
let ignorePops = 0;
addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  const top = sheetStack.pop();
  if (top) top(true);
});

function openSheet({ title, body, onMount, onClose, cls = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="backdrop"></div>
    <div class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="sheet-body">${body}</div>
    </div>`;
  [...$('.sheet-body', wrap).children].forEach((c, i) => c.style.setProperty('--si', Math.min(i, 10)));
  $('#sheet-root').appendChild(wrap);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const close = (fromPop = false) => {
    if (closed) return;
    closed = true;
    wrap.classList.add('closing');
    wrap.classList.remove('open');
    setTimeout(() => { wrap.remove(); if (!sheetStack.length) document.body.classList.remove('no-scroll'); }, 320);
    if (fromPop !== true) {
      const i = sheetStack.indexOf(close);
      if (i > -1) { sheetStack.splice(i, 1); ignorePops++; history.back(); }
    }
    onClose?.();
  };
  history.pushState({ sheet: true }, '');
  sheetStack.push(close);
  $('.backdrop', wrap).onclick = () => close();
  $('.close', wrap).onclick = () => close();

  // Swipe down to dismiss: follows the finger, rubber-bands upward, and flings closed on a fast flick.
  const sheet = $('.sheet', wrap), backdrop = $('.backdrop', wrap);
  let startY = null, dy = 0, lastY = 0, lastT = 0, vel = 0;
  sheet.addEventListener('touchstart', (e) => {
    if ($('.sheet-body', wrap).scrollTop > 0 || e.target.closest('input,select,textarea,.chips-scroll')) return;
    startY = lastY = e.touches[0].clientY; lastT = performance.now(); dy = 0; vel = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const y = e.touches[0].clientY, now = performance.now();
    vel = (y - lastY) / Math.max(1, now - lastT); lastY = y; lastT = now;
    const raw = y - startY;
    dy = raw > 0 ? raw : -Math.sqrt(-raw) * 2;
    if (Math.abs(raw) > 4) { sheet.classList.add('dragging'); sheet.style.transition = 'none'; }
    sheet.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = String(Math.max(0.2, 1 - Math.max(0, dy) / 500));
  }, { passive: true });
  sheet.addEventListener('touchend', () => {
    if (startY == null) return;
    sheet.classList.remove('dragging');
    sheet.style.transition = ''; sheet.style.transform = ''; backdrop.style.opacity = '';
    if (dy > 110 || (dy > 30 && vel > 0.55)) { haptic(6); close(); }
    startY = null;
  });

  onMount?.(sheet, close);
  return close;
}

function confirmSheet({ title, message, ok = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    openSheet({
      title, cls: 'compact',
      body: `<p class="muted">${message}</p>
        <div class="sheet-actions"><button class="btn ghost grow" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'} grow" data-a="yes">${esc(ok)}</button></div>`,
      onMount: (el, close) => {
        $$('[data-a]', el).forEach((b) => (b.onclick = () => { answer = b.dataset.a === 'yes'; close(); }));
      },
      // Dismissing via backdrop, swipe or back button counts as "no".
      onClose: () => resolve(answer),
    });
  });
}

const TOAST_ICONS = { success: '✅', warn: '⚠️', danger: '🚨', gold: '✨', unp: '🎲', info: '💬' };
function toast(html, { type = 'info', action, onAction, onClose, duration = 2800 } = {}) {
  // A leading emoji becomes the toast's icon tile; otherwise the type's default icon is used.
  const leading = LEAD_EMOJI.exec(html)?.[0];
  const ico = leading || TOAST_ICONS[type] || TOAST_ICONS.info;
  const msg = leading ? html.slice(leading.length).trimStart() : html;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'danger' || type === 'warn' ? 'alert' : 'status');
  el.innerHTML = `<span class="toast-ico" aria-hidden="true">${ico}</span><span class="toast-msg">${msg}</span>${action ? `<button>${esc(action)}</button>` : ''}${duration ? `<i class="toast-timer" style="--dur:${duration}ms"></i>` : ''}`;
  $('#toast-root').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  let gone = false, timer = null;
  const remove = () => {
    if (gone) return;
    gone = true; clearTimeout(timer);
    onClose?.();
    el.style.transform = ''; el.classList.remove('show', 'dragging');
    setTimeout(() => el.remove(), 380);
  };
  if (action) $('button', el).onclick = (e) => { e.stopPropagation(); onAction?.(); if (duration) remove(); };
  if (duration) timer = setTimeout(remove, duration);
  // Flick up (or tap) to dismiss.
  let sy = null, dy = 0;
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; sy = e.clientY; dy = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (sy == null) return;
    dy = Math.min(0, e.clientY - sy);
    if (dy < -3) { el.classList.add('dragging'); el.style.transform = `translateY(${dy}px)`; el.style.opacity = String(1 + dy / 120); }
  });
  const end = () => {
    if (sy == null) return;
    sy = null; el.classList.remove('dragging'); el.style.opacity = '';
    if (dy < -30 || (Math.abs(dy) < 4 && !action)) remove(); else el.style.transform = '';
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return remove;
}

/* --------------------------------- expenses ---------------------------------- */
function expenseSheet({ id = null, catId = null, unplanned = false, title = '' } = {}) {
  const ex = id ? state.expenses.find((e) => e.id === id) : null;
  const sprint = ex ? sprintById(ex.sprintId) : viewSprint();
  if (!sprint) { toast('Create a sprint first ✨'); return sprintSheet(); }
  const cloud = isShared(sprint.id);
  if (cloud && ex && ex.author?.id !== shared.device) {
    return toast(`Logged by ${esc(ex.author?.name || 'another device')}. Only that device can edit this expense.`, { type: 'warn' });
  }
  if (cloud && !hasProfile()) { toast('Set your name and emoji before logging a shared expense', { type: 'warn' }); return settingsSheet(); }
  if (cloud && shared.hasNewSprint) return toast('Open the new shared sprint before logging another expense', { type: 'warn' });
  const st = stats(sprint);
  const planned = st.items.map((i) => i.cat);
  let cats = [...planned, ...state.categories
    .filter((c) => !c.archived && !planned.some((p) => p.id === c.id))];
  const expenseCategory = (id) => catById(id, sprint.id);
  if (ex && !ex.unplanned && !cats.find((c) => c.id === ex.categoryId)) cats.push(expenseCategory(ex.categoryId));
  let sel = (ex && !ex.unplanned ? ex.categoryId : null) || catId || cats[0]?.id || null;
  let mode = ex ? (ex.unplanned ? 'unplanned' : 'planned') : unplanned ? 'unplanned' : 'planned';
  const t = today();
  const date = ex?.date || (t < sprint.start ? sprint.start : sprint.end && t > sprint.end ? sprint.end : t);
  // Past free-title unplanned entries, most frequent first, for one-tap reuse.
  const suggestions = unplannedHistory().filter((r) => !r.isItem).slice(0, 10);

  const chips = () => cats.map((c) => `<button type="button" class="pick ${c.id === sel ? 'on' : ''}" data-id="${c.id}" style="--accent:${c.color}">${esc(c.emoji)} ${esc(c.name)}${st.alloc[c.id] ? '' : ' <i class="tag-unp">not planned</i>'}</button>`).join('')
    + (cloud ? '' : '<button type="button" class="pick add" data-new="1">＋ New item</button>');

  openSheet({
    title: ex ? 'Edit expense' : `Spend · ${sprint.name}`,
    body: `
      ${ex?.author ? `<p class="muted small">Logged by ${esc(ex.author.emoji)} ${esc(ex.author.name)}</p>` : ''}
      ${cloud ? '<p class="muted small">Shared expenses save here first and sync together after a few seconds.</p>' : ''}
      <div class="amount-field"><span class="cur">${esc(curSymbol)}</span>
        <input id="f-amt" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0" value="${ex ? ex.amount : ''}" aria-label="Amount"></div>
      <div class="hint-line" id="f-hint">&nbsp;</div>
      <div class="segmented" id="f-mode" role="tablist">
        <button type="button" data-mode="planned" class="${mode === 'planned' ? 'on' : ''}">📋 Planned item</button>
        <button type="button" data-mode="unplanned" class="${mode === 'unplanned' ? 'on' : ''}">🎲 Unplanned</button>
        <span class="seg-glow"></span>
      </div>
      <div id="f-planned" ${mode === 'planned' ? '' : 'hidden'}>
        <div class="chips-scroll wrap" id="f-cats">${chips()}</div>
      </div>
      <div id="f-unplanned" ${mode === 'unplanned' ? '' : 'hidden'}>
        <label class="field"><span>What was it?</span><input id="f-title" maxlength="40" placeholder="e.g. Birthday gift, Doctor visit" value="${esc(ex?.unplanned ? ex.title : title)}" autocomplete="off"></label>
        ${suggestions.length ? `<div class="chips-scroll wrap sugg" id="f-sugg">${suggestions.map((r) => `<button type="button" class="pick" data-t="${esc(r.title)}">${r.nSprints > 1 ? '↻ ' : ''}${esc(r.title)}</button>`).join('')}</div>` : ''}
      </div>
      <div class="two">
        <label class="field"><span>Note</span><input id="f-note" maxlength="60" placeholder="Optional" value="${esc(ex?.note || '')}"></label>
        <label class="field"><span>Date</span><input id="f-date" type="date" value="${date}" min="${sprint.start}"${sprint.end ? ` max="${sprint.end}"` : ''}></label>
      </div>
      <div class="sheet-actions">
        ${ex ? '<button class="btn danger-ghost" id="f-del">Delete</button>' : ''}
        <button class="btn primary grow" id="f-save">${ex ? 'Save changes' : 'Log expense'}</button>
      </div>`,
    onMount: (el, close) => {
      const amt = $('#f-amt', el), hint = $('#f-hint', el), catsEl = $('#f-cats', el), titleIn = $('#f-title', el);
      if (!ex) setTimeout(() => (mode === 'unplanned' && !titleIn.value ? titleIn : amt).focus(), 350);
      const prevAmount = ex ? ex.amount : 0;
      const update = () => {
        const v = num(amt.value);
        if (mode === 'unplanned' || !st.alloc[sel]) {
          const left = round2(st.remaining + prevAmount - v);
          const name = mode === 'unplanned' ? 'Unplanned' : `${esc(expenseCategory(sel).name)} isn't in this sprint's plan — tracked as unplanned`;
          hint.innerHTML = left >= 0 ? `🎲 ${name} · ${money(left)} left in sprint after this` : `🎲 ${name} · sprint will be over by ${money(-left)}`;
          hint.className = `hint-line ${left < 0 ? 'danger' : 'unp'}`;
          return;
        }
        const item = st.items.find((i) => i.id === sel);
        const already = item.spent - (ex && !ex.unplanned && ex.categoryId === sel ? ex.amount : 0);
        const left = round2(item.limit - already - v);
        const c = expenseCategory(sel);
        hint.innerHTML = left >= 0 ? `${money(left)} left in ${esc(c.name)} after this` : `⚠️ ${esc(c.name)} will be over by ${money(-left)}`;
        hint.className = `hint-line ${left < 0 ? 'danger' : left < item.limit * 0.2 ? 'warn' : 'ok'}`;
      };
      $('#f-mode', el).addEventListener('click', (e) => {
        const b = e.target.closest('[data-mode]');
        if (!b || b.dataset.mode === mode) return;
        mode = b.dataset.mode; haptic(5);
        $$('#f-mode [data-mode]', el).forEach((x) => x.classList.toggle('on', x === b));
        $('#f-planned', el).hidden = mode !== 'planned';
        $('#f-unplanned', el).hidden = mode !== 'unplanned';
        if (mode === 'unplanned') titleIn.focus();
        update();
      });
      $('#f-sugg', el)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]'); if (!b) return;
        titleIn.value = b.dataset.t; haptic(5);
        $$('#f-sugg .pick', el).forEach((p) => p.classList.toggle('on', p === b));
        amt.focus();
      });
      catsEl.addEventListener('click', (e) => {
        const b = e.target.closest('.pick');
        if (!b) return;
        haptic(5);
        if (b.dataset.new) {
          categorySheet(null, (c) => { cats.push(c); sel = c.id; catsEl.innerHTML = chips(); update(); });
          return;
        }
        sel = b.dataset.id;
        $$('.pick', catsEl).forEach((p) => p.classList.toggle('on', p === b));
        update();
      });
      amt.addEventListener('input', () => { update(); replay(amt.parentElement, 'bump', 260); });
      amt.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#f-save', el).click(); });
      update();

      $('#f-save', el).onclick = async () => {
        const amount = num(amt.value);
        if (!amount) { amt.focus(); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 500); return toast('Enter an amount', { type: 'warn' }); }
        const t = titleIn.value.trim();
        if (mode === 'unplanned' && !t) { titleIn.focus(); return toast('Give the unplanned expense a title', { type: 'warn' }); }
        if (mode === 'planned' && !sel) return toast('Pick an item', { type: 'warn' });
        const d = $('#f-date', el).value || date;
        if (d < sprint.start || (sprint.end && d > sprint.end)) {
          return toast(sprint.end ? `Date must be within ${sprintDates(sprint)}` : `Date must be on or after ${fmtD(sprint.start)}`, { type: 'warn' });
        }
        const author = ex?.author || (cloud ? { id: shared.device, name: state.settings.name.trim(), emoji: state.settings.emoji } : null);
        const base = { id: ex?.id || uid(), sprintId: sprint.id, createdAt: ex?.createdAt ?? Date.now(), ...(author ? { author } : {}) };
        const rec = mode === 'unplanned'
          ? { ...base, amount, unplanned: true, title: t, categoryId: null, note: $('#f-note', el).value.trim(), date: d }
          : { ...base, amount, categoryId: sel, note: $('#f-note', el).value.trim(), date: d };
        const save = $('#f-save', el);
        save.disabled = true;
        if (!(await saveExpense(sprint.id, rec.id, rec))) { save.disabled = false; return; }
        state.expenses = [...state.expenses.filter((e) => e.id !== rec.id), rec];
        dirty();
        close();
        state.viewId = sprint.id;
        if (state.tab !== 'home') state.tab = 'home';
        render({ animate: false });
        feedback(sprint, rec, !ex);
        if (cloud) toast('Saved to this device · sync queued');
      };
      $('#f-del', el)?.addEventListener('click', async () => {
        if (!(await confirmSheet({ title: 'Delete expense?', message: `${money(ex.amount)} · ${esc(expMeta(ex).name)}`, ok: 'Delete', danger: true }))) return;
        if (!(await saveExpense(sprint.id, ex.id, null))) return;
        state.expenses = state.expenses.filter((e) => e.id !== ex.id);
        dirty(); close(); render({ animate: false }); sfx('remove');
        toast('Expense deleted', { action: 'Undo', onAction: async () => {
          if (sprint.endedManually && ex.date > sprint.end) return toast('This expense is dated after the sprint ended', { type: 'warn' });
          if (!(await saveExpense(sprint.id, ex.id, ex, cloud))) return;
          state.expenses.push(ex); dirty(); render({ animate: false });
        } });
      });
    },
  });
}

async function saveExpense(sprintId, id, expense, cloud = isShared(sprintId)) {
  try {
    if (cloud) {
      if (sharedBusy) throw new Error('Sync is in progress. Try saving again in a moment.');
      await shared.queue(sprintId, id, expense);
      scheduleSync();
    } else if (expense) await DB.put('expenses', expense);
    else await DB.del('expenses', id);
    return true;
  } catch (err) {
    toast(`Expense was not saved: ${errorText(err)}`, { type: 'danger', duration: 5000 });
    return false;
  }
}

function feedback(sprint, rec, isNew) {
  const st = stats(sprint);
  const isUnp = rec.unplanned || !st.alloc[rec.categoryId];
  const item = isUnp ? null : st.items.find((i) => i.id === rec.categoryId);
  const found = isUnp ? $('.unp-card') : $(`.item-card[data-cat="${rec.categoryId}"]`);
  const r = found?.getBoundingClientRect();
  // Only anchor effects to the card when it's actually on screen (not hidden under the tab bar).
  const card = r && r.bottom > 60 && r.top < innerHeight - 100 ? found : null;
  if (found) replay(found, 'pop', 700);
  const label = `−${money(rec.amount)}`;
  if (isNew) {
    // Logging always earns XP — orbs fly from the + button into the level badge.
    flyTo($('.fab'), $('#lvl-pill'), {
      n: 7,
      onArrive: () => { sfx('xp'); floatText($('#lvl-pill'), '+2 XP', { cls: 'xp', dy: 26 }); },
      onEach: () => replay($('#lvl-pill'), 'bump', 450),
    });
  }
  if (st.remaining < 0) {
    haptic([40, 60, 40]); sfx('alarm'); flash('danger');
    replay(view, 'shake', 550);
    if (card) floatText(card, label, { cls: 'dmg' });
    toast(`🚨 Sprint budget exceeded by <b>${money(-st.remaining)}</b>`, { type: 'danger', duration: 4500 });
  } else if (isUnp) {
    haptic(12); sfx('dice');
    if (card) { floatText(card, label, { cls: 'unp' }); replay($('.unp-big-ico', card), 'roll', 800); }
    const beyond = round2(st.unplannedTotal - st.buffer);
    const extra = beyond > 0 && st.buffer > 0 ? ` · ${money(beyond)} past your buffer` : '';
    toast(`🎲 Unplanned ${money(rec.amount)} logged · <b>${money(st.remaining)}</b> left in sprint${extra}`, { type: 'unp', duration: 3500 });
  } else if (item.state === 'over') {
    haptic([30, 50, 30]); sfx('alarm'); flash('danger');
    if (card) { floatText(card, label, { cls: 'dmg' }); replay(card, 'shake', 600); }
    toast(`⚠️ ${esc(item.cat.name)} is over limit by <b>${money(-item.left)}</b>`, { type: 'warn', duration: 4000 });
  } else if (item.state === 'near') {
    haptic(15); sfx('warn');
    if (card) floatText(card, label, { cls: 'dmg' });
    toast(`👀 Only <b>${money(item.left)}</b> left in ${esc(item.cat.name)}`, { type: 'warn' });
  } else if (isNew) {
    haptic(10); sfx('coin');
    if (card) floatText(card, label, { cls: 'dmg' });
    toast(`✅ Logged · <b>${money(item.left)}</b> left in ${esc(item.cat.name)}`, { type: 'success' });
  } else { sfx('coin'); toast('Saved ✓', { type: 'success' }); }
}

function txSheet(title, expenses) {
  openSheet({
    title,
    body: `<div class="tx-card">${txList(expenses)}</div>`,
    onMount: (el, close) => el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act="edit-expense"]');
      if (b) { e.stopPropagation(); close(); setTimeout(() => expenseSheet({ id: b.dataset.id }), 50); }
    }),
  });
}

function allTxSheet(sprintId) {
  const s = sprintById(sprintId);
  txSheet(`${s.name} · all expenses`, stats(s).expenses);
}

function unplannedGroupSheet(key) {
  const s = viewSprint();
  const list = stats(s).unplanned.filter((e) => unpKey(e) === key);
  if (!list.length) return;
  const h = unplannedHistory().find((r) => r.key === key);
  const name = expMeta(list[0]).name;
  openSheet({
    title: `🎲 ${name}`,
    body: `${h ? `<div class="card info-card"><p class="small">Seen in <b>${h.nSprints}</b> sprint${h.nSprints === 1 ? '' : 's'} · ${h.count}× · total ${money(h.total)} · avg ${money(Math.round(h.avg))}/sprint</p>
        ${h.nSprints > 1 ? '<p class="small muted">This keeps coming back — consider planning it as an item.</p>' : ''}</div>` : ''}
      <div class="tx-card">${txList(list)}</div>
      <div class="sheet-actions">
        <button class="btn ghost grow" data-g="plan">📌 Plan it</button>
        <button class="btn primary grow" data-g="add">＋ Log again</button>
      </div>`,
    onMount: (el, close) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act="edit-expense"]');
        if (b) { e.stopPropagation(); close(); setTimeout(() => expenseSheet({ id: b.dataset.id }), 50); }
      });
      $('[data-g="add"]', el).onclick = () => { close(); setTimeout(() => (list[0].unplanned ? expenseSheet({ unplanned: true, title: name }) : expenseSheet({ catId: list[0].categoryId })), 60); };
      $('[data-g="plan"]', el).onclick = () => { close(); setTimeout(() => planUnplanned(key), 60); };
    },
  });
}

// Turn a recurring unplanned title into a planned item: create the global item if needed, then open the plan editor.
async function planUnplanned(key) {
  const h = unplannedHistory().find((r) => r.key === key);
  if (!h) return;
  const existing = state.categories.find((c) => c.name.trim().toLowerCase() === key);
  const s = viewSprint();
  const amount = Math.ceil(h.avg);
  if (existing) {
    if (existing.archived && !(await saveItemEdit([{ ...existing, archived: false }]))) return;
    toast(`Pre-filled ${esc(existing.emoji)} ${esc(existing.name)} with its average ${money(amount)} — adjust and save`);
    return sprintSheet(s, { prefill: { [existing.id]: amount } });
  }
  categorySheet(null, (c) => setTimeout(() => sprintSheet(s, { prefill: { [c.id]: c.defaultAmount || amount } }), 120), { name: h.title, defaultAmount: amount });
}

/* ---------------------------------- sprints ---------------------------------- */
function sprintSheet(sprint = null, { template = null, prefill = {}, cloud = isShared(sprint?.id) } = {}) {
  const editing = !!sprint;
  if (cloud && (!shared?.checked || !hasProfile() || shared.hasNewSprint)) {
    return toast('Sync and view the current shared sprint before making changes', { type: 'warn' });
  }
  if (cloud && !editing && shared && !shared.canStartNew()) {
    return toast('The shared sprint is still running. End or close it before starting another one.', { type: 'warn', duration: 5000 });
  }
  const latest = cloud ? shared.active?.sprint : sprintsAsc().filter((s) => !isShared(s.id)).at(-1);
  let start, end, budget, alloc = {};
  if (editing) {
    ({ start, end, budget } = sprint);
    (sprint.allocations || []).forEach((a) => { alloc[a.categoryId] = a.amount; });
  } else {
    start = latest?.end ? addDays(latest.end, 1) : today();
    end = addDays(addMonths(start, 1), -1);
    const src = template || latest;
    if (src) { budget = src.budget; (src.allocations || []).forEach((a) => { alloc[a.categoryId] = a.amount; }); }
    else {
      state.categories.filter((c) => !c.archived && c.defaultAmount > 0).forEach((c) => { alloc[c.id] = c.defaultAmount; });
      budget = sum(Object.values(alloc)) || '';
    }
  }
  Object.entries(prefill).forEach(([id, amount]) => { if (!alloc[id]) alloc[id] = amount; });
  const referenceSprint = (sprint || template || latest)?.id;
  const catalog = mergeCategories(state.categories, (sprintCategories(referenceSprint) || []).filter((c) => alloc[c.id]));
  const rowsCats = [...catalog.filter((c) => !c.archived || alloc[c.id]), ...Object.keys(alloc)
    .filter((id) => !catalog.some((c) => c.id === id)).map((id) => catById(id, referenceSprint))];
  const others = sprintsDesc().filter((s) => s.id !== sprint?.id);

  openSheet({
    title: cloud ? editing ? 'Edit shared sprint' : 'New shared sprint' : editing ? 'Edit sprint' : template ? 'Duplicate sprint' : 'New sprint',
    body: `
      ${cloud ? '<p class="muted small">Only the workspace owner can change the shared sprint. Starting a new one makes the previous sprint available to import for 30 days.</p>' : ''}
      <label class="field"><span>Sprint name</span><input id="s-name" maxlength="30" value="${esc(editing ? sprint.name : monthName(start))}"></label>
      <div class="two">
        <label class="field"><span>Starts</span><input type="date" id="s-start" value="${start}"></label>
        <label class="field" id="s-end-field"><span>${sprint?.endedManually ? 'Ended' : 'Ends (optional)'}</span><input type="date" id="s-end" value="${end || ''}" ${sprint?.endedManually ? 'disabled' : ''}></label>
      </div>
      ${sprint?.endedManually ? '' : `<label class="check"><input type="checkbox" id="s-open" ${editing && !end ? 'checked' : ''}><span>End manually (no end date)</span></label>`}
      <div class="chips-row" id="s-len">
        ${sprint?.endedManually ? '' : `<button type="button" class="mini" data-len="1m">1 month</button><button type="button" class="mini" data-len="28">4 weeks</button>
        <button type="button" class="mini" data-len="14">2 weeks</button><button type="button" class="mini" data-len="7">1 week</button>`}
        <span class="muted small" id="s-days"></span>
      </div>
      <span class="lbl">Total budget</span>
      <div class="amount-field sm"><span class="cur">${esc(curSymbol)}</span><input id="s-budget" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" value="${budget}"></div>
      <div class="plan-h"><b>Split into items</b>
        <div class="plan-tools">
          <button type="button" class="mini" data-tool="defaults">Defaults</button>
          <button type="button" class="mini" data-tool="even">Split evenly</button>
          ${others.length ? `<select id="s-copy" class="mini"><option value="">Copy from…</option>${others.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>` : ''}
        </div>
      </div>
      <div class="alloc-sum" id="s-sum"></div>
      <div class="alloc-list">${rowsCats.length ? rowsCats.map((c) => `
        <label class="alloc-row" style="--accent:${c.color}">
          <span class="cat-ico sm">${esc(c.emoji)}</span>
          <span class="grow"><b>${esc(c.name)}</b><small data-pct="${c.id}"></small></span>
          <span class="amount-field xs"><span class="cur">${esc(curSymbol)}</span><input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" data-cat="${c.id}" value="${alloc[c.id] || ''}"></span>
        </label>`).join('') : '<p class="muted">No items yet — add some in the Items tab.</p>'}
      </div>
      <button type="button" class="btn ghost block" id="s-newcat">＋ New item</button>
      <label class="check"><input type="checkbox" id="s-savedef"><span>Save these amounts as item defaults</span></label>
      <div class="sheet-actions"><button class="btn primary grow" id="s-save">${editing ? 'Save sprint' : 'Start sprint 🚀'}</button></div>`,
    onMount: (el, close) => {
      const inputs = () => $$('input[data-cat]', el);
      const bIn = $('#s-budget', el), sIn = $('#s-start', el), eIn = $('#s-end', el), openIn = $('#s-open', el);
      const presets = $$('[data-len]', el);
      const update = () => {
        const b = num(bIn.value);
        const total = round2(sum(inputs(), (i) => num(i.value)));
        inputs().forEach((i) => { $(`[data-pct="${i.dataset.cat}"]`, el).textContent = b && num(i.value) ? `${Math.round((num(i.value) / b) * 100)}% of budget` : ''; });
        const diff = round2(b - total);
        const pct = b ? Math.min(100, (total / b) * 100) : 0;
        $('#s-sum', el).innerHTML = `<div class="row small"><span>Planned <b>${money(total)}</b> of ${money(b)}</span>
          <span class="${diff < 0 ? 'neg' : diff === 0 ? 'pos' : 'muted'}">${diff < 0 ? `Over by ${money(-diff)}` : diff === 0 && b ? 'Perfectly split ✨' : `${money(diff)} unplanned buffer`}</span></div>
          <div class="meter sm"><span class="${diff < 0 ? 'over' : ''}" style="--w:${pct}%"></span></div>`;
        const open = !!openIn?.checked;
        $('#s-end-field', el).hidden = open;
        presets.forEach((b) => { b.hidden = open; });
        $('#s-days', el).textContent = open || !eIn.value ? 'End this sprint from Home whenever you’re ready.'
          : sIn.value ? (eIn.value >= sIn.value ? `${diffDays(sIn.value, eIn.value) + 1} days` : 'End is before start') : '';
      };
      el.addEventListener('input', update);
      sIn.addEventListener('change', () => { if (!editing && sIn.value) $('#s-name', el).value = monthName(sIn.value); });
      $('#s-len', el).addEventListener('click', (e) => {
        const b = e.target.closest('[data-len]');
        if (!b || !sIn.value) return;
        eIn.value = b.dataset.len === '1m' ? addDays(addMonths(sIn.value, 1), -1) : addDays(sIn.value, Number(b.dataset.len) - 1);
        update();
      });
      $$('[data-tool]', el).forEach((t) => (t.onclick = () => {
        if (t.dataset.tool === 'defaults') {
          inputs().forEach((i) => { const c = catById(i.dataset.cat, referenceSprint); i.value = c.defaultAmount || ''; });
          if (!num(bIn.value)) bIn.value = sum(inputs(), (i) => num(i.value)) || '';
        } else {
          const b = num(bIn.value);
          if (!b) { bIn.focus(); return toast('Set a total budget first', { type: 'warn' }); }
          let targets = inputs().filter((i) => num(i.value) > 0);
          if (!targets.length) targets = inputs();
          const each = Math.floor((b / targets.length) * 100) / 100;
          inputs().forEach((i) => { if (!targets.includes(i)) i.value = ''; });
          targets.forEach((i, k) => { i.value = k === 0 ? round2(b - each * (targets.length - 1)) : each; });
        }
        haptic(5); update();
      }));
      $('#s-copy', el)?.addEventListener('change', (e) => {
        const src = sprintById(e.target.value);
        if (!src) return;
        bIn.value = src.budget;
        const m = {}; (src.allocations || []).forEach((a) => { m[a.categoryId] = a.amount; });
        inputs().forEach((i) => { i.value = m[i.dataset.cat] || ''; });
        toast(`Copied plan from ${esc(src.name)}`);
        update();
      });
      $('#s-newcat', el).onclick = () => categorySheet(null, (c) => {
        const row = document.createElement('label');
        row.className = 'alloc-row'; row.style.setProperty('--accent', c.color);
        row.innerHTML = `<span class="cat-ico sm">${esc(c.emoji)}</span><span class="grow"><b>${esc(c.name)}</b><small data-pct="${c.id}"></small></span>
          <span class="amount-field xs"><span class="cur">${esc(curSymbol)}</span><input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" data-cat="${c.id}" value="${c.defaultAmount || ''}"></span>`;
        $('.alloc-list', el).appendChild(row);
        update();
      });
      update();

      $('#s-save', el).onclick = async () => {
        const name = $('#s-name', el).value.trim(), s0 = sIn.value, e0 = openIn?.checked ? null : eIn.value || null, b = num(bIn.value);
        if (!name) return toast('Give your sprint a name', { type: 'warn' });
        if (!s0) return toast('Choose a start date', { type: 'warn' });
        if (e0 && e0 < s0) return toast('End date must be on or after the start date', { type: 'warn' });
        if (!b) return toast('Set a budget above zero', { type: 'warn' });
        const clash = state.sprints.find((o) => isShared(o.id) === cloud && o.id !== sprint?.id && !(e0 && e0 < o.start) && !(o.end && s0 > o.end));
        if (clash) return toast(`Dates overlap with “${esc(clash.name)}” (${sprintDates(clash)}).${!clash.end ? ' End it or set an end date first.' : ''}`, { type: 'danger', duration: 4500 });
        const allocations = inputs().map((i) => ({ categoryId: i.dataset.cat, amount: num(i.value) })).filter((a) => a.amount > 0);
        const rec = { ...(sprint || { id: uid(), createdAt: Date.now() }), name, start: s0, end: e0, budget: b, allocations };
        if (cloud) {
          const button = $('#s-save', el);
          if (!editing && shared.cached && !(await confirmSheet({
            title: 'Start a new shared sprint?', message: 'This replaces the current cloud sprint and opens its 30-day import window.', ok: 'Start shared sprint',
          }))) return;
          button.disabled = true;
          const ok = await saveSharedSprint(rec);
          if (!ok) { button.disabled = false; return; }
          if ($('#s-savedef', el).checked) await saveDefaults(allocations);
          close();
          state.viewId = rec.id; state.tab = 'home';
          render(); toast(editing ? 'Shared sprint updated' : 'Shared sprint started', { type: 'success' });
          return;
        }
        if (editing) {
          const outside = state.expenses.filter((x) => x.sprintId === sprint.id && (x.date < s0 || (e0 && x.date > e0)));
          if (outside.length) {
            outside.forEach((x) => { x.date = x.date < s0 ? s0 : e0; });
            await DB.putMany('expenses', outside);
          }
        }
        await DB.put('sprints', rec);
        if (editing) Object.assign(sprint, rec); else state.sprints.push(rec);
        if ($('#s-savedef', el).checked) await saveDefaults(allocations);
        dirty(); close();
        state.viewId = rec.id; state.tab = 'home';
        render();
        if (!editing) { sfx('start'); confetti({ count: 140, cannons: true }); toast(`🚀 ${esc(name)} is set — let's save!`, { type: 'success' }); }
        else toast('Sprint updated', { type: 'success' });
        if (round2(sum(allocations, (a) => a.amount)) > b) toast('Heads-up: your item plan is larger than the budget', { type: 'warn', duration: 4000 });
      };
    },
  });
}

async function saveDefaults(allocations) {
  const m = {}; allocations.forEach((a) => { m[a.categoryId] = a.amount; });
  const changed = state.categories.filter((c) => !c.archived && c.defaultAmount !== (m[c.id] || 0))
    .map((c) => ({ ...c, defaultAmount: m[c.id] || 0 }));
  if (changed.length) return saveItemEdit(changed);
  return true;
}

async function saveSharedSprint(sprint, { activateOn, expectedId, sourceId } = {}) {
  return sharedAction(async () => {
    if (!shared?.checked) {
      await shared.connect(emulator());
      await shared.refresh();
      addSharedToState();
    }
    if (!shared?.checked || shared.hasNewSprint) throw new Error('Sync and open the current shared sprint first.');
    if (shared.hasMissingSprint) throw new Error('Remove the missing sprint in Firebase connection settings before saving a shared sprint.');
    const currentId = shared.cached?.sprint.id ?? null;
    if (activateOn && (currentId !== expectedId || activateOn !== today())) {
      throw new Error('The current sprint or date changed. Reopen the sprint menu and try again.');
    }
    if (activateOn && !(await shared.client.isOwner())) throw new Error('Only a Firebase workspace owner can activate a sprint.');
    if (!activateOn && sprint.id !== currentId && !shared.canStartNew()) {
      throw new Error('The shared sprint is still running. End or close it before starting another one.');
    }
    await shared.flush();
    const referenced = new Set(sprint.allocations.map((a) => a.categoryId));
    if (isShared(sprint.id)) {
      shared.active.expenses.forEach((e) => { if (e.categoryId) referenced.add(e.categoryId); });
    }
    const preserved = sprintCategories(sourceId ?? currentId)?.filter((c) => referenced.has(c.id)) ?? [];
    const categories = mergeCategories(state.categories, mergeCategories(preserved, state.localCategories.filter((c) => referenced.has(c.id))))
      .filter((c) => !c.archived || referenced.has(c.id));
    const { current, previous } = await shared.client.saveSprint({ sprint, categories, currency: state.settings.currency }, currentId, { activateOn });
    shared.remote = current;
    if (shared.hasNewSprint) await shared.viewNew(previous);
    else await shared.setCache(shared.remote);
    await load();
  }, { refreshView: false });
}

async function activateSprint(source) {
  const date = today();
  if (!canActivateSprint(source, date)) return toast('Only a sprint whose dates include today can be activated.', { type: 'warn' });
  if (!shared?.checked || shared.hasNewSprint || shared.hasMissingSprint) {
    return toast('Sync with Firebase and resolve any sprint changes before activating.', { type: 'warn' });
  }
  const previous = shared.cached?.sprint;
  if (!(await confirmSheet({
    title: 'Activate as current shared sprint?',
    message: `“${esc(source.name)}” will become current for everyone.${previous ? ` “${esc(previous.name)}” will close and be saved to history.` : ''} Existing expenses on this device won’t be uploaded.`,
    ok: 'Activate sprint',
  }))) return;
  const sprint = { ...source, id: uid(), endedManually: false };
  if (!(await saveSharedSprint(sprint, { activateOn: date, expectedId: previous?.id ?? null, sourceId: source.id }))) return;
  state.viewId = shared.cached.sprint.id;
  state.tab = 'home';
  render();
  toast('Shared sprint activated', { type: 'success' });
}

function sprintMenu(id) {
  const s = sprintById(id), st = stats(s);
  const ex = st.expenses.length;
  openSheet({
    title: s.name,
    body: `
      <div class="menu-sum">
        <span class="chip status-${st.status}">${STATUS_LABEL[st.status]}</span>
        <span class="muted small">${sprintDates(s)} · ${money(st.spent)} of ${money(s.budget)}</span>
      </div>
      <div class="menu">
        <button data-m="view"><span>🏠</span>Open on Home</button>
        ${shared && !isShared(id) && canActivateSprint(s, today()) ? '<button data-m="activate"><span>⚡</span>Activate as current shared sprint</button>' : ''}
        ${isShared(id) ? '' : '<button data-m="share"><span>📤</span>Share sprint history</button>'}
        ${canEndSprint(s) ? '<button data-m="end"><span>🏁</span>End sprint</button>' : ''}
        <button data-m="edit"><span>✏️</span>Edit dates, budget &amp; items</button>
        <button data-m="dup"><span>⧉</span>Use this plan for a new sprint</button>
        <button data-m="apply"><span>⇄</span>Apply this plan to another sprint</button>
        <button data-m="defaults"><span>📌</span>Save this plan as item defaults</button>
        ${isShared(id) ? '' : `<button data-m="del" class="danger"><span>🗑️</span>Delete sprint${ex ? ` (+${ex} expenses)` : ''}</button>`}
      </div>`,
    onMount: (el, close) => $$('[data-m]', el).forEach((b) => (b.onclick = async () => {
      const m = b.dataset.m;
      if (m === 'share') return shareSprint(s);
      close();
      await new Promise((r) => setTimeout(r, 60));
      if (m === 'view') { state.viewId = id; state.tab = 'home'; render(); }
      if (m === 'activate') await activateSprint(s);
      if (m === 'end') await endSprint(id);
      if (m === 'edit') sprintSheet(s);
      if (m === 'dup') sprintSheet(null, { template: s });
      if (m === 'apply') applyPlanSheet(s);
      if (m === 'defaults' && await saveDefaults(s.allocations || [])) { render({ animate: false }); toast('Item defaults updated 📌', { type: 'success' }); }
      if (m === 'del') {
        if (!(await confirmSheet({ title: 'Delete sprint?', message: `“${esc(s.name)}” and its ${ex} expense(s) will be permanently removed.`, ok: 'Delete', danger: true }))) return;
        await DB.deleteSprint(id);
        state.sprints = state.sprints.filter((x) => x.id !== id);
        state.expenses = state.expenses.filter((x) => x.sprintId !== id);
        if (state.viewId === id) state.viewId = null;
        dirty(); render(); toast('Sprint deleted');
      }
    })),
  });
}

async function endSprint(id) {
  const s = sprintById(id);
  if (!s || !canEndSprint(s)) return toast('Only a live sprint with no end date can be ended manually', { type: 'warn' });
  const confirmed = await confirmSheet({
    title: 'End sprint today?',
    message: `Finish “${esc(s.name)}” and see your results. Your expenses will stay in this sprint.`,
    ok: 'End sprint',
  });
  if (!confirmed) return;
  const end = today();
  if (state.expenses.some((e) => e.sprintId === id && e.date > end)) {
    return toast('Move or remove expenses dated after today before ending this sprint', { type: 'warn', duration: 4500 });
  }
  const rec = { ...s, end, endedManually: true };
  if (isShared(id)) {
    if (!(await saveSharedSprint(rec))) return;
  } else {
    try {
      await DB.put('sprints', rec);
    } catch (err) {
      return toast(`Could not end sprint: ${esc(err.message || err)}`, { type: 'danger' });
    }
  }
  Object.assign(s, rec);
  state.viewId = id; state.tab = 'home';
  dirty();
  const progressSaved = render();
  scrollTo(0, 0);
  try {
    await progressSaved;
    await checkCompletedSprints(id);
  } catch (err) {
    toast(`Sprint ended, but the celebration couldn't load: ${esc(err.message || err)}`, { type: 'warn' });
  }
}

function applyPlanSheet(src) {
  const targets = sprintsDesc().filter((s) => s.id !== src.id && !isShared(s.id));
  if (!targets.length) return toast('No other sprints yet — use “New sprint” instead', { type: 'warn' });
  openSheet({
    title: 'Apply plan to…',
    body: `<p class="muted small">Copies the budget (${money(src.budget)}) and ${src.allocations?.length || 0} item limits from “${esc(src.name)}”. Expenses are not touched.</p>
      <div class="menu">${targets.map((t) => `<button data-t="${t.id}"><span class="chip status-${status(t)}">${STATUS_LABEL[status(t)]}</span>${esc(t.name)}</button>`).join('')}</div>`,
    onMount: (el, close) => $$('[data-t]', el).forEach((b) => (b.onclick = async () => {
      const t = sprintById(b.dataset.t);
      close();
      await new Promise((r) => setTimeout(r, 60));
      if (!(await confirmSheet({ title: `Overwrite “${t.name}” plan?`, message: 'Its current budget and item limits will be replaced.', ok: 'Apply plan' }))) return;
      t.budget = src.budget;
      t.allocations = (src.allocations || []).map((a) => ({ ...a }));
      await DB.put('sprints', t);
      dirty(); render(); toast(`Plan applied to ${esc(t.name)} ✨`, { type: 'success' });
    })),
  });
}

function switchSprintSheet() {
  if (!state.sprints.length) return sprintSheet();
  const cur = viewSprint();
  openSheet({
    title: 'Switch sprint',
    body: `<div class="menu">${sprintsDesc().map((s) => `<button data-s="${s.id}" class="${s.id === cur?.id ? 'on' : ''}">
        <span class="chip status-${status(s)}">${STATUS_LABEL[status(s)]}</span><span class="grow">${esc(s.name)}<small class="muted"> ${sprintDates(s)}</small></span></button>`).join('')}
      </div><button class="btn ghost block" data-s="new">＋ New sprint</button>`,
    onMount: (el, close) => $$('[data-s]', el).forEach((b) => (b.onclick = () => {
      close();
      if (b.dataset.s === 'new') return setTimeout(() => sprintSheet(), 60);
      state.viewId = b.dataset.s; state.tab = 'home'; render();
    })),
  });
}

/* ------------------------------- global items -------------------------------- */
function emojiLibrary({ onChange, onSelect, onClose } = {}) {
  const savedEmojis = `<div>
    <p class="lbl">Your saved emoji</p>
    <div class="card list" id="emoji-library-list"></div>
  </div>`;
  let closed = false;
  openSheet({
    title: 'Emoji library',
    body: `
      ${onSelect ? `<div>
        <p class="lbl">Suggested profile emoji</p>
        <div class="emoji-grid" id="emoji-suggestions">
          ${PROFILE_EMOJIS.map((emoji) => `<button type="button" data-use-emoji="${esc(emoji)}" aria-label="Use ${esc(emoji)}">${esc(emoji)}</button>`).join('')}
        </div>
      </div>${savedEmojis}` : ''}
      <form class="emoji-form">
        <div class="cat-preview" id="emoji-preview" style="--accent:var(--gold)" aria-hidden="true">✨</div>
        <label class="field"><span>Emoji or Unicode code points</span><input id="emoji-entry" type="text" maxlength="160" placeholder="🦊 or U+1F98A" autocomplete="off" spellcheck="false" aria-describedby="emoji-help"></label>
        <p class="muted small" id="emoji-help">Use your emoji keyboard (Windows: Win + . · Mac: Control + Command + Space), paste an emoji, or enter hex code points separated by spaces.</p>
        <button class="btn primary block" type="submit">${onSelect ? 'Save and use emoji' : 'Save emoji'}</button>
      </form>
      ${onSelect ? '' : savedEmojis}`,
    onClose: () => { closed = true; onClose?.(); },
    onMount: (el, close) => {
      const input = $('#emoji-entry', el), list = $('#emoji-library-list', el), preview = $('#emoji-preview', el);
      let busy = false;
      const useEmoji = (emoji) => {
        if (closed) return;
        onSelect(emoji);
        close();
      };
      const draw = () => {
        list.innerHTML = state.customEmojis.map((emoji, i) => `
          <div class="emoji-library-row"><span class="cat-ico sm">${esc(emoji)}</span>
            <span class="grow">${[...emoji].map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase()}`).join(' ')}</span>
            ${onSelect ? `<button type="button" class="mini" data-use-emoji="${esc(emoji)}" aria-label="Use ${esc(emoji)}">Use</button>` : ''}
            <button type="button" class="mini" data-remove="${i}" aria-label="Remove ${esc(emoji)}">Remove</button></div>`).join('')
          || '<p class="muted small center pad">No custom emoji yet. Saved emoji appear in the item picker.</p>';
      };
      const save = async (next) => {
        busy = true;
        try {
          await DB.setMeta('customEmojis', next);
        } catch (err) {
          toast(`Could not update emoji library: ${esc(err.message || err)}`, { type: 'danger' });
          return false;
        } finally {
          busy = false;
        }
        state.customEmojis = next;
        draw();
        return true;
      };
      if (onSelect) {
        $('#emoji-suggestions button', el).focus({ preventScroll: true });
        el.addEventListener('click', (e) => {
          const button = e.target.closest('[data-use-emoji]');
          if (button && !busy) useEmoji(button.dataset.useEmoji);
        });
      }
      input.addEventListener('input', () => { preview.textContent = parseEmoji(input.value) || '✨'; });
      $('.emoji-form', el).addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        const emoji = parseEmoji(input.value);
        if (!emoji) { input.focus(); return toast('Enter one emoji or its Unicode code points', { type: 'warn' }); }
        if ([...EMOJIS, ...state.customEmojis].some((item) => emojiKey(item) === emojiKey(emoji))) {
          if (onSelect) return useEmoji(emoji);
          return toast('That emoji is already in the item picker', { type: 'warn' });
        }
        if (!(await save([...state.customEmojis, emoji]))) return;
        if (onSelect) {
          useEmoji(emoji);
          toast(`${esc(emoji)} Added to the emoji library`, { type: 'success' });
          return;
        }
        input.value = '';
        preview.textContent = emoji;
        replay(preview, 'pop', 500); sfx('coin');
        onChange?.(emoji);
        toast(`${esc(emoji)} Added to the item picker`, { type: 'success' });
      });
      list.addEventListener('click', async (e) => {
        const remove = e.target.closest('[data-remove]');
        if (!remove || busy) return;
        if (!(await save(state.customEmojis.filter((_, i) => i !== Number(remove.dataset.remove))))) return;
        onChange?.();
        toast('Removed from the library. Existing items keep their emoji.');
      });
      draw();
    },
  });
}

function categorySheet(cat = null, onSaved = null, preset = {}) {
  const editing = !!cat;
  let emoji = cat?.emoji || EMOJIS[state.categories.length % EMOJIS.length];
  let color = cat?.color || PALETTE[state.categories.length % PALETTE.length];
  const used = editing && (state.expenses.some((e) => e.categoryId === cat.id) || state.sprints.some((s) => (s.allocations || []).some((a) => a.categoryId === cat.id)));
  openSheet({
    title: editing ? 'Edit item' : 'New item',
    body: `
      <div class="cat-preview" id="c-prev" style="--accent:${color}">${esc(emoji)}</div>
      <div class="emoji-grid" id="c-emojis"></div>
      <button type="button" class="btn ghost" id="c-library">Emoji library</button>
      <div class="two">
        <label class="field"><span>Name</span><input id="c-name" maxlength="24" placeholder="e.g. Chocolates" value="${esc(cat?.name || preset.name || '')}"></label>
        <label class="field narrow"><span>Emoji</span><input id="c-emoji" maxlength="160" value="${esc(emoji)}"></label>
      </div>
      <label class="field"><span>Default amount per sprint</span><input id="c-def" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" value="${cat?.defaultAmount || preset.defaultAmount || ''}"></label>
      <span class="lbl">Colour</span>
      <div class="swatches" id="c-colors">${PALETTE.map((p) => `<button type="button" style="--c:${p}" class="${p === color ? 'on' : ''}" data-c="${p}" aria-label="Colour ${p}"></button>`).join('')}</div>
      <div class="sheet-actions">
        ${editing ? (used
          ? `<button class="btn ghost" id="c-arch">${cat.archived ? 'Unarchive' : 'Archive'}</button>`
          : '<button class="btn danger-ghost" id="c-del">Delete</button>') : ''}
        <button class="btn primary grow" id="c-save">${editing ? 'Save item' : 'Add item'}</button>
      </div>
      ${editing && used ? '<p class="muted small center">This item has history, so it can be archived instead of deleted.</p>' : ''}`,
    onMount: (el, close) => {
      const prev = $('#c-prev', el), eIn = $('#c-emoji', el), grid = $('#c-emojis', el);
      const markSelected = () => $$('button', grid).forEach((b) => {
        const on = emojiKey(b.textContent) === emojiKey(emoji);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      const drawEmojis = () => {
        const palette = [...state.customEmojis, ...EMOJIS];
        if (cat?.emoji && !palette.some((e) => emojiKey(e) === emojiKey(cat.emoji))) palette.unshift(cat.emoji);
        grid.innerHTML = palette.map((e) => `<button type="button">${esc(e)}</button>`).join('');
        markSelected();
      };
      const select = (value) => {
        emoji = value; eIn.value = emoji; prev.textContent = emoji;
        markSelected(); replay(prev, 'pop', 500);
      };
      grid.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        select(b.textContent); haptic(5);
      });
      eIn.addEventListener('input', () => {
        emoji = parseEmoji(eIn.value) || (editing && eIn.value.trim() === cat.emoji ? cat.emoji : '•');
        prev.textContent = emoji; markSelected();
      });
      $('#c-library', el).onclick = () => emojiLibrary({ onChange: (added) => { drawEmojis(); if (added) select(added); } });
      drawEmojis();
      $('#c-colors', el).addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        color = b.dataset.c; prev.style.setProperty('--accent', color); replay(prev, 'pop', 500);
        $$('#c-colors button', el).forEach((x) => x.classList.toggle('on', x === b)); haptic(5);
      });
      if (!editing) setTimeout(() => $('#c-name', el).focus(), 350);
      $('#c-save', el).onclick = async () => {
        const name = $('#c-name', el).value.trim();
        if (!name) return toast('Give the item a name', { type: 'warn' });
        const entered = eIn.value.trim();
        const icon = !entered ? '•' : entered === cat?.emoji ? cat.emoji : parseEmoji(entered);
        if (!icon) {
          eIn.focus(); return toast('Enter one emoji or its Unicode code points', { type: 'warn' });
        }
        if (state.categories.some((c) => c.id !== cat?.id && catalogNameKey(c.name) === catalogNameKey(name))) return toast('An item with that name already exists', { type: 'warn' });
        const rec = { ...(cat || { id: uid(), order: state.categories.length, archived: false }), name, emoji: icon, color, defaultAmount: num($('#c-def', el).value) };
        const button = $('#c-save', el);
        button.disabled = true;
        const saved = await saveItemEdit([rec], { create: !editing });
        button.disabled = false;
        if (!saved) return;
        close(); render({ animate: false });
        toast(editing ? 'Item saved' : `${esc(icon)} ${esc(name)} added`, { type: 'success' });
        onSaved?.(rec);
      };
      $('#c-arch', el)?.addEventListener('click', async () => {
        const archived = !cat.archived;
        if (!(await saveItemEdit([{ ...cat, archived }]))) return;
        close(); render({ animate: false });
        toast(archived ? 'Item archived' : 'Item restored');
      });
      $('#c-del', el)?.addEventListener('click', async () => {
        if (!(await confirmSheet({ title: 'Delete item?', message: `“${esc(cat.name)}” will be removed from your global list.`, ok: 'Delete', danger: true }))) return;
        if (!(await saveItemEdit([{ ...cat, archived: true }]))) return;
        close(); render({ animate: false }); toast('Item deleted');
      });
    },
  });
}

/* --------------------------------- settings ---------------------------------- */
function downloadFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function shareSprint(sprint) {
  try {
    const expenses = state.expenses.filter((e) => e.sprintId === sprint.id);
    const ids = new Set([...sprint.allocations.map((a) => a.categoryId), ...expenses.map((e) => e.categoryId)]);
    const categories = mergeCategories(sprintCategories(sprint.id) || [], state.categories).filter((c) => ids.has(c.id));
    const deviceIds = new Map();
    const portable = expenses.map((e) => {
      if (!e.author) return e;
      if (!deviceIds.has(e.author.id)) deviceIds.set(e.author.id, crypto.randomUUID());
      return { ...e, author: { ...e.author, id: deviceIds.get(e.author.id) } };
    });
    const data = writeSprintFile({ sprint, categories, expenses: portable, currency: state.settings.currency });
    const name = `sprintsaver-${sprint.start}.json`;
    const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'SprintSaver sprint history' });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn('Could not open file sharing; downloading instead', err);
      }
    }
    downloadFile(file, name);
    toast('Sprint downloaded. Attach this JSON file in WhatsApp.');
  } catch (err) {
    if (err.name !== 'AbortError') toast(`Could not share sprint: ${errorText(err)}`, { type: 'danger' });
  }
}

async function importHistory(data) {
  if (data.currency !== state.settings.currency) throw new Error(`Set currency to ${data.currency} before importing this sprint.`);
  if (sprintById(data.sprint.id)) throw new Error('This sprint is already on this device.');
  await DB.addSprintHistory(data);
  await load();
  render({ animate: false });
  toast(`Imported “${esc(data.sprint.name)}” on this device`, { type: 'success' });
}

function firebaseSheet() {
  const device = shared?.device;
  const history = Object.entries(shared?.remote?.archives ?? shared?.archives ?? {}).sort((a, b) => b[1].expiresAt - a[1].expiresAt);
  openSheet({
    title: 'Firebase connection',
    body: `
      <p class="muted small">Paste your Firebase web app configuration as JSON. It stays in this browser and is not included in backups. Do not paste a service-account key.</p>
      ${!hasProfile() ? '<p class="muted small">First, save your name and choose a profile emoji in Settings.</p>' : ''}
      <label class="field"><span>Web configuration (JSON)</span><textarea id="fb-config" rows="5" placeholder='{"apiKey":"…","projectId":"…","appId":"…","databaseURL":"https://PROJECT-default-rtdb.firebaseio.com"}'></textarea></label>
      <div class="sheet-actions"><button class="btn primary grow" id="fb-save">${shared ? 'Change connection' : 'Connect'}</button></div>
      ${shared ? `<p class="small">Project: <b>${esc(shared.config.projectId)}</b>${shared.pending.length ? ` · ${shared.pending.length} queued change(s)` : ''}</p>
      ${device ? `<label class="field"><span>Device ID · send to the project owner for approval</span><input readonly value="${esc(device)}"></label>` : ''}
      ${sharedError ? `<p class="small amber">${esc(sharedError)}</p>` : ''}
      <div class="menu">
        ${shared.hasMissingSprint ? '<button id="fb-remove" class="danger"><span>×</span>Remove missing sprint from this device</button>' : ''}
        ${shared.pending.length && !shared.hasMissingSprint ? '<button id="fb-recover"><span>💾</span>Keep queued edits in a local copy</button>' : ''}
        ${shared.hasNewSprint ? '<button id="fb-view"><span>📥</span>View new shared sprint</button>' : ''}
        ${shared.active ? '<button id="fb-current"><span>🏠</span>Open current shared sprint</button>' : ''}
        <button class="danger" id="fb-off"><span>×</span>Disconnect from Firebase</button>
      </div>
      ${history.length ? `<span class="lbl">Shared sprint archives</span><div class="menu">${history.map(([id, info]) =>
        info.expiresAt > Date.now()
          ? `<button data-archive="${esc(id)}"><span>📥</span><span>${esc(info.name)}<small class="muted"> · Import by ${new Date(info.expiresAt).toLocaleDateString()}</small></span></button>`
          : `<button data-clean="${esc(id)}"><span>⌛</span><span>${esc(info.name)}<small class="muted"> · Marked for deletion (owner)</small></span></button>`
      ).join('')}</div>` : ''}` : ''}`,
    onMount: (el, close) => {
      $('#fb-save', el).onclick = () => {
        try {
          if (!hasProfile()) throw new Error('Save your name and emoji in Settings before connecting.');
          if (shared?.pending.length) throw new Error('Sync your queued expenses before changing the connection.');
          if (sharedBusy) throw new Error('Wait for the current sync to finish.');
          const config = parseFirebaseConfig($('#fb-config', el).value);
          localStorage.setItem(FIREBASE_CONFIG, JSON.stringify(config));
          location.reload();
        } catch (err) { toast(errorText(err), { type: 'warn', duration: 5000 }); }
      };
      $('#fb-view', el)?.addEventListener('click', () => { close(); showNewShared(); });
      $('#fb-remove', el)?.addEventListener('click', async () => {
        if (!(await confirmSheet({
          title: 'Remove missing sprint?',
          message: shared.pending.length
            ? 'The shared sprint will be removed from this device. Your queued edits will be saved in a separate local copy.'
            : 'The cached sprint will be removed from this device. Firebase will not be changed.',
          ok: 'Remove sprint',
          danger: true,
        }))) return;
        close();
        const ok = await sharedAction(async () => { await shared.removeMissingSprint(); await load(); });
        if (ok) toast('Missing sprint removed from this device', { type: 'success' });
      });
      $('#fb-recover', el)?.addEventListener('click', async () => {
        if (!(await confirmSheet({ title: 'Stop syncing queued edits?', message: 'Save the sprint with your queued edits as a local copy and clear the upload queue.', ok: 'Keep local copy' }))) return;
        close();
        const ok = await sharedAction(async () => { await shared.keepPendingLocally(); await load(); });
        if (ok) toast('Recovered sprint saved on this device', { type: 'success' });
      });
      $('#fb-current', el)?.addEventListener('click', () => {
        if (shared.active.currency !== state.settings.currency) return toast(`Set currency to ${esc(shared.active.currency)} before opening this sprint`, { type: 'warn' });
        close(); state.viewId = shared.active.sprint.id; state.tab = 'home'; render();
      });
      $('#fb-off', el)?.addEventListener('click', async () => {
        try {
          if (sharedBusy) throw new Error('Wait for the current sync to finish.');
          if (!(await confirmSheet({
            title: 'Disconnect on this device?',
            message: shared.pending.length
              ? 'Your queued sprint edits will be saved in a local copy before disconnecting. Shared data will not be changed.'
              : 'Your local history stays on this device. Shared data will not be changed.',
            ok: 'Disconnect',
          }))) return;
          if (sharedBusy) throw new Error('Wait for the current sync to finish.');
          if (shared.hasMissingSprint || shared.pending.length) {
            const ok = await sharedAction(() => shared.hasMissingSprint ? shared.removeMissingSprint() : shared.keepPendingLocally(), { refreshView: false });
            if (!ok) return;
          }
          localStorage.removeItem(FIREBASE_CONFIG);
          location.reload();
        } catch (err) { toast(errorText(err), { type: 'warn' }); }
      });
      $$('[data-archive]', el).forEach((b) => (b.onclick = async () => {
        await sharedAction(async () => {
          if (sprintById(b.dataset.archive)) throw new Error('This sprint is already on this device.');
          await importHistory(await shared.client.loadArchive(b.dataset.archive));
        });
      }));
      $$('[data-clean]', el).forEach((b) => (b.onclick = async () => {
        if (!(await confirmSheet({ title: 'Delete expired cloud archive?', message: 'Copies already imported to phones will be kept.', ok: 'Delete archive', danger: true }))) return;
        close();
        await sharedAction(async () => { await shared.client.removeExpired(b.dataset.clean); await shared.refresh(); });
        firebaseSheet();
      }));
    },
  });
}

async function clearCurrentSprint(button) {
  const store = shared;
  const sharedSprint = store?.cached?.sprint ?? store?.remote?.sprint;
  const sprint = sharedSprint ?? pickCurrent();
  if (!sprint) return toast('There is no current sprint to clear', { type: 'warn' });
  if (sharedBusy) return toast('Wait for the current sync to finish', { type: 'warn' });
  let owner = false;
  if (sharedSprint && store.remote?.sprint.id === sprint.id) {
    try {
      owner = await store.client.isOwner();
    } catch (err) {
      toast(`Could not verify Firebase owner access: ${errorText(err)}`, { type: 'warn' });
    }
  }
  if (!button.closest('.sheet-wrap')?.classList.contains('open')) return;
  openSheet({
    title: 'Clear current sprint?',
    body: `
      <p class="muted">Clear <b>${esc(sprint.name)}</b> and its expenses from this device, including unsynced edits. Other sprints will not be affected.</p>
      ${owner ? '<p class="muted small">Clearing from Firebase also permanently removes the shared sprint for everyone. It will not be archived.</p>' : sharedSprint ? '<p class="muted small">The Firebase copy will not change. You can open it again later if it is still available.</p>' : ''}
      <div class="sheet-actions">
        <button class="btn ${owner ? 'danger-ghost' : 'danger'} grow" id="clear-device">Clear this device</button>
        ${owner ? '<button class="btn danger grow" id="clear-firebase">Clear Firebase and this device</button>' : ''}
      </div>`,
    onMount: (el, close) => {
      const buttons = $$('button', el);
      const clear = async (fromFirebase) => {
        buttons.forEach((button) => { button.disabled = true; });
        const work = async () => {
          if (sharedSprint) await store.clearSprint(sprint.id, fromFirebase);
          else await DB.deleteSprint(sprint.id);
          if (state.viewId === sprint.id) state.viewId = null;
          if (state.statsId === sprint.id) state.statsId = null;
          await load();
        };
        try {
          if (sharedSprint) {
            if (!(await sharedAction(work))) return;
          } else {
            await work();
            render({ animate: false });
          }
          close();
          toast(fromFirebase ? 'Sprint cleared from Firebase and this device' : 'Sprint cleared from this device', { type: 'success' });
        } catch (err) {
          toast(`Could not clear the sprint: ${errorText(err)}`, { type: 'danger' });
        } finally {
          buttons.forEach((button) => { button.disabled = false; });
        }
      };
      $('#clear-device', el).onclick = () => clear(false);
      $('#clear-firebase', el)?.addEventListener('click', () => clear(true));
    },
  });
}

async function swVersion() {
  const ctrl = navigator.serviceWorker?.controller;
  if (!ctrl) return 'dev';
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data);
    ctrl.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
    setTimeout(() => resolve('unknown'), 1500);
  });
}

async function settingsSheet() {
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  const version = await swVersion();
  openSheet({
    title: 'Settings',
    body: `
      <label class="field"><span>Your name</span><input id="st-name" maxlength="20" placeholder="For the greeting" value="${esc(state.settings.name || '')}"></label>
      <label class="field"><span>Your emoji (required for shared sprints)</span>
        <input id="st-emoji" type="text" maxlength="160" autocomplete="off" spellcheck="false" placeholder="e.g. 🦊" aria-describedby="st-emoji-help" value="${esc(state.settings.emoji || '')}">
      </label>
      <p class="muted small" id="st-emoji-help">Type one emoji using your device's emoji keyboard, paste it, or choose one from the library.</p>
      <button type="button" class="btn ghost block" id="st-emoji-library">Emoji library</button>
      <label class="field"><span>Currency</span><select id="st-cur">${CURRENCIES.map((c) => `<option ${c === state.settings.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="st-sound" ${state.settings.sound !== false ? 'checked' : ''}><span>🔊 Sound effects</span></label>
      <div class="sheet-actions"><button class="btn primary grow" id="st-save">Save</button></div>
      <button class="btn ghost block" id="st-firebase">Firebase connection${shared ? ' (configured)' : ''}</button>
      <span class="lbl">Your data</span>
      <div class="card info-card">
        <p class="small">💾 Stored on this device in IndexedDB${persisted ? ' · <span class="pos">protected from auto-cleanup</span>' : ''}${est ? ` · ${(est.usage / 1024).toFixed(0)} KB used` : ''}.</p>
        <p class="small muted">App updates never touch your data. Export a backup now and then — it's your safety net if you switch phones.</p>
      </div>
      <div class="two">
        <button class="btn ghost" id="st-export">⬇️ Export backup</button>
        <label class="btn ghost file-btn">⬆️ Import backup<input type="file" id="st-import" accept="application/json,.json" hidden></label>
      </div>
      <label class="btn ghost file-btn">Import shared sprint history<input type="file" id="st-history" accept="application/json,.json" hidden></label>
      <button type="button" class="btn danger-ghost block" id="st-clear-sprint">Clear current sprint</button>
      <button type="button" class="btn danger-ghost block" id="st-wipe">Clear local data (IndexedDB)</button>
      <span class="lbl">App</span>
      <button class="btn ghost block" id="st-update">🔄 Check for update</button>
      <p class="muted small center">SprintSaver v${esc(version)} · works offline</p>`,
    onMount: (el, close) => {
      const emojiInput = $('#st-emoji', el), libraryButton = $('#st-emoji-library', el);
      libraryButton.onclick = () => emojiLibrary({
        onSelect: (emoji) => { emojiInput.value = emoji; },
        onClose: () => libraryButton.focus({ preventScroll: true }),
      });
      $('#st-firebase', el).onclick = () => { close(); firebaseSheet(); };
      $('#st-clear-sprint', el).onclick = async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await clearCurrentSprint(button);
        } finally {
          button.disabled = false;
        }
      };
      $('#st-save', el).onclick = async () => {
        const entered = emojiInput.value.trim();
        const emoji = entered ? parseEmoji(entered) : '';
        if (emoji === null || emoji.length > 160) {
          emojiInput.focus();
          return toast('Enter one emoji or choose one from the library', { type: 'warn' });
        }
        const settings = { ...state.settings, name: $('#st-name', el).value.trim(), emoji, currency: $('#st-cur', el).value, sound: $('#st-sound', el).checked };
        if (shared && (!settings.name || !settings.emoji)) return toast('Shared mode requires a name and emoji', { type: 'warn' });
        if (shared?.pending.length && settings.currency !== state.settings.currency) return toast('Sync queued changes before changing currency', { type: 'warn' });
        try {
          await DB.setMeta('settings', settings);
          await load();
          close(); render(); sfx('coin'); toast('Settings saved', { type: 'success' });
        } catch (err) { toast(`Could not save settings: ${errorText(err)}`, { type: 'danger' }); }
      };
      // Preview the sound without committing the setting until Save.
      $('#st-sound', el).onchange = (e) => { if (e.target.checked) { setSound(true); sfx('coin'); setSound(state.settings.sound !== false); } };
      $('#st-export', el).onclick = async () => {
        const data = await DB.exportAll();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        downloadFile(blob, `sprintsaver-backup-${today()}.json`);
        toast('Backup downloaded', { type: 'success' });
      };
      $('#st-history', el).onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';
        try {
          if (file.size > 4_000_000) throw new Error('The sprint file is too large.');
          await importHistory(readSprintFile(JSON.parse(await file.text())));
          close();
        } catch (err) { toast(`Import failed: ${errorText(err)}`, { type: 'danger', duration: 4500 }); }
      };
      $('#st-import', el).onchange = async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!(await confirmSheet({ title: 'Replace all data?', message: `Import ${data.sprints?.length || 0} sprints and ${data.expenses?.length || 0} expenses. Current data on this device will be replaced.`, ok: 'Import', danger: true }))) return;
          await DB.importAll(data);
          await load();
          state.viewId = null; close();
          await render({ celebrate: false });
          toast('Backup restored ✨', { type: 'success' });
        } catch (err) { toast(`Import failed: ${esc(err.message)}`, { type: 'danger', duration: 4500 }); }
      };
      $('#st-update', el).onclick = async () => {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (!reg) return toast('Updates are available once installed from the web', { type: 'warn' });
        await reg.update().catch(() => {});
        if (reg.waiting) showUpdate(reg.waiting);
        else if (!reg.installing && !updateWorker) toast("You're on the latest version ✓", { type: 'success' });
      };
      $('#st-wipe', el).onclick = async () => {
        if (!(await confirmSheet({
          title: 'Clear all local data?',
          message: 'This permanently deletes your local sprints, expenses, items, settings, and unsynced changes. It disconnects this device without deleting anything from Firebase. Export a backup first if needed.',
          ok: 'Clear local data',
          danger: true,
        }))) return;
        if (sharedBusy) return toast('Wait for the current sync to finish', { type: 'warn' });
        const ok = await sharedAction(async () => {
          await DB.clearAll();
          localStorage.removeItem(FIREBASE_CONFIG);
          shared?.unsubscribeNotifications();
          shared = null;
        }, { refreshView: false });
        if (ok) location.reload();
      };
    },
  });
}

/* ------------------------------- achievements -------------------------------- */
let splashDone;
const splashGone = new Promise((resolve) => { splashDone = resolve; });

async function checkAchievements(g, celebrate) {
  const unlocked = g.badges.filter((b) => b.unlocked);
  if (g.level <= state.lastLevel && unlocked.every((b) => state.seenBadges.includes(b.id))) return;
  let record;
  try {
    record = await DB.recordGameProgress(unlocked.map((b) => b.id), g.level);
  } catch (err) {
    toast(`Could not save achievement progress: ${errorText(err)}`, { type: 'warn', duration: 4500 });
    return;
  }
  state.seenBadges = record.badges;
  state.lastLevel = record.level;
  if (!celebrate) return;
  const fresh = unlocked.filter((b) => record.fresh.includes(b.id));
  const levelUp = record.levelUp;
  if (!fresh.length && !levelUp) return;
  await splashGone;
  if (levelUp) {
    spotlight({
      kind: 'level', eyebrow: 'LEVEL UP!', label: `Level up! You're now level ${g.level}, ${g.name}`,
      art: `<div class="lvl-hex"><small>LEVEL</small><b>${g.level}</b></div>`,
      title: esc(g.name),
      sub: `${g.toNext.toLocaleString()} XP to level ${g.level + 1}. Keep stacking those savings!`,
      onShow: () => { sfx('levelup'); haptic([20, 40, 20, 40, 80]); confetti({ count: 220, cannons: true }); },
    });
  }
  if (fresh.length) {
    const one = fresh.length === 1;
    const bonus = badgeXp(sum(fresh, (b) => b.xp));
    const summary = one ? fresh[0].desc
      : fresh.slice(0, 3).map((b) => b.name).join(' · ') + (fresh.length > 3 ? ` · and ${fresh.length - 3} more` : '');
    spotlight({
      kind: 'badge', eyebrow: one ? 'NEW BADGE!' : 'NEW BADGES!', label: `Unlocked ${one ? fresh[0].name : `${fresh.length} badges`}. ${bonus}`,
      art: fresh.slice(0, 3).map((b) => `<span class="medal xl"><span class="medal-ico">${b.icon}</span></span>`).join(''),
      title: one ? esc(fresh[0].name) : `${fresh.length} badges unlocked`,
      sub: `<b class="badge-xp">${bonus}</b><br>${esc(summary)}`,
      onShow: () => { sfx('badge'); haptic([15, 30, 15]); confetti({ count: 120, y: 0.4 }); },
    });
  }
}

async function checkCompletedSprints(id = null) {
  const celebrated = await DB.getMeta('celebrated', []);
  const fresh = sprintsAsc().filter((s) => (!id || s.id === id) && status(s) === 'completed' && !celebrated.includes(s.id));
  if (!fresh.length) return;
  await DB.setMeta('celebrated', [...celebrated, ...fresh.map((s) => s.id)]);
  await splashGone;
  // Finishing a sprint usually also levels up / unlocks badges: let those spotlights play first
  // so the star reveal isn't hidden behind them.
  await spotlightIdle();
  const s = fresh[fresh.length - 1], st = stats(s);
  const won = st.remaining >= 0;
  const stars = starCount(st);
  const hasLive = state.sprints.some((x) => status(x) !== 'completed');
  const timers = [];
  openSheet({
    title: won ? 'Stage cleared!' : 'Sprint complete',
    cls: 'compact',
    body: `<div class="celebrate">
        <div class="celebrate-rays" aria-hidden="true"></div>
        <div class="celebrate-ico">${won ? '🏆' : '💪'}</div>
        ${starsHtml(stars, 'xl')}
        <h2>${won ? `You saved ${money(st.remaining)}!` : `Over by ${money(-st.remaining)}`}</h2>
        <p class="muted">${esc(s.name)}${s.endedManually ? ` · Ended ${fmtD(s.end)}` : ''} · ${won ? `${Math.round(st.rate * 100)}% of your budget stayed in your pocket.` : 'Every pro has an off-sprint. Next one is yours.'}</p>
        <ul class="objectives">${objectives(st).map((o) => `<li class="${o.done ? 'done' : ''}"><i aria-hidden="true">${o.done ? '✓' : '✕'}</i>${o.label}</li>`).join('')}</ul>
        <div class="mini-stats"><div><small>Spent</small><b>${money(st.spent)}</b></div><div><small>Items in limit</small><b>${st.items.filter((i) => i.planned && i.state !== 'over').length}/${st.items.filter((i) => i.planned).length}</b></div><div><small>No-spend days</small><b>${st.noSpendDays}</b></div></div>
        <p class="small ${st.unplannedTotal ? 'unp-txt' : 'pos'}">${st.unplannedTotal ? `🎲 ${money(st.unplannedTotal)} unplanned across ${st.unplannedGroups.length} title${st.unplannedGroups.length === 1 ? '' : 's'}` : '🧭 Zero unplanned spending — no surprises!'}</p>
      </div>
      <div class="sheet-actions">${hasLive ? '<button class="btn primary grow" data-c="ok">Nice!</button>' : '<button class="btn primary grow" data-c="next">Start next sprint 🚀</button>'}</div>`,
    onMount: (el, close) => {
      $$('[data-c]', el).forEach((b) => (b.onclick = () => { close(); if (b.dataset.c === 'next') setTimeout(() => sprintSheet(null, { template: s }), 60); }));
      // Chime + buzz as each star lands (matches the CSS star delays).
      for (let i = 0; i < stars; i++) timers.push(setTimeout(() => { sfx('star', i); haptic(18); }, reduceMotion() ? 0 : 780 + i * 380));
      if (won) timers.push(setTimeout(() => {
        confetti({ count: 220, cannons: true }); coinBurst($('.celebrate-ico', el), { n: 14 }); sfx('coin');
      }, reduceMotion() ? 0 : 780 + stars * 380));
    },
    onClose: () => timers.forEach(clearTimeout),
  });
}

function badgeSheet(id) {
  const b = game().badges.find((x) => x.id === id);
  if (!b) return;
  openSheet({
    title: b.unlocked ? 'Badge earned' : 'Locked badge',
    cls: 'compact',
    body: `<div class="badge-show ${b.unlocked ? 'on' : ''}">
        <span class="medal xl"><span class="medal-ico">${b.icon}</span>${b.unlocked ? '' : '<span class="medal-lock" aria-hidden="true">🔒</span>'}</span>
        <h2>${esc(b.name)}</h2>
        <p class="muted">${esc(b.desc)}</p>
        <p class="badge-xp">${badgeXp(b.xp)} ${b.unlocked ? 'earned' : 'reward'}</p>
        <span class="chip ${b.unlocked ? 'status-active' : ''}">${b.unlocked ? 'Earned' : `Progress: ${badgeProgress(b)}`}</span>
      </div>`,
  });
  if (b.unlocked) { sfx('badge'); haptic(12); } else sfx('tab');
}

/* ---------------------------------- actions ---------------------------------- */
const actions = {
  'add-expense': (d) => { sfx('pop'); expenseSheet({ catId: d.cat }); },
  'edit-expense': (d) => expenseSheet({ id: d.id }),
  'all-tx': (d) => allTxSheet(d.id),
  'add-unplanned': () => { sfx('pop'); expenseSheet({ unplanned: true }); },
  'unp-group': (d) => unplannedGroupSheet(d.key),
  'plan-unp': (d) => planUnplanned(d.key),
  'new-sprint': () => sprintSheet(null, { cloud: !!shared }),
  'edit-sprint': (d) => sprintSheet(sprintById(d.id)),
  'end-sprint': (d) => endSprint(d.id),
  'dup-sprint': (d) => sprintSheet(null, { template: sprintById(d.id), cloud: !!shared }),
  'sprint-menu': (d) => sprintMenu(d.id),
  'switch-sprint': () => switchSprintSheet(),
  'new-cat': () => categorySheet(),
  'edit-cat': (d) => categorySheet(state.categories.find((c) => c.id === d.id)),
  'emoji-library': () => emojiLibrary(),
  badge: (d) => badgeSheet(d.id),
  settings: () => settingsSheet(),
  firebase: () => firebaseSheet(),
  'view-shared': () => showNewShared(),
  tab: (d) => setTab(d.tab),
  'stats-focus': (d) => { state.statsId = d.id; sfx('tab'); render({ animate: false }); },
};

function setTab(tab) {
  if (tab === state.tab) return;
  const dir = Math.sign(TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(state.tab));
  state.tab = tab;
  haptic(5); sfx('tab');
  render({ animate: !stableTabMotion.matches, dir });
  scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab[data-tab]');
  if (tab) return setTab(tab.dataset.tab);
  const el = e.target.closest('[data-act]');
  if (!el || el.closest('.sheet')) return;
  actions[el.dataset.act]?.(el.dataset, el);
});
// Non-button elements acting as buttons (e.g. the player card) respond to Enter/Space.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
});
addEventListener('resize', () => moveTabGlow(true));
const topbar = $('.topbar');
addEventListener('scroll', () => topbar.classList.toggle('scrolled', scrollY > 8), { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    dirty();
    if (shared?.client && hasProfile() && navigator.onLine) void refreshShared();
    render({ animate: false });
  }
});

/* ------------------------------ service worker ------------------------------- */
let updateWorker = null;
let updateToastRemove = null;
let updateStarted = false;

function showUpdate(worker) {
  if (!worker || updateWorker === worker || updateStarted) return;
  updateWorker = worker;
  updateToastRemove = toast('✨ A new version of SprintSaver is ready', {
    type: 'gold', action: 'Update', duration: 0,
    onAction: () => {
      if (updateStarted) return;
      updateStarted = true;
      updateToastRemove?.();
      toast('Updating… your data stays safe 🔒', { type: 'success', duration: 2200 });
      worker.postMessage({ type: 'SKIP_WAITING' });
    },
  });
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  let refreshing = false;
  // The very first install also claims this page; only an update replacing an existing worker should reload.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; return; }
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
      });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((err) => console.warn('SW registration failed', err));
}

/* ----------------------------------- boot ------------------------------------ */
const RIPPLE = '.btn, .tab, .item-card, .tx, .cat-row, .menu button, .pick, .mini, .unp-row, .icon-btn, button.card, .level-card, .segmented button, .emoji-grid button, .badge, .link, .toast button';

function hideSplash() {
  const sp = $('#splash');
  if (!sp) return splashDone();
  sp.classList.add('hide');
  setTimeout(() => { sp.remove(); splashDone(); }, reduceMotion() ? 0 : 450);
}

(async function init() {
  initFx({ rippleSelector: RIPPLE });
  try {
    await load();
  } catch (err) {
    hideSplash();
    view.innerHTML = `<section class="card pad"><h2>Storage unavailable</h2><p class="muted">${esc(err.message || err)}. Private browsing can block IndexedDB.</p></section>`;
    return;
  }
  try {
    const config = localStorage.getItem(FIREBASE_CONFIG);
    if (config) {
      shared = new SharedStore(parseFirebaseConfig(config));
      await shared.loadLocal();
      useCatalog();
      addSharedToState();
      if (shared.active?.currency === state.settings.currency) state.viewId = shared.active.sprint.id;
    }
  } catch (err) {
    sharedError = `Could not load the Firebase connection: ${err?.message || err || 'Unknown error'}`;
  }
  // Keep the splash up briefly so the logo animation reads, then reveal the app as it animates in.
  if (!reduceMotion()) await new Promise((r) => setTimeout(r, Math.max(0, 700 - performance.now())));
  const progressSaved = render();
  hideSplash();
  registerSW();
  navigator.storage?.persist?.().catch(() => {});
  if (sharedError) toast(esc(sharedError), { type: 'warn', duration: 5000 });
  if (shared && !hasProfile()) toast('Save your name and emoji in Settings to sync shared sprints', { type: 'warn' });
  if (shared && hasProfile()) {
    void refreshShared();
    addEventListener('online', () => {
      void refreshShared();
      if (shared.pending.length) scheduleSync();
    });
  }
  await progressSaved;
  await checkCompletedSprints();
  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'add') {
    history.replaceState(null, '', location.pathname);
    await splashGone;
    setTimeout(() => expenseSheet(), 300);
  }
})();
