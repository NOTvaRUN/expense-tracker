const LEVELS = ['Rookie', 'Penny Pincher', 'Smart Spender', 'Budget Ninja', 'Vault Keeper', 'Money Monk', 'Wealth Wizard', 'Savings Legend'];
const badge = (id, icon, name, desc, xp, metric, target = 1) => ({ id, icon, name, desc, xp, metric, target });

export const ACHIEVEMENT_TIERS = [
  { id: 'starter', name: 'Starter', badges: [
    badge('first', '🚀', 'Lift-off', 'Create your first sprint', 25, 'sprints'),
    badge('join-shared', '🤝', 'Team Player', 'Join your first shared sprint', 25, 'joined'),
    badge('log-shared', '🧾', 'Shared Ledger', 'Log an expense in a shared sprint', 50, 'contributed'),
    badge('log1', '🧾', 'First Entry', 'Log your first expense', 25, 'expenses'),
    badge('log10', '✍️', 'Tracker', 'Log 10 expenses', 50, 'expenses', 10),
    badge('finish1', '🏁', 'Finish Line', 'Finish your first sprint', 50, 'finished'),
    badge('planner', '🧩', 'Master Planner', 'Allocate 100% of a sprint budget', 50, 'fullyPlanned'),
    badge('nospend', '🧘', 'Zen Mode', 'Have 3 no-spend days in one sprint', 50, 'quietDays', 3),
    badge('under', '🛡️', 'Shield Up', 'Finish a sprint within budget', 75, 'wins'),
    badge('perfect', '🎯', 'Bullseye', 'Finish within budget without going over any item limit', 75, 'withinLimits'),
    badge('nosurprise', '🧭', 'No Surprises', 'Finish within budget with spending but no unplanned expenses', 75, 'noSurprises'),
    badge('save20', '💎', 'Diamond Hands', 'Save at least 20% of a finished sprint budget', 100, 'saved20'),
  ] },
  { id: 'skilled', name: 'Skilled', badges: [
    badge('log25', '🖊️', 'Paper Trail', 'Log 25 expenses', 125, 'expenses', 25),
    badge('log-shared3', '👥', 'Regular Contributor', 'Log expenses in 3 different shared sprints', 150, 'contributed', 3),
    badge('finish3', '🧱', 'Habit Builder', 'Finish 3 tracked sprints', 150, 'tracked', 3),
    badge('track7', '📅', 'Seven Dates', 'Log expenses on 7 different days in one sprint', 150, 'loggingDays', 7),
    badge('quiet7', '🌿', 'Quiet Week', 'Record 7 no-spend days in one finished tracked sprint', 150, 'trackedQuietDays', 7),
    badge('rainbow3', '🎨', 'Balanced Basket', 'Finish a tracked sprint within budget after spending in 3 planned items, all within their limits', 175, 'itemsUsed', 3),
    badge('buffer1', '☂️', 'Safety Net', 'Finish a tracked sprint within budget with both planned spend and unplanned spend covered by the buffer', 175, 'buffered'),
    badge('save50', '👑', 'Royal Saver', 'Save at least 50% of a finished sprint budget', 175, 'saved50'),
    badge('rebound1', '🔄', 'Comeback Kid', 'Save at least 20% in a tracked sprint immediately after overspending in a tracked sprint', 200, 'rebounds'),
    badge('save20x3', '💰', 'Savings Habit', 'Save at least 20% in 3 finished tracked sprints', 200, 'trackedSave20', 3),
    badge('streak3', '🔥', 'On Fire', 'Finish 3 sprints within budget in a row', 225, 'bestStreak', 3),
    badge('log100', '📒', 'Bookkeeper', 'Log 100 expenses', 225, 'expenses', 100),
    badge('lvl5', '⚡', 'Supercharged', 'Reach level 5', 250, 'level', 5),
  ] },
  { id: 'expert', name: 'Expert', badges: [
    badge('track14', '🗓️', 'Fortnight Files', 'Log expenses on 14 different days in one sprint', 300, 'loggingDays', 14),
    badge('quiet14', '🌙', 'Two Weeks of Calm', 'Record 14 no-spend days in one finished tracked sprint', 300, 'trackedQuietDays', 14),
    badge('log250', '🖋️', 'Ledger Keeper', 'Log 250 expenses', 350, 'expenses', 250),
    badge('rebound3', '🪃', 'Return to Form', 'Make 3 comebacks: save at least 20% in a tracked sprint right after overspending in a tracked sprint', 350, 'rebounds', 3),
    badge('buffer5', '⛱️', 'Stormproof', 'Finish 5 tracked sprints within budget with planned spend and unplanned spend covered by the buffer', 400, 'buffered', 5),
    badge('zero5', '🧹', 'Clean Sheets', 'Finish 5 tracked sprints within budget with no unplanned spend', 400, 'trackedNoSurprises', 5),
    badge('plan5', '📐', 'Blueprint Pro', 'Finish 5 tracked sprints fully allocated, with planned spending and without exceeding any limits', 400, 'trackedPlans', 5),
    badge('month30', '⏱️', 'Month in Check', 'Save at least 10% in a finished sprint of 30+ days with expenses on at least 10 different days', 450, 'monthWins'),
    badge('finish10', '⛰️', 'Long Game', 'Finish 10 tracked sprints', 450, 'tracked', 10),
    badge('save35x5', '🪙', 'Savings Engine', 'Save at least 35% in 5 finished tracked sprints', 500, 'trackedSave35', 5),
    badge('stars5', '🌟', 'Star Collector', 'Earn 3 stars with planned spending in 5 finished tracked sprints', 500, 'trackedStars', 5),
    badge('streak5', '🌋', 'Hot Streak', 'Finish 5 consecutive sprints within budget, all tracked', 550, 'trackedWinStreak', 5),
    badge('gold3', '🥇', 'Golden Triple', 'Earn 3 stars with planned spending in 3 consecutive tracked sprints', 600, 'trackedStarStreak', 3),
  ] },
  { id: 'legendary', name: 'Legendary', badges: [
    badge('track30', '🛰️', 'Always on Record', 'Log expenses on 30 different days in one sprint', 850, 'loggingDays', 30),
    badge('log1000', '📚', 'The Thousand', 'Log 1,000 expenses', 1000, 'expenses', 1000),
    badge('zero15', '🔮', 'No Plot Twists', 'Finish 15 tracked sprints within budget with no unplanned spend', 1000, 'trackedNoSurprises', 15),
    badge('buffer15', '🏰', 'Fortress Fund', 'Finish 15 tracked sprints within budget with planned spend and unplanned spend covered by the buffer', 1000, 'buffered', 15),
    badge('plan15', '🏛️', 'Architect', 'Finish 15 tracked sprints fully allocated, with planned spending and without exceeding any limits', 1000, 'trackedPlans', 15),
    badge('stars15', '🌌', 'Constellation', 'Earn 3 stars with planned spending in 15 finished tracked sprints', 1200, 'trackedStars', 15),
    badge('finish25', '🏔️', 'Summit Club', 'Finish 25 tracked sprints', 1200, 'tracked', 25),
    badge('save50x10', '🗝️', 'Half in the Vault', 'Save at least 50% in 10 finished tracked sprints', 1400, 'trackedSave50', 10),
    badge('quarter90', '🏃', 'Quarter Marathon', 'Save at least 20% in a finished sprint of 90+ days with expenses on at least 30 different days', 1500, 'quarterWins'),
    badge('year', '🪐', 'Full Orbit', 'Log expenses in 12 consecutive calendar months', 1600, 'monthStreak', 12),
    badge('streak10', '🐉', 'Unbreakable', 'Finish 10 consecutive sprints within budget, all tracked', 1800, 'trackedWinStreak', 10),
    badge('vault12', '🔒', 'Twelve Locks', 'Save at least 25% in 12 consecutive tracked sprints', 2000, 'trackedSaveStreak', 12),
    badge('gold7', '🏆', 'Hall of Fame', 'Earn 3 stars with planned spending in 7 consecutive tracked sprints', 2200, 'trackedStarStreak', 7),
  ] },
];

const BADGES = ACHIEVEMENT_TIERS.flatMap((tier) => tier.badges.map((b) => ({ ...b, tier: tier.id })));
const levelFor = (xp) => Math.floor((Math.sqrt(1 + (8 * xp) / 100) - 1) / 2) + 1;

export const objectives = (st) => [
  { label: 'Finish under budget', done: st.remaining >= 0 },
  { label: 'Keep every item in its limit', done: st.items.every((i) => i.state !== 'over') },
  { label: 'Save 20% or more of the budget', done: st.rate >= 0.2 },
];
export const starCount = (st) => objectives(st).filter((o) => o.done).length;

function longestRun(values) {
  let best = 0, run = 0, prev;
  for (const n of [...values].sort((a, b) => a - b)) {
    run = n === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = n;
  }
  return best;
}

export function gameProgress(sprints, expenseCount, earnedBadges, today, { joined = 0, contributed = 0 } = {}) {
  const m = {
    joined, contributed,
    sprints: sprints.length, expenses: expenseCount, finished: 0, fullyPlanned: 0,
    quietDays: 0, wins: 0, withinLimits: 0, noSurprises: 0, saved20: 0, saved50: 0, bestStreak: 0,
    loggingDays: 0, tracked: 0, trackedQuietDays: 0, itemsUsed: 0, buffered: 0, rebounds: 0,
    trackedSave20: 0, trackedSave35: 0, trackedSave50: 0, trackedNoSurprises: 0, trackedPlans: 0,
    monthWins: 0, quarterWins: 0, trackedStars: 0, trackedWinStreak: 0, trackedStarStreak: 0, trackedSaveStreak: 0,
  };
  const months = new Set();
  let baseXp = expenseCount * 2 + sprints.length * 25;
  let saved = 0, streak = 0, wins = 0, stars = 0, saves = 0, previousTrackedLoss = false;
  for (const st of sprints) {
    const { sprint, remaining, rate } = st;
    const fullPlan = sprint.budget > 0 && Math.abs(st.allocated - sprint.budget) < 0.01;
    if (fullPlan) m.fullyPlanned++;
    m.quietDays = Math.max(m.quietDays, st.noSpendDays);
    const dates = new Set();
    for (const e of st.expenses) {
      if (e.amount <= 0 || e.date < sprint.start || e.date > today || (sprint.end && e.date > sprint.end)) continue;
      dates.add(e.date);
      const [year, month] = e.date.slice(0, 7).split('-').map(Number);
      months.add(year * 12 + month);
    }
    m.loggingDays = Math.max(m.loggingDays, dates.size);
    if (st.status !== 'completed') continue;

    m.finished++;
    saved += remaining;
    const won = remaining >= 0;
    const inLimit = st.items.every((i) => i.state !== 'over');
    const noSurprises = st.spent > 0 && st.unplannedTotal === 0;
    if (won) {
      baseXp += 100 + Math.round(Math.max(0, rate) * 300);
      m.wins++;
      if (inLimit) m.withinLimits++;
      if (noSurprises) m.noSurprises++;
    }
    baseXp += 15 * st.items.filter((i) => i.planned && i.spent <= i.limit).length;
    streak = won ? streak + 1 : 0;
    m.bestStreak = Math.max(m.bestStreak, streak);
    if (rate >= 0.2) m.saved20++;
    if (rate >= 0.5) m.saved50++;

    const tracked = st.totalDays >= 7 && dates.size >= 3;
    const used = st.items.filter((i) => i.spent > 0).length;
    const threeStars = tracked && used > 0 && starCount(st) === 3;
    if (tracked) {
      m.tracked++;
      m.trackedQuietDays = Math.max(m.trackedQuietDays, st.noSpendDays);
      if (won && inLimit) {
        m.itemsUsed = Math.max(m.itemsUsed, used);
        if (fullPlan && used) m.trackedPlans++;
      }
      if (won && used && st.unplannedTotal > 0 && st.unplannedTotal <= st.buffer) m.buffered++;
      if (won && noSurprises) m.trackedNoSurprises++;
      if (rate >= 0.2) {
        m.trackedSave20++;
        if (previousTrackedLoss) m.rebounds++;
      }
      if (rate >= 0.35) m.trackedSave35++;
      if (rate >= 0.5) m.trackedSave50++;
      if (threeStars) m.trackedStars++;
    }
    if (st.totalDays >= 30 && dates.size >= 10 && rate >= 0.1) m.monthWins++;
    if (st.totalDays >= 90 && dates.size >= 30 && rate >= 0.2) m.quarterWins++;
    previousTrackedLoss = tracked && !won;
    wins = tracked && won ? wins + 1 : 0;
    stars = threeStars ? stars + 1 : 0;
    saves = tracked && rate >= 0.25 ? saves + 1 : 0;
    m.trackedWinStreak = Math.max(m.trackedWinStreak, wins);
    m.trackedStarStreak = Math.max(m.trackedStarStreak, stars);
    m.trackedSaveStreak = Math.max(m.trackedSaveStreak, saves);
  }
  m.monthStreak = longestRun(months);

  const earned = new Set(earnedBadges);
  const isEarned = (b) => earned.has(b.id) || m[b.metric] >= b.target;
  const rewardTotal = (badges) => badges.reduce((xp, b) => xp + (isEarned(b) ? b.xp : 0), 0);
  // Level badges can use other achievement XP, but cannot unlock themselves with their own reward.
  m.level = levelFor(baseXp + rewardTotal(BADGES.filter((b) => b.metric !== 'level')));
  const achievementXp = rewardTotal(BADGES);
  const xp = baseXp + achievementXp, level = levelFor(xp);
  const base = (100 * (level - 1) * level) / 2, next = (100 * level * (level + 1)) / 2;
  return {
    xp, achievementXp, level, name: LEVELS[Math.min(level - 1, LEVELS.length - 1)],
    progress: ((xp - base) / (next - base)) * 100, toNext: next - xp,
    streak, bestStreak: m.bestStreak, saved: Math.round(saved * 100) / 100, doneCount: m.finished,
    badges: BADGES.map((b) => {
      const unlocked = isEarned(b);
      return { ...b, unlocked, progress: unlocked ? b.target : m[b.metric] };
    }),
  };
}
