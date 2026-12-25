import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates, accountBalance, validBackup, EMPTY } from '../src/store.js';
import { categorise, merchantKey } from '../src/categories.js';

const t = (date, amount, balance = null, seq = 0) => ({ date, amount, balance, seq, account: 'a' });

test('duplicates are matched one for one', () => {
  assert.deepEqual(findDuplicates([t('2025-01-01', -5), t('2025-01-01', -5)], [t('2025-01-01', -5)]), [true, false]);
  assert.deepEqual(findDuplicates([t('2025-01-01', -5, 90)], [t('2025-01-01', -5, 95)]), [false]);
});
test('balance uses the latest statement balance plus later entries', () => {
  assert.equal(accountBalance({ id: 'a', opening: 7 }, [t('2025-01-03', -5), t('2025-01-02', 10, 100)]), 95);
});
test('categories, and learnt choices win', () => {
  assert.equal(categorise('POS TESCO STORES', -5), 'Groceries');
  assert.equal(categorise('ACME PAYROLL', 5), 'Salary');
  assert.equal(categorise('constructor', -5, {}), 'Other');
  assert.equal(merchantKey('POS PURCHASE JOES DINER 8812'), 'joes diner');
  assert.equal(categorise('JOES DINER 9', -5, { 'k:joes diner': { out: 'Eating out' } }), 'Eating out');
});
test('backup validation', () => {
  assert.equal(validBackup(EMPTY), true);
  assert.equal(validBackup({ tx: [] }), false);
  assert.equal(validBackup(null), false);
});
