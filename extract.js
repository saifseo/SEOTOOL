// Prints a statement's transactions as JSON: node extract.js statement.pdf
// Password-protected files: STATEMENT_PASSWORD='...' node extract.js statement.pdf
import { readFileSync } from 'node:fs';
import { readPdf } from './src/pdf.js';
import { parseStatement } from './src/parser.js';
import { categorise } from './src/categories.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node extract.js statement.pdf');
  process.exit(1);
}
try {
  const password = process.env.STATEMENT_PASSWORD;
  const pages = await readPdf(new Uint8Array(readFileSync(file)), async (wrong) => (wrong || !password ? null : password));
  const { transactions, ...info } = parseStatement(pages);
  const cents = (list) => Math.round(list.reduce((s, t) => s + Math.abs(t.amount), 0) * 1000) / 1000;
  const rows = transactions.map((t) => ({ ...t, category: categorise(t.desc, t.amount) }));
  console.log(JSON.stringify({
    ...info,
    count: rows.length,
    moneyIn: cents(rows.filter((t) => t.amount > 0)),
    moneyOut: cents(rows.filter((t) => t.amount < 0)),
    needsChecking: rows.filter((t) => t.check !== 'ok').length,
    transactions: rows,
  }, null, 1));
} catch (e) {
  console.error(e.code === 'cancelled' ? 'This PDF needs a password, or the password given is wrong.' : `Could not read the PDF: ${e.message}`);
  process.exit(1);
}
