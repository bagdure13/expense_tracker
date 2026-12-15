// Tappable circular (donut) graph drawn with SVG. Tap a slice or its name for details.
const COLORS = ['#4f7cf0', '#f08a24', '#18a999', '#e5527a', '#9a62e8', '#d9aa10', '#3fa34d', '#d9534f', '#2aa7d6', '#a9744f', '#7c8cf8', '#c056b0'];
const SIZES = [180, 230, 280, 340];

const point = (r, turn) => {
  const a = turn * 2 * Math.PI - Math.PI / 2;
  return `${(100 + r * Math.cos(a)).toFixed(3)} ${(100 + r * Math.sin(a)).toFixed(3)}`;
};
function arc(from, to) {
  const end = Math.min(to, from + 0.9999);
  const big = end - from > 0.5 ? 1 : 0;
  return `M${point(96, from)} A96 96 0 ${big} 1 ${point(96, end)} L${point(62, end)} A62 62 0 ${big} 0 ${point(62, from)}Z`;
}

// slices: [{ icon, label, value, color?, detail (HTML) }]
export function donut(host, slices, { title, money, esc }) {
  const items = slices.filter((s) => s.value > 0).map((s, i) => ({ ...s, color: s.color ?? COLORS[i % COLORS.length] }));
  const total = items.reduce((sum, s) => sum + s.value, 0);
  if (!total) { host.innerHTML = ''; return; }
  let size = 1;
  try { size = Number(localStorage.getItem('graphSize') ?? 1); } catch { /* keep default */ }
  if (!SIZES[size]) size = 1;
  let at = 0;
  const paths = items.map((s, i) => {
    const from = at;
    at += s.value / total;
    return `<path d="${arc(from, at)}" fill="${s.color}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(s.label)} ${money(s.value)}"/>`;
  });
  host.innerHTML = `<div class="card chart">
    <div class="zoom"><span>Graph size</span><button type="button" data-step="-1" aria-label="Smaller graph">−</button><button type="button" data-step="1" aria-label="Bigger graph">＋</button></div>
    <div class="ring"><svg viewBox="-6 -6 212 212">${paths.join('')}</svg><div class="center"></div></div>
    <div class="legend">${items.map((s, i) => `<button type="button" data-i="${i}"><i style="background:${s.color}"></i>${esc(s.icon)} ${esc(s.label)}</button>`).join('')}</div>
    <div class="details"></div></div>`;

  const ring = host.querySelector('.ring');
  const resize = () => {
    ring.style.width = `${SIZES[size]}px`;
    host.querySelector('[data-step="-1"]').disabled = size === 0;
    host.querySelector('[data-step="1"]').disabled = size === SIZES.length - 1;
  };
  let selected = null;
  const show = (i) => {
    selected = selected === i ? null : i;
    const s = items[selected];
    host.querySelector('.center').innerHTML = s
      ? `<small>${esc(s.icon)} ${esc(s.label)}</small><b>${money(s.value)}</b><small>${((s.value / total) * 100).toFixed(1)}%</small>`
      : `<small>${title}</small><b>${money(total)}</b><small>Tap a slice</small>`;
    host.querySelectorAll('[data-i]').forEach((el) => {
      el.classList.toggle('on', Number(el.dataset.i) === selected);
      el.classList.toggle('off', selected !== null && Number(el.dataset.i) !== selected);
    });
    host.querySelector('.details').innerHTML = s ? s.detail : '';
  };
  host.querySelectorAll('[data-i]').forEach((el) => {
    el.onclick = () => show(Number(el.dataset.i));
    if (el.tagName !== 'BUTTON') el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(Number(el.dataset.i)); } };
  });
  host.querySelectorAll('[data-step]').forEach((b) => {
    b.onclick = () => {
      size = Math.min(SIZES.length - 1, Math.max(0, size + Number(b.dataset.step)));
      try { localStorage.setItem('graphSize', size); } catch { /* not saved */ }
      resize();
    };
  });
  resize();
  show(null);
}
