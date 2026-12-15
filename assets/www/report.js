// Builds the PDF report on the phone (jsPDF + AutoTable are bundled in vendor/).
import { level } from './analysis.js';

const LEVEL_FILL = { h0: [22, 27, 34], h1: [14, 68, 41], h2: [0, 109, 50], h3: [38, 166, 65], h4: [57, 211, 83], h5: [86, 248, 154] };
const BRAND = [0, 109, 50];
const GREEN = [15, 130, 70], RED = [200, 35, 60], GREY = [95, 100, 120];
const TYPE = { lent: 'Loan given', borrowed: 'Loan taken', lent_back: 'Friend paid back', repaid: 'I repaid' };

const number = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rs = (n) => `Rs. ${number.format(n)}`;
// The built-in PDF fonts cannot print emoji or the rupee sign, so text is limited to plain letters.
const plain = (s) => String(s ?? '').replace(/[^\x20-\x7E -ÿ]/g, '').replace(/\s+/g, ' ').trim();
const longDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
const fullDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const monthLong = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const monthShort = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const cell = (content, color, extra = {}) => ({ content, styles: { textColor: color, fontStyle: 'bold', ...extra } });
const heat = (ratio, content) => {
  const l = level(ratio);
  return { content, styles: { fillColor: LEVEL_FILL[l], textColor: ['h4', 'h5'].includes(l) ? [25, 20, 50] : [255, 255, 255], fontStyle: 'bold' } };
};
const result = (spent, allowed) => (spent <= allowed ? `Within limit, ${rs(allowed - spent)} to spare` : `Over limit by ${rs(spent - allowed)}`);

export async function makeReport(scope, value, { api, today }) {
  if (!window.jspdf) throw new Error('The PDF tool did not load. Please reopen the app.');
  const cats = Object.fromEntries((await api('/categories')).map((c) => [c.id, c]));
  const { transactions, loans } = await api(`/report/${scope === 'all' ? 'all' : value}`);
  const sum = (pred) => transactions.filter(pred).reduce((s, t) => s + Math.round(t.amount * 100), 0) / 100;
  const kind = (t) => cats[t.category]?.kind;
  const income = sum((t) => kind(t) === 'income'), spent = sum((t) => kind(t) === 'expense');
  const lent = sum((t) => t.category === 'lent'), borrowed = sum((t) => t.category === 'borrowed');
  const back = sum((t) => t.category === 'lent_back'), repaid = sum((t) => t.category === 'repaid');

  const title = scope === 'month' ? monthLong(value) : scope === 'year' ? `Year ${value}` : 'All time';
  const month = scope === 'month' ? await api(`/analysis/month/${value}/${today}`) : null;
  const year = scope === 'year' ? await api(`/analysis/year/${value}/${today}`) : null;

  const sections = [];
  // 1. Summary
  const summary = [['Total income', rs(income)], ['Total expenses', rs(spent)], ['Money saved (income minus expenses)', rs(income - spent)]];
  if (month) {
    const status = month.phase === 'past' ? (month.goalReached ? 'Goal reached' : 'Goal not reached')
      : month.phase === 'current' ? `In progress, on track to save about ${rs(month.now.projectedSaving)}` : 'Month has not started';
    summary.push(['Savings goal for the month', rs(month.goal)], ['Goal result', status]);
    summary.push(['Fixed bills (rent, gym, etc.)', rs(month.fixedTotal)], ['Daily spending limit', rs(month.baseDaily)], ['Weekly spending limit', rs(month.baseWeekly)]);
  }
  summary.push(['Loans given to friends', rs(lent)], ['Friends paid back', rs(back)], ['Loans taken from friends', rs(borrowed)], ['I repaid friends', rs(repaid)]);
  sections.push({ heading: 'Summary', head: [['Item', 'Amount']], body: summary, widths: { 1: { halign: 'right' } } });

  // 2. Income sources
  const pots = (await api('/pots')).filter((p) => scope === 'all' || p.date.startsWith(value));
  if (pots.length) {
    sections.push({
      heading: 'Income sources', head: [['Date', 'Source', 'Received', 'Spent from it', 'Left']],
      body: pots.slice().reverse().map((p) => [fullDate(p.date), plain(cats[p.category]?.name) + (p.note ? ` (${plain(p.note)})` : ''), rs(p.amount), rs(p.spent), cell(rs(p.left), p.left < 0 ? RED : GREEN)]),
      widths: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    });
  }

  // 3. Spending by category (with the per day / per week split when the period is known)
  const split = month ?? year;
  if (split) {
    const withMonth = Boolean(year);
    const rows = split.expenseRows.rows;
    const total = split.expenseRows.total;
    sections.push({
      heading: 'Spending by category', note: 'Per day and per week divide the total evenly over the whole period.',
      head: [['Category', 'Total', 'Share', ...(withMonth ? ['Per month'] : []), 'Per week', 'Per day']],
      body: [...rows.map((r) => [plain(r.name) + (r.fixed ? ' (fixed bill)' : ''), rs(r.total), `${total.total ? Math.round((r.total / total.total) * 100) : 0}%`, ...(withMonth ? [rs(r.perMonth)] : []), rs(r.perWeek), rs(r.perDay)]),
        [cell('Total', [0, 0, 0]), cell(rs(total.total), [0, 0, 0]), cell('100%', [0, 0, 0]), ...(withMonth ? [cell(rs(total.perMonth), [0, 0, 0])] : []), cell(rs(total.perWeek), [0, 0, 0]), cell(rs(total.perDay), [0, 0, 0])]],
      widths: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, { halign: 'right' }])),
    });
    const inc = split.incomeRows;
    if (inc.rows.length) {
      sections.push({
        heading: 'Income split', head: [['Source', 'Total', ...(withMonth ? ['Per month'] : []), 'Per week', 'Per day']],
        body: [...inc.rows.map((r) => [plain(r.name), rs(r.total), ...(withMonth ? [rs(r.perMonth)] : []), rs(r.perWeek), rs(r.perDay)]),
          [cell('Total', [0, 0, 0]), cell(rs(inc.total.total), [0, 0, 0]), ...(withMonth ? [cell(rs(inc.total.perMonth), [0, 0, 0])] : []), cell(rs(inc.total.perWeek), [0, 0, 0]), cell(rs(inc.total.perDay), [0, 0, 0])]],
        widths: Object.fromEntries([1, 2, 3, 4].map((i) => [i, { halign: 'right' }])),
      });
    }
  } else {
    const groups = new Map();
    for (const t of transactions.filter((x) => kind(x) === 'expense')) groups.set(t.category, (groups.get(t.category) ?? 0) + Math.round(t.amount * 100));
    if (groups.size) {
      sections.push({
        heading: 'Spending by category', head: [['Category', 'Total', 'Share']],
        body: [...groups].sort((a, b) => b[1] - a[1]).map(([id, p]) => [plain(cats[id].name), rs(p / 100), `${Math.round((p / 100 / spent) * 100)}%`]),
        widths: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      });
    }
  }

  // 4. Month: weekly and daily limits with colours; Year: month by month
  if (month && !month.noIncome) {
    const weeks = month.weeks.filter((w) => w.state !== 'future');
    if (weeks.length) {
      sections.push({
        heading: 'Weekly spending against limit', note: 'Limits are recalculated from earlier spending. Green means under the limit, red means over.',
        head: [['Week', 'Days', 'Spent', 'Limit', 'Result']],
        body: weeks.map((w) => [`Week ${w.n}`, `${w.from} to ${w.to}`, heat(w.ratio, rs(w.spent)), rs(w.allowed), result(w.spent, w.allowed)]),
        widths: { 2: { halign: 'right' }, 3: { halign: 'right' } },
      });
    }
    const days = month.daysList.filter((d) => d.state !== 'future');
    if (days.length) {
      sections.push({
        heading: 'Daily spending against limit', head: [['Day', 'Spent', 'Limit', 'Result']],
        body: days.map((d) => [longDay(d.date), heat(d.ratio, rs(d.spent)), rs(d.allowed), result(d.spent, d.allowed)]),
        widths: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      });
    }
  }
  if (year) {
    sections.push({
      heading: 'Month by month', head: [['Month', 'Income', 'Spent', 'Saved', 'Goal', 'Goal result']],
      body: year.months.filter((m) => !m.empty).map((m) => [monthShort(m.month), rs(m.income), rs(m.spent), cell(rs(m.saved), m.saved < 0 ? RED : GREEN), rs(m.goal),
        m.state === 'current' ? 'In progress' : m.income === 0 ? '-' : m.saved >= m.goal ? 'Reached' : 'Not reached']),
      widths: Object.fromEntries([1, 2, 3, 4].map((i) => [i, { halign: 'right' }])),
    });
  }

  // 5. Every entry
  if (transactions.length) {
    sections.push({
      heading: 'All entries', head: [['Date', 'Type', 'Category', 'Details', 'Amount']],
      body: transactions.map((t) => {
        const c = cats[t.category] ?? { name: '?', kind: 'expense', flow: 'out' };
        const details = [t.friend, t.note, t.paidFrom ? `paid from ${t.paidFrom}` : ''].map(plain).filter(Boolean).join('; ');
        const type = c.kind === 'loan' ? TYPE[t.category] : c.kind === 'income' ? 'Income' : 'Expense';
        return [fullDate(t.date), type, plain(c.name), details, cell(`${c.flow === 'in' ? '+' : '-'} ${rs(t.amount)}`, c.flow === 'in' ? GREEN : RED, { halign: 'right' })];
      }),
      widths: { 4: { halign: 'right' } }, columnWidths: { 3: 52 },
    });
  }
  const open = loans.filter((l) => Math.abs(l.owedToMe) > 0.004 || Math.abs(l.iOwe) > 0.004);
  if (open.length) {
    sections.push({
      heading: 'Loans with friends (all time balances)', head: [['Friend', 'Owes you', 'You owe']],
      body: open.map((l) => [plain(l.friend) || 'Friend', l.owedToMe > 0 ? rs(l.owedToMe) : '-', l.iOwe > 0 ? rs(l.iOwe) : '-']),
      widths: { 1: { halign: 'right' }, 2: { halign: 'right' } },
    });
  }

  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 14;
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('Expense Report', M, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
  doc.text(title, M, 22);
  doc.setFontSize(9);
  doc.text(`Created on ${fullDate(today)}`, W - M, 22, { align: 'right' });
  let y = 40;
  for (const s of sections) {
    if (y > H - 50) { doc.addPage(); y = 20; }
    doc.setTextColor(30, 30, 50); doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text(s.heading, M, y);
    if (s.note) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GREY); doc.text(s.note, M, y + 5); }
    const columnStyles = { ...s.widths };
    for (const [i, w] of Object.entries(s.columnWidths ?? {})) columnStyles[i] = { ...(columnStyles[i] ?? {}), cellWidth: w };
    doc.autoTable({
      startY: y + (s.note ? 8 : 3), head: s.head, body: s.body, theme: 'grid', margin: { left: M, right: M },
      styles: { fontSize: 9, cellPadding: 2, lineColor: [225, 228, 240], lineWidth: 0.1, overflow: 'linebreak' },
      headStyles: { fillColor: BRAND, textColor: 255 }, alternateRowStyles: { fillColor: [247, 247, 252] }, columnStyles,
    });
    y = doc.lastAutoTable.finalY + 12;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...GREY); doc.setFont('helvetica', 'normal');
    doc.text(`Page ${i} of ${pages}`, W - M, H - 8, { align: 'right' });
    doc.text(`Expense Report, ${title}`, M, H - 8);
  }
  return doc.output('blob');
}
