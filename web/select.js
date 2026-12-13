// Replaces the browser's own list for every <select> with a floating menu in the Hub's style.
// The <select> itself stays in the page and keeps its value and events, so nothing else changes.
// On touch screens the native picker is kept, because it works better there.
const fine = () => matchMedia('(pointer:fine)').matches;
let sel = null, menu = null, cur = -1, items = [];

function close(focus) {
  if (!sel) return;
  sel.classList.remove('open'); if (focus) sel.focus();
  menu.hidden = true; sel = null; items = [];
}
function mark(i, scroll) {
  if (items[cur]) items[cur].el.classList.remove('cur');
  cur = i; const it = items[cur]; if (!it) return;
  it.el.classList.add('cur'); if (scroll) it.el.scrollIntoView({ block: 'nearest' });
}
function step(d) {
  if (!items.length) return;
  let i = cur; for (let n = 0; n < items.length; n++) { i = (i + d + items.length) % items.length; if (!items[i].opt.disabled) return mark(i, true); }
}
function choose(i) {
  const it = items[i]; if (!it || it.opt.disabled) return;
  const s = sel, changed = s.value !== it.opt.value || s.selectedIndex !== it.opt.index;
  s.selectedIndex = it.opt.index; close(true);
  if (changed) { s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }
}
function open(s) {
  if (!menu) { menu = document.createElement('div'); menu.id = 'smenu'; menu.setAttribute('role', 'listbox'); menu.hidden = true; document.body.appendChild(menu);
    menu.addEventListener('mousedown', e => e.preventDefault());
    menu.addEventListener('mousemove', e => { const d = e.target.closest('[data-i]'); if (d && +d.dataset.i !== cur) mark(+d.dataset.i); });
    menu.addEventListener('click', e => { const d = e.target.closest('[data-i]'); if (d) choose(+d.dataset.i); }); }
  close(); sel = s; s.classList.add('open'); s.focus(); items = []; menu.textContent = '';
  const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; menu.appendChild(d); return d; };
  for (const c of s.children) {
    if (c.tagName === 'OPTGROUP') add('grp', c.label);
    for (const o of c.tagName === 'OPTGROUP' ? c.children : [c]) {
      if (o.tagName !== 'OPTION' || o.hidden) continue;
      const d = add((o.selected ? 'on ' : '') + (o.disabled ? 'dis ' : '') + (c.tagName === 'OPTGROUP' ? 'in' : ''), o.textContent.trim() || ' ');
      d.setAttribute('role', 'option'); d.dataset.i = items.length; items.push({ el: d, opt: o });
    }
  }
  menu.hidden = false; cur = -1;
  const r = s.getBoundingClientRect(), vh = innerHeight, vw = innerWidth;
  menu.style.minWidth = r.width + 'px'; menu.style.maxHeight = ''; menu.style.left = menu.style.top = '0px';
  const below = vh - r.bottom - 12, above = r.top - 12, up = below < Math.min(menu.offsetHeight, 220) && above > below;
  menu.style.maxHeight = Math.max(120, Math.min(360, up ? above : below)) + 'px';
  menu.style.left = Math.max(8, Math.min(r.left, vw - menu.offsetWidth - 8)) + 'px';
  menu.style.top = (up ? r.top - menu.offsetHeight - 4 : r.bottom + 4) + 'px';
  mark(items.findIndex(x => x.opt.selected), true);
}
const target = e => { const s = e.target.closest && e.target.closest('select'); return s && !s.multiple && !s.disabled && s.size < 2 && fine() ? s : null; };

document.addEventListener('mousedown', e => {
  const s = target(e);
  if (s && e.button === 0) { e.preventDefault(); if (sel === s) close(true); else open(s); }
  else if (sel && !e.target.closest('#smenu')) close();
}, true);
document.addEventListener('keydown', e => {
  if (sel) {
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); step(k === 'ArrowDown' ? 1 : -1); }
    else if (k === 'Home' || k === 'End') { e.preventDefault(); cur = k === 'Home' ? -1 : 0; step(k === 'Home' ? 1 : -1); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(cur); }
    else if (k === 'Tab') close();
    else if (k.length === 1) { e.preventDefault(); const q = k.toLowerCase(), n = items.length; for (let j = 1; j <= n; j++) { const i = (cur + j + n) % n; if (!items[i].opt.disabled && items[i].el.textContent.trim().toLowerCase().startsWith(q)) { mark(i, true); break; } } }
    return;
  }
  const s = target(e);
  if (s && (e.key === ' ' || e.key === 'Enter' || ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.altKey))) { e.preventDefault(); open(s); }
}, true);
addEventListener('scroll', e => { if (sel && e.target !== menu) close(); }, true);
addEventListener('resize', () => close());
addEventListener('hashchange', () => close());
addEventListener('blur', () => close());
