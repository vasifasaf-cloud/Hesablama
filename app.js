// Интерфейс. Весь текст с чеков выводится только через textContent.
import * as db from './storage.js';
import { recognize } from './gemini.js';
import * as rep from './reports.js';

const EDV_URL = 'https://edvgerial.abb-bank.az';
const $view = document.getElementById('view');

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'open') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
}

let toastTimer;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}
function attempt(fn) { try { fn(); return true; } catch (e) { alert(e.message); return false; } }

const ui = { tab: 'list', openId: null, draft: null, images: [], qr: '', busy: false, error: '', month: 'all', search: '', job: 0 };

function go(tab) {
  if (ui.draft && !confirm('Выйти без сохранения изменений?')) return;
  ui.draft = null; ui.openId = null; ui.tab = tab;
  render(); window.scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));

const fmtDate = d => (d ? d.split('-').reverse().join('.') : 'без даты');
const monthName = m => (m ? new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' }).format(new Date(m + '-15')) : 'Без даты');
const receiptSum = r => r.total || r.items.reduce((a, i) => a + i.sum, 0);

/* ---------- ƏDV ---------- */
async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = h('textarea', { value: text }); document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove();
    if (!ok) return prompt('Скопируйте вручную:', text);
  }
  toast('Скопировано');
}
function edvBlock(r) {
  const left = rep.daysLeft(r.date);
  const status = r.registered ? ['ok', 'Зарегистрирован']
    : left == null ? ['', 'Дата не указана']
    : left < 0 ? ['bad', 'Срок 90 дней истёк']
    : [left <= 14 ? 'warn' : '', `Осталось ${left} ${rep.plural(left, 'день', 'дня', 'дней')}`];
  return h('div', { class: 'edv' },
    h('div', { class: 'row' },
      h('span', { class: 'badge ' + status[0] }, 'ƏDV: ' + status[1]),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: r.registered, onchange: e => {
          attempt(() => db.commit(s => { s.receipts.find(x => x.id === r.id).registered = e.target.checked; }));
          render();
        } }), 'зарегистрирован')),
    h('div', { class: 'row' },
      h('button', { class: 'btn', disabled: !r.fiscalId, onclick: () => copy(r.fiscalId) }, 'Скопировать Fiskal İD'),
      h('a', { class: 'btn', href: EDV_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Открыть edvgerial.abb-bank.az')));
}

/* ---------- Список ---------- */
function listView() {
  if (ui.openId) return detailView();
  const list = h('div');
  const fill = () => {
    const q = db.norm(ui.search);
    const found = db.data.receipts
      .filter(r => !q || db.norm([r.store, r.fiscalId, r.date, fmtDate(r.date), ...r.items.flatMap(i => [i.name, i.rawName])].join(' ')).includes(q))
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    list.replaceChildren(...(found.length ? found.map(r => h('article', { class: 'card' },
      h('button', { class: 'open', onclick: () => { ui.openId = r.id; render(); window.scrollTo(0, 0); } },
        h('span', {}, h('strong', {}, r.store || 'Магазин не указан'),
          h('small', {}, `${fmtDate(r.date)} ${r.time} · ${r.items.length} ${rep.plural(r.items.length, 'позиция', 'позиции', 'позиций')}`),
          h('small', { class: 'mono' }, r.fiscalId || 'нет Fiskal İD')),
        h('b', {}, db.money(receiptSum(r)))),
      edvBlock(r))) : [h('p', { class: 'empty' }, db.data.receipts.length ? 'Ничего не найдено.' : 'Чеков пока нет. Откройте вкладку «Добавить».')]));
  };
  fill();
  return [h('h1', {}, 'Чеки'),
    h('input', { type: 'search', placeholder: 'Поиск: магазин, товар, Fiskal İD', value: ui.search, oninput: e => { ui.search = e.target.value; fill(); } }),
    list];
}

function detailView() {
  const r = db.data.receipts.find(x => x.id === ui.openId);
  if (!r) { ui.openId = null; return listView(); }
  return [
    h('button', { class: 'link', onclick: () => { ui.openId = null; render(); } }, '← К списку'),
    h('h1', {}, r.store || 'Магазин не указан'),
    h('p', {}, `${fmtDate(r.date)} ${r.time} · ${db.money(receiptSum(r))}`),
    h('p', { class: 'mono' }, 'Fiskal İD: ' + (r.fiscalId || '—')),
    /^https:\/\/monitoring\.e-kassa\.gov\.az\//.test(r.ekassaUrl)
      ? h('p', {}, h('a', { href: r.ekassaUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Чек на e-kassa')) : null,
    h('article', { class: 'card' }, edvBlock(r)),
    r.items.map(i => h('div', { class: 'item' },
      h('span', {}, h('strong', {}, i.name), h('small', {}, `${i.qty} ${i.unit} × ${db.fromQ(i.price)} · ${db.categoryName(i.categoryId)}`)),
      h('b', {}, db.money(i.sum)))),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => {
        ui.draft = { ...structuredClone(r), warnings: [], items: r.items.map(i => ({ ...i, category: db.categoryName(i.categoryId) })) };
        ui.images = []; ui.tab = 'add'; render(); window.scrollTo(0, 0);
      } }, 'Редактировать'),
      h('button', { class: 'btn danger', onclick: () => {
        if (confirm('Удалить этот чек?') && attempt(() => db.commit(s => { s.receipts = s.receipts.filter(x => x.id !== r.id); }))) { ui.openId = null; render(); }
      } }, 'Удалить'))];
}

/* ---------- Добавление ---------- */
async function loadImage(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    const img = new Image(), url = URL.createObjectURL(file);
    try { img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
  }
}
function draw(source, max) {
  const k = Math.min(1, max / Math.max(source.width, source.height));
  const c = h('canvas'); c.width = Math.round(source.width * k); c.height = Math.round(source.height * k);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}
async function readQr(canvas) {
  try {
    if ('BarcodeDetector' in window) {
      const [code] = await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas);
      if (code) return code.rawValue;
    }
  } catch { /* пробуем jsQR */ }
  if (!window.jsQR) return '';
  const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return window.jsQR(img.data, img.width, img.height)?.data || '';
}
async function addFiles(e) {
  const files = [...e.target.files]; e.target.value = '';
  ui.error = '';
  for (const f of files) {
    try {
      const src = await loadImage(f);
      const canvas = draw(src, 2400);
      ui.images.push(canvas.toDataURL('image/jpeg', 0.85));
      ui.qr ||= await readQr(canvas) || await readQr(draw(src, 1000));
    } catch { ui.error = 'Не удалось открыть фото. Используйте JPEG или PNG.'; }
  }
  render();
}

export function applyQr(draft, qr) {
  if (!/^https:\/\/monitoring\.e-kassa\.gov\.az\//.test(qr)) return draft;
  draft.ekassaUrl = qr;
  const doc = qr.match(/[?&]doc=([A-Za-z0-9]+)/)?.[1];
  if (doc && draft.fiscalId && !doc.startsWith(draft.fiscalId) && !draft.fiscalId.startsWith(doc)) {
    draft.warnings.push(`Fiskal İD на фото отличается от кода в QR-ссылке (${doc}). Сверьте с чеком.`);
  }
  if (doc && !draft.fiscalId && doc.length === 12) {
    draft.fiscalId = doc;
    draft.warnings.push('Fiskal İD взят из QR-ссылки. Сверьте с чеком.');
  }
  return draft;
}

async function run() {
  const job = ++ui.job;
  ui.busy = true; ui.error = ''; render();
  try {
    const draft = applyQr(await recognize(ui.images, db.getSettings()), ui.qr);
    if (job === ui.job) ui.draft = draft;
  } catch (e) {
    if (job === ui.job) ui.error = e.message;
  }
  if (job !== ui.job) return;
  ui.busy = false;
  if (ui.tab === 'add') { render(); window.scrollTo(0, 0); } else toast(ui.draft ? 'Чек распознан' : ui.error);
}

function reset() { ui.job++; Object.assign(ui, { draft: null, images: [], qr: '', busy: false, error: '' }); }

const photos = () => ui.images.map((src, n) => h('img', { src, class: 'photo', alt: `Фото чека ${n + 1}` }));

function addView() {
  if (ui.draft) return reviewView();
  const picker = (label, extra) => h('label', { class: 'btn big' }, label,
    h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: addFiles, ...extra }));
  return [h('h1', {}, 'Добавить чек'),
    h('p', {}, 'Длинный чек можно снять несколькими фото по порядку.'),
    picker('Снять на камеру', { capture: 'environment' }),
    picker('Выбрать из галереи', { multiple: true }),
    ui.images.length ? [
      ui.qr ? h('p', { class: 'badge ok' }, 'QR-код прочитан') : null,
      h('div', { class: 'thumbs' }, photos()),
      h('button', { class: 'btn primary big', disabled: ui.busy, onclick: run }, ui.busy ? 'Распознаю…' : ui.error ? 'Повторить' : 'Распознать'),
      h('button', { class: 'link', onclick: () => { reset(); render(); } }, 'Убрать фото')
    ] : null,
    ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null,
    h('button', { class: 'link', onclick: () => {
      reset();
      ui.draft = { id: db.uid(), date: '', time: '', store: '', fiscalId: '', ekassaUrl: '', total: 0, payment: 'unknown', registered: false, warnings: [], items: [blankItem()] };
      render();
    } }, 'Ввести чек вручную')];
}
const blankItem = () => ({ id: db.uid(), rawName: '', name: '', key: '', qty: 1, unit: 'шт', price: 0, discount: 0, sum: 0, category: '' });

function reviewView() {
  const d = ui.draft;
  const checks = h('div', { 'aria-live': 'polite' });
  const marks = [];
  const update = () => {
    const msgs = [...d.warnings];
    const dup = db.findDuplicate(d.fiscalId, d.id);
    if (dup) msgs.unshift(`Чек с таким Fiskal İD уже сохранён (${fmtDate(dup.date)}). Повторно сохранить нельзя.`);
    if (d.fiscalId && !/^[A-Za-z0-9_-]{12}$/.test(d.fiscalId)) msgs.push(`Fiskal İD обычно из 12 символов, здесь ${d.fiscalId.length}.`);
    if (d.total && Math.abs(rep.totalDiff(d)) > 2) msgs.push(`Сумма позиций отличается от итога чека на ${db.money(rep.totalDiff(d))}.`);
    checks.replaceChildren(...msgs.map(m => h('p', { class: 'error' }, m)));
    marks.forEach(([card, note, i]) => {
      const bad = rep.lineMismatch(i);
      card.classList.toggle('flag', bad || !!i.low);
      note.textContent = bad ? 'Количество × цена − скидка не равно сумме' : i.low ? 'Распознано неуверенно, проверьте' : '';
    });
  };
  const field = (label, o, key, attrs = {}, parse = v => v.trim()) => h('label', { class: 'field' }, label,
    h('input', { value: o[key] ?? '', ...attrs, oninput: e => { o[key] = parse(e.target.value); update(); } }));
  const moneyField = (label, o, key) => h('label', { class: 'field' }, label,
    h('input', { value: db.fromQ(o[key]), inputmode: 'decimal', oninput: e => { o[key] = db.toQ(e.target.value); update(); } }));

  const items = d.items.map((i, n) => {
    const note = h('small', { class: 'note' });
    const card = h('fieldset', { class: 'card' },
      h('legend', {}, `Позиция ${n + 1}`),
      field('Название', i, 'name'),
      i.rawName ? h('small', {}, 'На чеке: ' + i.rawName) : null,
      field('Категория', i, 'category', { list: 'cats' }),
      h('div', { class: 'grid' },
        field('Кол-во', i, 'qty', { inputmode: 'decimal' }, v => Number(v.replace(',', '.')) || 0),
        h('label', { class: 'field' }, 'Ед.', h('select', { value: null, onchange: e => { i.unit = e.target.value; } },
          ['шт', 'кг', 'л'].map(u => h('option', { selected: i.unit === u }, u)))),
        moneyField('Цена', i, 'price'), moneyField('Скидка', i, 'discount'), moneyField('Сумма', i, 'sum')),
      note,
      h('button', { class: 'link', onclick: () => { d.items.splice(n, 1); render(); } }, 'Удалить позицию'));
    marks.push([card, note, i]);
    return card;
  });
  update();

  return [h('h1', {}, 'Проверьте чек'),
    ui.images.length ? h('details', {}, h('summary', {}, 'Показать фото'), photos()) : null,
    checks,
    h('datalist', { id: 'cats' }, db.data.categories.map(c => h('option', { value: c.name }))),
    field('Магазин', d, 'store'),
    h('div', { class: 'grid' }, field('Дата', d, 'date', { type: 'date' }), field('Время', d, 'time', { type: 'time' })),
    field('Fiskal İD', d, 'fiscalId', { class: 'mono', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
    field('Ссылка e-kassa', d, 'ekassaUrl', { inputmode: 'url' }),
    moneyField('Итог чека', d, 'total'),
    items,
    h('button', { class: 'btn', onclick: () => { d.items.push(blankItem()); render(); } }, 'Добавить позицию'),
    h('button', { class: 'btn primary big', onclick: save }, 'Сохранить'),
    h('button', { class: 'link', onclick: () => { if (confirm('Отменить без сохранения?')) { reset(); ui.tab = 'list'; render(); } } }, 'Отмена')];
}

function save() {
  const d = ui.draft;
  if (!d.date) return alert('Укажите дату чека.');
  if (!d.items.length || d.items.some(i => !i.name)) return alert('У каждой позиции должно быть название, и нужна хотя бы одна позиция.');
  if (db.findDuplicate(d.fiscalId, d.id)) return alert('Чек с таким Fiskal İD уже сохранён.');
  const ok = attempt(() => db.commit(s => {
    const items = d.items.map(({ category, low, ...i }) => {
      const categoryId = db.categoryId(s, category);
      const key = i.key || db.norm(i.name);
      if (i.rawName) s.memory[db.norm(i.rawName)] = { categoryId, name: i.name, key };
      return { ...i, key, categoryId };
    });
    const { warnings, ...receipt } = d;
    const at = s.receipts.findIndex(x => x.id === d.id);
    const next = { ...receipt, items };
    if (at < 0) s.receipts.push(next); else s.receipts[at] = next;
  }));
  if (!ok) return;
  reset(); ui.tab = 'list'; ui.openId = d.id; render(); window.scrollTo(0, 0); toast('Сохранено');
}

/* ---------- Отчёты ---------- */
const bar = (label, value, max, onclick, active) => h('button', { class: 'bar' + (active ? ' active' : ''), onclick },
  h('span', { class: 'row' }, h('span', {}, label), h('b', {}, db.money(value))),
  h('i', { style: `width:${max > 0 ? Math.max(1, value / max * 100) : 0}%` }));

function reportsView() {
  const months = rep.byMonth(db.data.receipts);
  if (!months.length) return [h('h1', {}, 'Отчёты'), h('p', { class: 'empty' }, 'Сохраните первый чек, чтобы увидеть отчёты.')];
  if (ui.month !== 'all' && !months.some(m => m[0] === ui.month)) ui.month = 'all';
  const cats = rep.byCategory(db.data.receipts, ui.month);
  const maxM = Math.max(...months.map(m => m[1]));
  return [h('h1', {}, 'Отчёты'),
    h('h2', {}, 'По месяцам'),
    bar('Все месяцы', months.reduce((a, m) => a + m[1], 0), 0, () => { ui.month = 'all'; render(); }, ui.month === 'all'),
    months.map(([m, sum]) => bar(monthName(m), sum, maxM, () => { ui.month = m; render(); }, ui.month === m)),
    h('h2', {}, 'По категориям: ' + (ui.month === 'all' ? 'всё время' : monthName(ui.month))),
    cats.map(c => h('details', { class: 'card' },
      h('summary', {}, h('span', { class: 'row' }, h('span', {}, db.categoryName(c.id)), h('b', {}, db.money(c.sum))),
        h('i', { class: 'meter', style: `width:${cats[0].sum > 0 ? Math.max(1, c.sum / cats[0].sum * 100) : 0}%` })),
      c.products.map(p => h('details', { class: 'product' },
        h('summary', {}, rep.productLine(p)),
        p.purchases.map(x => h('button', { class: 'link purchase', onclick: () => { ui.tab = 'list'; ui.openId = x.receiptId; render(); window.scrollTo(0, 0); } },
          `${fmtDate(x.date)} ${x.store} — ${x.qty} ${p.unit} × ${db.fromQ(x.price)} = ${db.money(x.sum)}`))))))];
}

/* ---------- Категории ---------- */
function categoriesView() {
  const change = fn => { attempt(() => db.commit(fn)); render(); };
  const move = (s, from, to, test = () => true) => {
    const keys = new Set();
    s.receipts.forEach(r => r.items.forEach(i => { if (i.categoryId === from && test(i)) { i.categoryId = to; keys.add(i.key); } }));
    Object.values(s.memory).forEach(m => { if (m.categoryId === from && (keys.has(m.key) || test(m))) m.categoryId = to; });
  };
  const options = (skip, first) => [h('option', { value: '' }, first),
    db.data.categories.filter(c => c.id !== skip).map(c => h('option', { value: c.id }, c.name))];

  return [h('h1', {}, 'Категории'),
    h('button', { class: 'btn', onclick: () => { const n = prompt('Название новой категории'); if (n?.trim()) change(s => db.categoryId(s, n)); } }, 'Новая категория'),
    db.data.categories.map(c => {
      const products = new Map();
      db.data.receipts.forEach(r => r.items.forEach(i => { if (i.categoryId === c.id) products.set(i.key, i.name); }));
      return h('details', { class: 'card' },
        h('summary', {}, `${c.name} (${products.size})`),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => {
            const n = prompt('Новое название', c.name)?.trim();
            if (!n) return;
            if (db.data.categories.some(x => x.id !== c.id && db.norm(x.name) === db.norm(n))) return alert('Такая категория уже есть. Используйте «Объединить».');
            change(s => { s.categories.find(x => x.id === c.id).name = n; });
          } }, 'Переименовать'),
          h('button', { class: 'btn danger', onclick: () => {
            if (!confirm(`Удалить «${c.name}»? Товары перейдут в «${db.NO_CATEGORY}».`)) return;
            change(s => {
              const rest = s.categories.filter(x => x.id !== c.id);
              s.categories = rest;
              if (products.size || Object.values(s.memory).some(m => m.categoryId === c.id)) move(s, c.id, db.categoryId(s, db.NO_CATEGORY));
            });
          } }, 'Удалить')),
        h('select', { onchange: e => {
          const to = e.target.value;
          if (to && confirm('Объединить категории?')) change(s => { move(s, c.id, to); s.categories = s.categories.filter(x => x.id !== c.id); });
          else e.target.value = '';
        } }, options(c.id, 'Объединить с…')),
        [...products].map(([key, name]) => h('label', { class: 'field' }, name,
          h('select', { onchange: e => { const to = e.target.value; if (to) change(s => move(s, c.id, to, i => i.key === key)); } },
            options(c.id, 'Перенести в…')))));
    })];
}

/* ---------- Настройки ---------- */
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function settingsView() {
  const s = db.getSettings();
  const key = h('input', { type: 'password', value: s.apiKey, autocomplete: 'off', placeholder: 'Ключ из Google AI Studio' });
  const model = h('input', { value: s.model, autocapitalize: 'off', spellcheck: 'false' });
  return [h('h1', {}, 'Настройки'),
    h('label', { class: 'field' }, 'API-ключ Gemini', key),
    h('label', { class: 'field' }, 'Модель', model),
    h('button', { class: 'btn primary', onclick: () => {
      attempt(() => { db.saveSettings({ apiKey: key.value.trim(), model: model.value.trim() || db.DEFAULT_MODEL }); toast('Настройки сохранены'); });
    } }, 'Сохранить настройки'),
    h('p', {}, h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener noreferrer' }, 'Получить ключ')),
    h('p', {}, 'Ключ хранится только в этом браузере. Фото чеков при распознавании отправляются в Google.'),
    h('h2', {}, 'Резервная копия'),
    h('p', {}, 'Браузер может очистить данные. Периодически сохраняйте копию.'),
    h('button', { class: 'btn', onclick: () => download('cheki-backup.json', db.exportJson(), 'application/json') }, 'Экспорт JSON'),
    h('label', { class: 'btn' }, 'Импорт JSON', h('input', { type: 'file', accept: '.json,application/json', class: 'hidden', onchange: async e => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try { const n = db.importJson(await file.text()); toast(`Добавлено чеков: ${n}`); render(); }
      catch (err) { alert('Импорт не удался: ' + err.message); }
    } })),
    h('button', { class: 'btn', onclick: () => download('cheki.csv', db.exportCsv(), 'text/csv;charset=utf-8') }, 'Экспорт CSV')];
}

const views = { list: listView, add: addView, reports: reportsView, categories: categoriesView, settings: settingsView };
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
  $view.replaceChildren(...[views[ui.tab]()].flat(3).filter(Boolean));
}

db.load();
render();
if (db.loadError) alert(db.loadError);
window.addEventListener('storage', () => { db.load(); if (!ui.draft) render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
