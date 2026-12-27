// Расчёты для отчётов и проверки чека (без DOM).
import { money, fromQ, norm } from './storage.js';

export const monthOf = r => r.date.slice(0, 7) || '';

export function byMonth(receipts) {
  const m = new Map();
  for (const r of receipts) {
    const sum = r.items.reduce((a, i) => a + i.sum, 0);
    m.set(monthOf(r), (m.get(monthOf(r)) || 0) + sum);
  }
  return [...m].sort((a, b) => b[0].localeCompare(a[0]));
}

// Категория -> товары (по ключу и единице измерения) -> покупки.
export function byCategory(receipts, month) {
  const cats = new Map();
  for (const r of receipts) {
    if (month !== 'all' && monthOf(r) !== month) continue;
    for (const i of r.items) {
      if (!cats.has(i.categoryId)) cats.set(i.categoryId, { id: i.categoryId, sum: 0, products: new Map() });
      const c = cats.get(i.categoryId);
      c.sum += i.sum;
      const k = (norm(i.key) || norm(i.name)) + '|' + i.unit;
      if (!c.products.has(k)) c.products.set(k, { name: i.name, unit: i.unit, qty: 0, sum: 0, purchases: [] });
      const p = c.products.get(k);
      p.qty = Math.round((p.qty + i.qty) * 1000) / 1000;
      p.sum += i.sum;
      p.purchases.push({ date: r.date, store: r.store, qty: i.qty, sum: i.sum, price: i.price, receiptId: r.id });
    }
  }
  return [...cats.values()]
    .map(c => ({ ...c, products: [...c.products.values()].sort((a, b) => b.sum - a.sum) }))
    .sort((a, b) => b.sum - a.sum);
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b > 1 && b < 5) return few;
  return many;
}

export function productLine(p) {
  const n = p.purchases.length;
  const same = p.purchases.every(x => x.sum === p.purchases[0].sum);
  const detail = same ? `по ${money(p.purchases[0].sum)}` : `: ${p.purchases.map(x => fromQ(x.sum)).join(' + ')} AZN`;
  return `${p.name} — ${p.qty} ${p.unit} — ${money(p.sum)} (${n} ${plural(n, 'покупка', 'покупки', 'покупок')}${same ? ' ' : ''}${detail})`;
}

export const lineMismatch = i => Math.abs(Math.round(i.qty * i.price) - i.discount - i.sum) > 2;
export const totalDiff = r => r.items.reduce((a, i) => a + i.sum, 0) - r.total;

// Сколько дней осталось из 90 со дня чека. null, если даты нет.
export function daysLeft(date, today = new Date()) {
  const [y, m, d] = String(date).split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return 90 - Math.round((now - Date.UTC(y, m - 1, d)) / 86400000);
}
