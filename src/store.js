// Data lives in IndexedDB on this device. Nothing is sent anywhere.
export const EMPTY = { version: 1, accounts: [], tx: [], budgets: {}, rules: {}, statements: [] };

let db;
const open = () =>
  new Promise((ok, fail) => {
    const r = indexedDB.open('money-manager', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok((db = r.result));
    r.onerror = () => fail(r.error);
  });

export async function load() {
  if (!db) await open();
  return new Promise((ok, fail) => {
    const r = db.transaction('kv').objectStore('kv').get('state');
    r.onsuccess = () => ok({ ...structuredClone(EMPTY), ...r.result });
    r.onerror = () => fail(r.error);
  });
}

export function save(state) {
  return new Promise((ok, fail) => {
    const t = db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(state, 'state');
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => fail(t.error);
  });
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/**
 * Mark rows already present in an account. Two identical coffees in one
 * statement are both kept: only as many rows as already exist are duplicates.
 */
export function findDuplicates(rows, existing) {
  const pool = new Map();
  const key = (t) => `${t.date}|${t.amount.toFixed(3)}`;
  for (const t of existing) pool.set(key(t), [...(pool.get(key(t)) || []), t]);
  return rows.map((r) => {
    const list = pool.get(key(r)) || [];
    const i = list.findIndex((t) => t.balance == null || r.balance == null || Math.abs(t.balance - r.balance) < 0.005);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  });
}

/** Latest statement balance plus anything after it, else opening + everything. */
export function accountBalance(account, tx) {
  const list = tx.filter((t) => t.account === account.id).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  let bal = account.opening || 0;
  for (const t of list) bal = t.balance != null ? t.balance : bal + t.amount;
  return bal;
}

/** Check a backup file before it replaces real data. */
export function validBackup(s) {
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  return (
    obj(s) && Array.isArray(s.accounts) && Array.isArray(s.tx) && obj(s.budgets) && obj(s.rules) && Array.isArray(s.statements) &&
    s.accounts.every((a) => obj(a) && typeof a.id === 'string' && typeof a.name === 'string' && /^[A-Z]{3}$/.test(a.currency)) &&
    s.tx.every((t) => obj(t) && typeof t.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(t.date) && Number.isFinite(t.amount) && typeof t.desc === 'string' && typeof t.category === 'string' && s.accounts.some((a) => a.id === t.account))
  );
}
