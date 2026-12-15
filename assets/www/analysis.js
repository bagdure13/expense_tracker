// Pure calculations for the Analysis page (no screen code). Money is in paise inside, rupees on the way out.
const pad = (n) => String(n).padStart(2, '0');
export const daysInMonth = (month) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const daysInYear = (year) => ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365);
const rs = (p) => p / 100;

// How far a day, week or month is from its limit: 0 = nothing spent, 1 = exactly at the limit.
const ratioOf = (spent, limit) => (limit > 0 ? spent / limit : spent > 0 ? 2 : 0);

// Splits a total into per-day, per-week (and per-month for a year) amounts.
function rates(total, days, months) {
  const perDay = total / days;
  return { total: rs(total), perDay: rs(perDay), perWeek: rs(perDay * 7), perMonth: months ? rs(total / months) : undefined };
}

function rowsFor(list, cats, kind, days, months, fixedSet) {
  const sums = new Map();
  for (const t of list) if (cats[t.category]?.kind === kind) sums.set(t.category, (sums.get(t.category) ?? 0) + t.paise);
  const rows = [...sums].sort((a, b) => b[1] - a[1]).map(([id, total]) => ({
    id, icon: cats[id].icon, name: cats[id].name, fixed: fixedSet.has(id), ...rates(total, days, months),
  }));
  const all = [...sums.values()].reduce((s, v) => s + v, 0);
  return { rows, total: rates(all, days, months), paise: all };
}

/**
 * Budget rules for one month:
 *   free money = income - savings goal - fixed bills (rent, gym ... spread evenly, so they are not "daily spending")
 *   daily limit = free money / days.  Each day's limit is recalculated from what was spent on earlier days.
 */
export function analyseMonth({ transactions, cats, goal, goalInherited, goalExplicit = false, fixed, month, today }) {
  const D = daysInMonth(month);
  const fixedSet = new Set(fixed);
  const list = transactions.filter((t) => t.date.startsWith(month));
  const phase = today.slice(0, 7) === month ? 'current' : today.slice(0, 7) > month ? 'past' : 'future';
  const todayDay = phase === 'current' ? Number(today.slice(8)) : phase === 'past' ? D + 1 : 0;

  const income = list.filter((t) => cats[t.category]?.kind === 'income').reduce((s, t) => s + t.paise, 0);
  const expenses = list.filter((t) => cats[t.category]?.kind === 'expense');
  const spent = expenses.reduce((s, t) => s + t.paise, 0);
  const fixedTotal = expenses.filter((t) => fixedSet.has(t.category)).reduce((s, t) => s + t.paise, 0);
  const goalP = Math.round(goal * 100);
  const free = income - goalP - fixedTotal;
  const baseDaily = Math.max(free, 0) / D;

  const flex = Array(D + 2).fill(0);
  const entries = Array.from({ length: D + 2 }, () => []);
  for (const t of expenses) {
    const d = Number(t.date.slice(8));
    entries[d].push(t);
    if (!fixedSet.has(t.category)) flex[d] += t.paise;
  }
  const before = (d) => { let s = 0; for (let k = 1; k < d; k++) s += flex[k]; return s; }; // flexible spending on days before d
  const limitFrom = (d, count) => Math.max(free - before(d), 0) / (D - d + 1) * count;       // limit for `count` days starting at d

  const days = [];
  for (let d = 1; d <= D; d++) {
    const allowed = limitFrom(d, 1);
    const state = d < todayDay ? 'past' : d === todayDay ? 'today' : 'future';
    days.push({
      day: d, date: `${month}-${pad(d)}`, state, spent: rs(flex[d]), allowed: rs(allowed), plan: rs(baseDaily),
      ratio: ratioOf(flex[d], allowed), entries: entries[d].map((t) => ({ ...t, amount: rs(t.paise) })),
    });
  }

  const weeks = [];
  for (let a = 1, n = 1; a <= D; a += 7, n++) {
    const b = Math.min(a + 6, D), len = b - a + 1;
    let w = 0;
    for (let k = a; k <= b; k++) w += flex[k];
    const allowed = limitFrom(a, len);
    const state = b < todayDay ? 'past' : a <= todayDay && todayDay <= b ? 'current' : 'future';
    weeks.push({ n, from: a, to: b, len, state, spent: rs(w), allowed: rs(allowed), plan: rs(baseDaily * len), ratio: ratioOf(w, allowed) });
  }

  let now = null;
  if (phase === 'current') {
    const t = todayDay, td = days[t - 1], yd = t > 1 ? days[t - 2] : null;
    const wk = weeks.find((x) => x.state === 'current');
    const doneP = before(t + 1); // flexible spending up to and including today
    const nextWk = weeks[weeks.indexOf(wk) + 1];
    // Next week's limit assumes this week ends having used its whole limit (or what was already spent, if higher).
    const nextWeekAllowed = nextWk
      ? Math.max(free - before(wk.from) - Math.max(Math.round(wk.spent * 100), Math.round(wk.allowed * 100)), 0) / (D - wk.to) * nextWk.len
      : null;
    let ahead = 0;
    for (let k = 1; k < t; k++) ahead += baseDaily - flex[k];
    now = {
      day: t, today: td, yesterday: yd, week: wk,
      tomorrowAllowed: t < D ? rs(Math.max(free - doneP, 0) / (D - t)) : null,
      nextWeekAllowed: nextWeekAllowed === null ? null : rs(nextWeekAllowed),
      aheadBy: rs(ahead), projectedSaving: rs(goalP + ahead),
      savedSoFar: rs(income - spent),
    };
  }

  const done = phase === 'past';
  return {
    month, days: D, phase, goal, goalInherited, goalExplicit, fixedIds: [...fixed], income: rs(income), spent: rs(spent), fixedTotal: rs(fixedTotal),
    saved: rs(income - spent), free: rs(free), baseDaily: rs(baseDaily), baseWeekly: rs(baseDaily * 7),
    noIncome: income === 0, goalTooHigh: income > 0 && free < 0, goalReached: done ? income - spent >= goalP : null,
    daysList: days, weeks, now,
    incomeRows: rowsFor(list, cats, 'income', D, 0, fixedSet), expenseRows: rowsFor(list, cats, 'expense', D, 0, fixedSet),
  };
}

export function analyseYear({ transactions, cats, goalFor, fixed, year, today }) {
  const fixedSet = new Set(fixed);
  const list = transactions.filter((t) => t.date.startsWith(`${year}-`));
  const thisMonth = today.slice(0, 7);
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${pad(m)}`;
    const inMonth = list.filter((t) => t.date.startsWith(key));
    const income = inMonth.filter((t) => cats[t.category]?.kind === 'income').reduce((s, t) => s + t.paise, 0);
    const spent = inMonth.filter((t) => cats[t.category]?.kind === 'expense').reduce((s, t) => s + t.paise, 0);
    const goal = goalFor(key);
    const budget = income - Math.round(goal * 100);
    months.push({
      month: key, income: rs(income), spent: rs(spent), saved: rs(income - spent), goal,
      state: key < thisMonth ? 'past' : key === thisMonth ? 'current' : 'future',
      empty: income === 0 && spent === 0, ratio: ratioOf(spent, budget),
    });
  }
  const days = daysInYear(year);
  const income = rowsFor(list, cats, 'income', days, 12, fixedSet);
  const expense = rowsFor(list, cats, 'expense', days, 12, fixedSet);
  return { year, months, incomeRows: income, expenseRows: expense, saved: rs(income.paise - expense.paise) };
}

// Colour step for the scale: h0 nothing spent ... h4 right at the limit (brighter = more spent), h5 over the limit.
export function level(ratio) {
  if (ratio <= 0) return 'h0';
  if (ratio <= 0.4) return 'h1';
  if (ratio <= 0.7) return 'h2';
  if (ratio <= 0.9) return 'h3';
  if (ratio <= 1) return 'h4';
  return 'h5';
}
