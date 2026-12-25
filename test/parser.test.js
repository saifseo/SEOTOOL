import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPdf } from '../src/pdf.js';
import { parseStatement, parseMoney, matchDate } from '../src/parser.js';

const now = new Date('2025-06-15');
async function load(name, password) {
  const data = new Uint8Array(readFileSync(new URL(`./fixtures/${name}.pdf`, import.meta.url)));
  return readPdf(data, async (wrong) => (wrong ? null : (password ?? null)));
}
const parse = async (name, pw) => parseStatement(await load(name, pw), { now });
const rows = (r) => r.transactions.map((t) => [t.date, t.desc, t.amount]);

test('separate debit/credit columns, wrapped text, two pages', async () => {
  const r = await parse('debit_credit');
  assert.deepEqual(rows(r), [
    ['2025-03-03', 'POS PURCHASE IMTIAZ SUPER MARKET KARACHI 4412 05/03/2025', -4250.5],
    ['2025-03-05', 'SALARY MARCH ACME PVT LTD', 180000],
    ['2025-03-07', 'K-ELECTRIC BILL PAYMENT REF 99887766', -12340],
    ['2025-03-11', 'CHEQUE CLEARING', -25000],
    ['2025-03-12', 'ATM WITHDRAWAL GULSHAN', -20000],
    ['2025-03-30', 'IBFT FROM ALI RAZA', 7500],
  ]);
  assert.ok(r.transactions.every((t) => t.check === 'ok'));
  assert.deepEqual([r.currency, r.bank, r.last4, r.closing, r.card], ['PKR', 'Meezan Bank', '2345', 175909.5, false]);
});

test('date shown once per day, amount on the last text line', async () => {
  const r = await parse('uk_grouped');
  assert.deepEqual(rows(r), [
    ['2024-12-28', 'VIS TESCO STORES 3021 LONDON', -35.2],
    ['2024-12-28', 'DD NETFLIX.COM', -10.99],
    ['2025-01-03', 'ACME LTD WAGES', 2100],
    ['2025-01-03', 'VIS TFL TRAVEL', -8.1],
  ]);
  assert.ok(r.transactions.every((t) => t.check === 'ok'));
});

test('US sections give direction, year rolls over', async () => {
  const r = await parse('us_sections');
  assert.deepEqual(rows(r), [
    ['2024-12-20', 'Acme Corp Payroll PPD ID: 12345', 2400],
    ['2024-12-22', 'Card Purchase Walmart Supercenter', -84.12],
    ['2025-01-03', 'Zelle Payment Sam', 75],
    ['2025-01-10', 'Card Purchase Shell Oil', -41],
  ]);
  assert.equal(r.last4, '6789');
});

test('password, newest first, direction worked out from the balance', async () => {
  const r = await parse('newest_first_password', 'secret123');
  assert.deepEqual(rows(r), [
    ['2025-04-02', 'UPI/AIRTEL/ payment/HDFC end3', -1000],
    ['2025-04-05', 'UPI/RAHUL K/ payment/HDFC end2', 1500],
    ['2025-04-09', 'UPI/SWIGGY/ payment/HDFC end1', -450],
  ]);
  assert.deepEqual(r.transactions.map((t) => t.check), ['guess', 'ok', 'ok']);
  await assert.rejects(load('newest_first_password'), { code: 'cancelled' });
  await assert.rejects(load('newest_first_password', 'nope'), { code: 'cancelled' });
});

test('credit card: charges are spending, CR is a payment', async () => {
  const r = await parse('credit_card');
  assert.equal(r.card, true);
  assert.deepEqual(rows(r), [
    ['2025-05-02', 'AMAZON UK MARKETPLACE', -23.99],
    ['2025-05-10', 'PAYMENT THANK YOU', 150],
  ]);
});

test('decimal commas without a header', async () => {
  assert.deepEqual(rows(await parse('european')), [
    ['2025-02-03', 'REWE MARKT BERLIN', -54.3],
    ['2025-02-14', 'GEHALT ACME GMBH', 2500],
  ]);
});

test('summary box above the table is not a transaction', async () => {
  assert.deepEqual(rows(await parse('summary_box')), [
    ['2025-05-08', 'TESCO', -5],
    ['2025-05-09', 'Sam Sample (Bank Transfer) Reference: lunch', -20],
  ]);
});

test('scanned statement is reported, not silently empty', async () => {
  assert.equal((await parse('scanned')).reason, 'scanned');
});

test('money and date tokens', () => {
  assert.equal(parseMoney('1,23,456.78').value, 123456.78);
  assert.equal(parseMoney('(45.00)').neg, true);
  assert.equal(parseMoney('45.00-').neg, true);
  assert.equal(parseMoney('Rs.500.00Cr').mark, 'CR');
  assert.equal(parseMoney('12/05'), null);
  assert.equal(matchDate('01 Jan 10 DOWNING ST', 2025).y, null);
  assert.equal(matchDate('45/99/2024'), null);
});
