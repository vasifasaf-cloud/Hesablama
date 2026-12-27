// Данные: localStorage, версия схемы, деньги в целых qəpik.
const KEY = 'cheki.data';
const SETTINGS = 'cheki.settings';
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const NO_CATEGORY = 'Без категории';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const toQ = v => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const fromQ = q => ((q || 0) / 100).toFixed(2);
export const money = q => fromQ(q) + ' AZN';
export const norm = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('az').replace(/ı/g, 'i');

const empty = () => ({ version: 1, receipts: [], categories: [], memory: {} });
export let data = empty();
export let loadError = '';

const str = v => (typeof v === 'string' ? v.slice(0, 500) : '');
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Приводит любые входные данные (из хранилища или импорта) к ожидаемой форме.
export function sanitize(raw) {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.receipts) || !Array.isArray(raw.categories)) {
    throw new Error('Неизвестный формат данных');
  }
  const out = empty();
  out.categories = raw.categories.filter(c => c && c.id && c.name).map(c => ({ id: str(c.id), name: str(c.name) }));
  out.receipts = raw.receipts.filter(r => r && r.id && Array.isArray(r.items)).map(r => ({
    id: str(r.id), date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '', time: str(r.time), store: str(r.store),
    fiscalId: str(r.fiscalId), ekassaUrl: str(r.ekassaUrl), total: Math.round(num(r.total)),
    payment: str(r.payment), registered: !!r.registered,
    items: r.items.filter(Boolean).map(i => ({
      id: str(i.id) || uid(), rawName: str(i.rawName), name: str(i.name), key: str(i.key),
      qty: num(i.qty), unit: str(i.unit) || 'шт', price: Math.round(num(i.price)),
      discount: Math.round(num(i.discount)), sum: Math.round(num(i.sum)), categoryId: str(i.categoryId)
    }))
  }));
  if (raw.memory && typeof raw.memory === 'object') {
    for (const [k, v] of Object.entries(raw.memory)) {
      if (v && k !== '__proto__') out.memory[k] = { categoryId: str(v.categoryId), name: str(v.name), key: str(v.key) };
    }
  }
  return out;
}

export function load() {
  let text = null;
  try {
    text = localStorage.getItem(KEY);
    data = text ? sanitize(JSON.parse(text)) : empty();
    loadError = '';
  } catch (e) {
    // Повреждённые данные сохраняем отдельно, чтобы не затереть.
    try { if (text) localStorage.setItem(KEY + '.broken.' + Date.now(), text); } catch { /* нет места */ }
    data = empty();
    loadError = 'Сохранённые данные повреждены. Их копия оставлена в памяти браузера.';
  }
}

// Изменяет копию и сохраняет. Если записать не вышло, данные в памяти не меняются.
export function commit(change) {
  const next = structuredClone(data);
  const result = change(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    throw new Error('Не удалось сохранить: память браузера заполнена или недоступна. Сделайте экспорт в настройках.');
  }
  data = next;
  return result;
}

export function categoryId(state, name) {
  const clean = String(name || '').trim() || NO_CATEGORY;
  let c = state.categories.find(x => norm(x.name) === norm(clean));
  if (!c) { c = { id: uid(), name: clean }; state.categories.push(c); }
  return c.id;
}
export const categoryName = id => data.categories.find(c => c.id === id)?.name || NO_CATEGORY;

export const findDuplicate = (fiscalId, exceptId) =>
  fiscalId ? data.receipts.find(r => r.fiscalId === fiscalId && r.id !== exceptId) : undefined;

export function getSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS)) || {};
    return { apiKey: s.apiKey || '', model: s.model || DEFAULT_MODEL };
  } catch { return { apiKey: '', model: DEFAULT_MODEL }; }
}
export const saveSettings = s => localStorage.setItem(SETTINGS, JSON.stringify(s));

export const exportJson = () => JSON.stringify(data, null, 2);

// Импорт объединяет данные с текущими: существующие чеки не затираются.
export function importJson(text) {
  const inc = sanitize(JSON.parse(text));
  return commit(state => {
    const map = {};
    for (const c of inc.categories) map[c.id] = categoryId(state, c.name);
    const ids = new Set(state.receipts.map(r => r.id));
    const fids = new Set(state.receipts.map(r => r.fiscalId).filter(Boolean));
    let added = 0;
    for (const r of inc.receipts) {
      if (ids.has(r.id) || (r.fiscalId && fids.has(r.fiscalId))) continue;
      r.items.forEach(i => { i.categoryId = map[i.categoryId] || categoryId(state, NO_CATEGORY); });
      state.receipts.push(r); ids.add(r.id); if (r.fiscalId) fids.add(r.fiscalId); added++;
    }
    for (const [k, v] of Object.entries(inc.memory)) {
      if (!state.memory[k] && map[v.categoryId]) state.memory[k] = { ...v, categoryId: map[v.categoryId] };
    }
    return added;
  });
}

export function exportCsv() {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // защита от формул в Excel
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const rows = [['Дата', 'Время', 'Магазин', 'Fiskal ID', 'Товар', 'Название на чеке', 'Категория', 'Количество', 'Ед.', 'Цена', 'Скидка', 'Сумма']];
  for (const r of data.receipts) for (const i of r.items) {
    rows.push([r.date, r.time, r.store, r.fiscalId, i.name, i.rawName, categoryName(i.categoryId), i.qty, i.unit, fromQ(i.price), fromQ(i.discount), fromQ(i.sum)]);
  }
  return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
