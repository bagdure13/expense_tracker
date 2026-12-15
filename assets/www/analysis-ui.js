// The Analysis page: daily / weekly / monthly / yearly views, savings goal, limits and the green-to-red heatmap.
import { level } from './analysis.js';

export async function analysisView(h, period = 'daily', value) {
  const { api, money, esc, today, monthName, shiftMonth, catOf, badge, txRow, view, toast, empty, rerender } = h;
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(period)) period = 'daily';
  const yearly = period === 'yearly';
  const nowMonth = today().slice(0, 7);
  if (yearly ? !/^\d{4}$/.test(value ?? '') : !/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '')) value = yearly ? nowMonth.slice(0, 4) : nowMonth;
  const month = yearly ? `${value}-01` .slice(0, 7) : value;
  const year = value.slice(0, 4);
  const dayLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

  const tabs = `<div class="seg tabs">${[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']]
    .map(([k, label]) => `<a href="#analysis/${k}/${k === 'yearly' ? year : yearly ? `${year}-${year === nowMonth.slice(0, 4) ? nowMonth.slice(5) : '01'}` : month}" class="${k === period ? 'on' : ''}">${label}</a>`).join('')}</div>`;
  const picker = yearly
    ? `<div class="monthnav"><button data-go="#analysis/yearly/${Number(year) - 1}" aria-label="Previous year">‹</button><div class="yearlabel">${year}</div><button data-go="#analysis/yearly/${Number(year) + 1}" aria-label="Next year">›</button></div>`
    : `<div class="monthnav"><button data-go="#analysis/${period}/${shiftMonth(month, -1)}" aria-label="Previous month">‹</button>
        <input type="month" id="month" value="${month}" aria-label="Month"><button data-go="#analysis/${period}/${shiftMonth(month, 1)}" aria-label="Next month">›</button></div>`;

  const ratesTable = (inc, exp, withMonth, days) => {
    const cols = (r) => `<td>${money(r.total)}</td>${withMonth ? `<td>${money(r.perMonth)}</td>` : ''}<td>${money(r.perWeek)}</td><td>${money(r.perDay)}</td>`;
    const group = (name, part, cls) => `<tr class="grp"><td colspan="${withMonth ? 5 : 4}">${name}</td></tr>
      ${part.rows.map((r) => `<tr><td>${esc(r.icon)} ${esc(r.name)}${r.fixed ? ' <small>fixed bill</small>' : ''}</td>${cols(r)}</tr>`).join('') || `<tr><td colspan="${withMonth ? 5 : 4}" class="muted">Nothing added</td></tr>`}
      <tr class="sum ${cls}"><td>Total</td>${cols(part.total)}</tr>`;
    return `<h2>How earnings and spending divide</h2><div class="card tablecard"><div class="scroll"><table class="rates">
      <thead><tr><th></th><th>Total</th>${withMonth ? '<th>Per month</th>' : ''}<th>Per week</th><th>Per day</th></tr></thead>
      <tbody>${group('Earnings', inc, 'in')}${group('Spending', exp, 'out')}</tbody></table></div>
      <p class="muted">Divided evenly across the days.</p></div>`;
  };
  const pdfButton = `<button type="button" id="pdf" class="wide">📄 Download PDF report for ${yearly ? year : monthName(month)}</button>`;

  // ---------- Yearly ----------
  if (yearly) {
    const y = await api(`/analysis/year/${year}/${today()}`);
    const MONTH = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'short' });
    const totalIncome = y.incomeRows.total.total, totalSpent = y.expenseRows.total.total;
    return {
      title: 'Analysis',
      html: `${tabs}${picker}
        <div class="grid">${`<div class="card stat"><small>💰 Earned in ${year}</small><strong class="in">${money(totalIncome)}</strong></div>
          <div class="card stat"><small>🧾 Spent in ${year}</small><strong class="out">${money(totalSpent)}</strong></div>
          <div class="card stat wide"><small>🐷 Saved in ${year}</small><strong class="${y.saved < 0 ? 'out' : ''}">${money(y.saved)}</strong></div>`}</div>
        <h2>Month by month</h2><p class="muted">Tap a month for details.</p>
        <div class="monthgrid">${y.months.map((m) => {
          const cls = m.empty || m.state === 'future' || m.income === 0 ? 'hf' : level(m.ratio);
          return `<a class="monthtile hc ${cls}" href="#analysis/monthly/${m.month}"><b>${MONTH(m.month)}</b><span>${m.empty ? 'No data' : `Saved ${money(m.saved)}`}</span></a>`;
        }).join('')}</div>
        ${ratesTable(y.incomeRows, y.expenseRows, true, y.months.reduce((s, m) => s + new Date(Number(year), Number(m.month.slice(5)), 0).getDate(), 0))}${pdfButton}`,
      bind: () => wire(),
    };
  }

  // ---------- Daily / weekly / monthly ----------
  const a = await api(`/analysis/month/${month}/${today()}`);
  const cats = await api('/categories');
  const heatClass = (item) => (a.noIncome || item.state === 'future' ? 'hf' : level(item.ratio));

  const formula = a.noIncome
    ? 'Add this month\'s income to see daily and weekly limits.'
    : a.goalTooHigh
      ? `Goal + fixed bills is ${money(-a.free)} more than income. Lower the goal.`
      : `${money(a.income)} − ${money(a.goal)} goal − ${money(a.fixedTotal)} bills = <b>${money(a.free)}</b> free, or <b>${money(a.baseDaily)}</b>/day · <b>${money(a.baseWeekly)}</b>/week.`;
  // The editor (input + fixed bills) stays collapsed once a goal is saved for this exact month;
  // "Edit" reopens it. A month with no goal of its own (inherited or never set) opens straight away.
  const goalCard = `<div class="card goalcard">
    <div class="goalsummary"><div><small>🎯 Savings goal, ${monthName(month)}</small><b>${money(a.goal)}</b></div>
      <button type="button" id="editGoal">${a.goalExplicit ? 'Edit' : 'Set'}</button></div>
    <p class="formula ${a.goalTooHigh ? 'out' : 'muted'}">${formula}</p>
    <div id="goalForm" ${a.goalExplicit ? 'hidden' : ''}>
      <div class="goalrow"><span>₹</span><input id="goal" type="number" inputmode="decimal" min="0" step="1" placeholder="Amount" value="${a.goal || ''}"><button type="button" class="primary" id="saveGoal">Save</button></div>
      <details><summary>Fixed bills (${a.fixedIds.length})</summary>
        <p class="muted">Spread evenly across the days instead of counting as one day.</p>
        <div class="checks">${cats.filter((c) => c.kind === 'expense' && !c.archived).map((c) => `<label><input type="checkbox" data-fixed="${c.id}" ${a.fixedIds?.includes(c.id) ? 'checked' : ''}><span>${esc(c.icon)} ${esc(c.name)}</span></label>`).join('')}</div></details>
    </div></div>`;

  const status = (cls, title, big, ratio, text) => `<div class="card status ${cls}"><small>${title}</small><strong>${big}</strong>
    <div class="bar"><i style="width:${Math.min(100, ratio * 100)}%"></i></div><p>${text}</p></div>`;
  const verdict = (cls, text) => `<div class="card note ${cls}">${text}</div>`;
  const now = a.now;
  let cards = '';
  if (now && !a.noIncome && !a.goalTooHigh) {
    if (period === 'daily') {
      const t = now.today, left = t.allowed - t.spent;
      cards += status(left < 0 ? 'bad' : 'ok', `Today, ${dayLabel(t.date)}`, left < 0 ? `Over by ${money(-left)}` : `${money(left)} left to spend`, t.allowed > 0 ? t.spent / t.allowed : t.spent > 0 ? 1 : 0,
        `${money(t.spent)} of ${money(t.allowed)} limit`);
      const y = now.yesterday;
      if (y) {
        const diff = y.allowed - y.spent;
        cards += diff >= 0
          ? verdict('ok', `🎉 Yesterday: ${money(diff)} under limit. Today's limit: ${money(t.allowed)}.`)
          : verdict('bad', `⚠️ Yesterday: ${money(-diff)} over limit. Today's limit: ${money(t.allowed)}.`);
      }
      if (now.tomorrowAllowed !== null) cards += verdict('info', `Tomorrow's limit so far: <b>${money(now.tomorrowAllowed)}</b>`);
    }
    if (period === 'weekly') {
      const w = now.week, left = w.allowed - w.spent;
      cards += status(left < 0 ? 'bad' : 'ok', `This week (days ${w.from} to ${w.to})`, left < 0 ? `Over by ${money(-left)}` : `${money(left)} left this week`, w.allowed > 0 ? w.spent / w.allowed : w.spent > 0 ? 1 : 0,
        `${money(w.spent)} of ${money(w.allowed)} limit`);
      cards += left < 0 ? verdict('bad', `⚠️ ${money(-left)} over this week's limit.`)
        : verdict('ok', `🎉 Within limit, ${money(left)} to spare.`);
      if (now.nextWeekAllowed !== null) cards += verdict('info', `Next week's limit: <b>${money(now.nextWeekAllowed)}</b>`);
    }
    if (period === 'monthly') {
      cards += now.aheadBy >= 0
        ? verdict('ok', `🎉 ${money(now.aheadBy)} ahead of plan. Projected saving: <b>${money(now.projectedSaving)}</b> (goal ${money(a.goal)}).`)
        : verdict('bad', `⚠️ ${money(-now.aheadBy)} behind plan. Projected saving: <b>${money(now.projectedSaving)}</b> (goal ${money(a.goal)}).`);
    }
  }
  if (a.phase === 'past' && !a.noIncome && period === 'monthly') {
    cards += a.goalReached
      ? verdict('ok', `🎉 Saved ${money(a.saved)}, ${money(a.saved - a.goal)} over your goal.`)
      : verdict('bad', `Saved ${money(a.saved)}, ${money(a.goal - a.saved)} short of your goal.`);
  }

  let body = '';
  if (period === 'daily') {
    const offset = (new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).getDay() + 6) % 7;
    const weeks = Math.ceil((offset + a.days) / 7);
    body = `<h2>Daily spending</h2><p class="muted">Tap a day to see what you spent.</p>
      <div class="card heatcard"><div class="heathead"><b>${monthName(month)}</b><span>${a.days} days · spent ${money(a.spent)}</span></div>
        <div class="heat" style="--weeks:${weeks}">${a.daysList.map((d) => `<button type="button" class="hc ${heatClass(d)} ${d.state === 'today' ? 'today' : ''}" data-day="${d.day}" ${d.day === 1 ? `style="grid-row:${offset + 1}"` : ''} aria-label="${dayLabel(d.date)}">${d.day}</button>`).join('')}</div>
        <div id="detail" class="detail"></div></div>`;
  } else if (period === 'weekly') {
    body = `<h2>Weekly spending, ${monthName(month)}</h2><p class="muted">Tap a week for details.</p>
      ${a.weeks.map((w) => `<button type="button" class="card weektile" data-week="${w.n}"><i class="hc ${heatClass(w)}"></i>
        <span class="body"><b>Week ${w.n}</b> <small>days ${w.from} to ${w.to}</small><div class="bar"><i style="width:${Math.min(100, w.ratio * 100)}%"></i></div>
        <small>Spent ${money(w.spent)} of ${money(w.allowed)}</small></span>
        <span class="amt ${w.state === 'future' || a.noIncome ? 'muted' : w.spent > w.allowed ? 'out' : 'in'}">${w.state === 'future' ? 'Coming up' : a.noIncome ? '' : w.spent > w.allowed ? `Over ${money(w.spent - w.allowed)}` : `Under ${money(w.allowed - w.spent)}`}</span></button>`).join('')}
      <div id="detail"></div>`;
  } else {
    body = `<h2>${monthName(month)} summary</h2>
      <div class="grid"><div class="card stat"><small>💰 Income</small><strong class="in">${money(a.income)}</strong></div><div class="card stat"><small>🧾 Spent</small><strong class="out">${money(a.spent)}</strong></div>
        <div class="card stat"><small>🐷 Saved</small><strong class="${a.saved < 0 ? 'out' : ''}">${money(a.saved)}</strong></div><div class="card stat"><small>🎯 Goal</small><strong>${money(a.goal)}</strong></div></div>`;
  }
  const rates = ratesTable(a.incomeRows, a.expenseRows, false, a.days);

  // Details shown after tapping a day or a week.
  const entryList = (items) => items.length ? `<div class="list">${items.map((t) => txRow({ ...t })).join('')}</div>` : '<p class="muted">No spending on this day.</p>';
  const dayDetail = (d) => {
    const over = d.spent > d.allowed;
    const note = d.state === 'future' ? 'Upcoming day.' : a.noIncome ? '' : over ? `<span class="out">Over the limit by ${money(d.spent - d.allowed)}</span>` : `<span class="in">Within the limit, ${money(d.allowed - d.spent)} to spare</span>`;
    return `<h3>${dayLabel(d.date)}</h3><div class="big">${money(d.spent)}</div>
      <p class="sub">spent on everyday items · limit ${money(d.allowed)}</p><p>${note}</p>
      ${a.fixedTotal ? `<p class="sub">Fixed bills share for the day: ${money(a.fixedTotal / a.days)}</p>` : ''}${entryList(d.entries)}`;
  };
  const weekDetail = (w) => `<div class="card"><h3>Week ${w.n}, days ${w.from} to ${w.to}</h3>${a.daysList.filter((d) => d.day >= w.from && d.day <= w.to).map((d) => `
    <div class="row"><i class="hc small ${heatClass(d)}"></i><span class="body">${dayLabel(d.date)}<small>limit ${money(d.allowed)}</small></span><span class="amt">${money(d.spent)}</span></div>`).join('')}</div>`;

  return {
    title: 'Analysis',
    html: `${tabs}${picker}${goalCard}${cards}${body}${rates}${pdfButton}`,
    bind() {
      wire();
      const detail = view.querySelector('#detail');
      view.querySelectorAll('[data-day]').forEach((b) => {
        b.onclick = (e) => {
          view.querySelectorAll('[data-day]').forEach((x) => x.setAttribute('aria-pressed', x === b));
          detail.innerHTML = dayDetail(a.daysList[Number(b.dataset.day) - 1]);
          if (e.isTrusted) detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        };
      });
      view.querySelectorAll('[data-week]').forEach((b) => { b.onclick = () => { detail.innerHTML = weekDetail(a.weeks[Number(b.dataset.week) - 1]); detail.scrollIntoView({ block: 'nearest' }); }; });
      const todayCell = view.querySelector('[data-day].today') ?? view.querySelector('[data-day]');
      if (todayCell && period === 'daily' && a.phase === 'current') todayCell.click();
      view.querySelector('#editGoal').onclick = () => {
        view.querySelector('#goalForm').hidden = false;
        view.querySelector('#goal').focus();
      };
      view.querySelector('#saveGoal').onclick = async () => {
        try { await api(`/goal/${month}`, { method: 'PUT', body: { goal: view.querySelector('#goal').value || 0 } }); await rerender(); toast('Savings goal saved'); }
        catch (err) { toast(err.message); }
      };
      view.querySelectorAll('[data-fixed]').forEach((box) => {
        box.onchange = async () => {
          try { await api('/fixed', { method: 'PUT', body: { ids: [...view.querySelectorAll('[data-fixed]:checked')].map((x) => x.dataset.fixed) } }); await rerender(); toast('Fixed bills updated'); }
          catch (err) { toast(err.message); }
        };
      });
    },
  };

  function wire() {
    view.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { location.hash = b.dataset.go; }; });
    const input = view.querySelector('#month');
    if (input) input.onchange = (e) => e.target.value && (location.hash = `analysis/${period}/${e.target.value}`);
    view.querySelector('#pdf').onclick = () => h.downloadReport(yearly ? 'year' : 'month', yearly ? year : month);
  }
}
