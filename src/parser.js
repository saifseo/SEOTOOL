// Turns positioned words from a bank statement into transactions.
// Pure functions only (no DOM, no pdf.js), so everything here is unit-testable.
//
// Input: pages = [{ words: [{ s, x0, x1, y, h }] }]  with y growing downwards.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const RE_ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/;
const RE_NUM = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/;
const RE_NUM_SHORT = /^(\d{1,2})\/(\d{1,2})(?![\d/.,])/;
const RE_DMY = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?([\\s\\-/.,]*)${MON}(?![a-z])\\.?(?:([\\s\\-/.,']*)(\\d{4}|\\d{2})(?![\\d.,:/]\\d|\\d))?`, 'i');
const RE_MDY = new RegExp(`^${MON}(?![a-z])\\.?[\\s\\-]*(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.])(?:[\\s,\\-]+(\\d{4})(?!\\d))?`, 'i');
const RE_TIME = /^\s*,?\s*\d{1,2}:\d{2}(:\d{2})?(\s*[ap]m\b)?/i;

const RE_OPENING = /\b(opening bal(ance)?|open(ing)? balance|start(ing)? balance|beginning balance|previous balance|balance (b\/?f|brought forward|forward)|brought forward|b\/f)\b/i;
const RE_CLOSING = /\b(closing bal(ance)?|end(ing)? balance|new balance|balance (c\/?f|carried forward)|carried forward|c\/f|end of statement)\b/i;
const RE_TOTAL = /^\W*(grand\s+|sub-?\s*)?totals?\b/i;
const RE_JUNK = /^\W*(page\s*:?\s*\d|page\b.*\bof\b|statement (of|period|date|from|no)|continued|\*+\s*end|this is a (computer|system)|.*(computer|system)[ -]generated)|^\d+\s*(of|\/)\s*\d+$/i;
const RE_SECTION_IN = /^(deposits?|credits?|additions|payments? received|payments?,? (and )?(other )?credits|(other )?deposits?,?( and| &)?( other)? (additions|credits)|money in)\b/i;
const RE_SECTION_OUT = /^(withdrawals?|(other )?subtractions|atm (&|and) \w+|electronic (withdrawals|payments)|other withdrawals|checks? paid|(service )?fees|purchases?|debits?|cash advances|interest charged|money out|card purchases)\b/i;
const RE_IN_WORDS = /\b(salary|payroll|deposit|credit(ed)?|received|refund|reversal|cashback|interest paid|transfer from|from)\b/i;

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'PKR', 'INR', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'BDT', 'LKR', 'NPR', 'CAD', 'AUD', 'NZD', 'SGD', 'MYR', 'IDR', 'PHP', 'THB', 'HKD', 'CNY', 'JPY', 'KRW', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'ZAR', 'NGN', 'KES', 'GHS', 'EGP', 'MAD', 'BRL', 'MXN'];
const CUR = `(?:${CURRENCIES.join('|')}|rs\\.?|dhs?\\.?|us\\$|[$£€₹₨₦¥])`;
const RE_CUR_WORD = new RegExp(`^${CUR}$`, 'i');
const RE_MONEY = new RegExp(`^(\\()?([-+−–])?(?:${CUR})?([-+−–])?(\\d[\\d.,']*|[.,]\\d{2})([-−+])?(\\))?(cr|dr|c|d|od)?\\.?$`, 'i');

const round = (n) => Math.round(n * 1000) / 1000;
const same = (a, b) => Math.abs(a - b) < 0.0051;
const pad = (n) => String(n).padStart(2, '0');
const textOf = (words) => words.map((w) => w.s).join(' ');

/** Parse one amount token. `strict` means it is unmistakably money (has decimals). */
export function parseMoney(s, comma = false) {
  const m = RE_MONEY.exec(s);
  if (!m) return null;
  let core = m[4];
  if (comma) core = core.replace(/[.,]/g, (c) => (c === ',' ? '.' : ','));
  core = core.replace(/'/g, ',');
  if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})?(\.\d{1,3})?$/.test(core)) return null;
  const suffix = (m[7] || '').toUpperCase();
  return {
    value: parseFloat(core.replace(/,/g, '')),
    neg: !!(m[1] || /[-−–]/.test((m[2] || '') + (m[3] || '') + (m[5] || ''))),
    pos: /\+/.test((m[2] || '') + (m[3] || '') + (m[5] || '')),
    mark: suffix[0] === 'C' ? 'CR' : suffix ? 'DR' : null,
    strict: /\.\d{2,3}$/.test(core),
  };
}

/** Parse a date at the start of a string. Returns raw parts plus matched length. */
export function matchDate(s, refYear) {
  let m;
  let out = null;
  if ((m = RE_ISO.exec(s))) out = { y: +m[1], m: +m[2], d: +m[3] };
  else if ((m = RE_NUM.exec(s))) out = { a: +m[1], b: +m[3], y: +m[4] };
  else if ((m = RE_DMY.exec(s))) {
    out = { d: +m[1], m: MONTHS.indexOf(m[3].slice(0, 3).toLowerCase()) + 1, y: m[5] ? +m[5] : null };
    let len = m[0].length;
    // "01 Jan 24" is a year, "01 Jan 10 DOWNING ST" is not.
    if (m[5]?.length === 2 && /^\s*$/.test(m[4]) && refYear && Math.abs(2000 + +m[5] - refYear) > 1) {
      out.y = null;
      len -= m[5].length;
    }
    m = [m[0].slice(0, len)];
  } else if ((m = RE_MDY.exec(s))) out = { m: MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, d: +m[2], y: m[3] ? +m[3] : null };
  else if ((m = RE_NUM_SHORT.exec(s))) out = { a: +m[1], b: +m[2], y: null };
  if (!out) return null;
  if (out.y != null && out.y < 100) out.y += 2000;
  if (out.y != null && (out.y < 1990 || out.y > 2100)) return null;
  if (out.a != null) {
    if (!out.a || !out.b || out.a > 31 || out.b > 31 || (out.a > 12 && out.b > 12)) return null;
  } else if (out.m < 1 || out.m > 12 || out.d < 1 || out.d > 31) return null;
  out.len = m[0].length;
  return out;
}

function groupLines(words) {
  const lines = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(w.y - last.y) <= 0.4 * Math.min(w.h, last.h)) last.words.push(w);
    else lines.push({ y: w.y, h: w.h, words: [w] });
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.x0 - b.x0);
    l.text = textOf(l.words);
  }
  return lines;
}

function roleOf(t) {
  t = t.toLowerCase();
  const debit = /debit|withdraw|paid out|money out|\bdr\b|outflow|payments? out|\bspent\b/.test(t);
  const credit = /credit|deposit|paid in|money in|\bcr\b|inflow|receipts?|received|lodgement/.test(t);
  if (/balance|\bbal\b/.test(t)) return 'balance';
  if (debit && credit) return /^\W*(dr|cr|debit|credit)\W+(dr|cr|debit|credit)\W*$/.test(t) ? 'type' : 'amount';
  if (debit) return 'debit';
  if (credit) return 'credit';
  if (/\bref|chq|cheque|check n|instrument|serial|\bs\.? ?no|^#$/.test(t)) return 'ref';
  if (/amount|\bamt\b|\bvalue \(/.test(t)) return 'amount';
  if (/date|\bposted\b/.test(t)) return 'date';
  if (/descr|particular|narration|detail|transaction|remark|payee|merchant|reference/.test(t)) return 'desc';
  return null;
}

/** Recognise a table header, including one whose titles wrap over up to three lines. */
function findHeader(lines, i) {
  const usable = (l) => l && !l.words.some((w) => parseMoney(w.s)?.strict) && !/\d{3,}/.test(l.text) && l.words.length <= 16;
  if (!usable(lines[i])) return null;
  const base = lines[i];
  const attempt = (group) => {
    const cells = [];
    for (const l of group) {
      for (const w of l.words) {
        const c = cells.find((k) => (k.y === l.y ? w.x0 - k.x1 < 0.7 * w.h && w.x0 >= k.x0 : w.x0 < k.x1 && w.x1 > k.x0));
        if (c) {
          c.words.push(w);
          c.x0 = Math.min(c.x0, w.x0);
          c.x1 = Math.max(c.x1, w.x1);
          c.y = l.y;
        } else cells.push({ x0: w.x0, x1: w.x1, y: l.y, words: [w] });
      }
    }
    const cols = [];
    for (const c of cells) {
      const parts = c.words.map((w) => roleOf(w.s)).filter((r) => ['debit', 'credit', 'balance'].includes(r));
      if (new Set(parts).size > 1 && !/[/]|\bor\b/i.test(textOf(c.words))) {
        for (const w of c.words) if (roleOf(w.s)) cols.push({ role: roleOf(w.s), x0: w.x0, x1: w.x1 });
      } else {
        const role = roleOf(textOf(c.words));
        if (role) cols.push({ role, x0: c.x0, x1: c.x1 });
      }
    }
    const has = (r) => cols.some((c) => c.role === r);
    const money = has('debit') || has('credit') || has('amount');
    const roles = new Set(cols.map((c) => c.role));
    if (!money || !(has('date') || has('desc')) || roles.size < 3) return null;
    return { cols: cols.sort((a, b) => a.x0 - b.x0), score: roles.size };
  };
  let best = attempt([base]);
  if (best) best.end = i;
  const group = [base];
  for (let j = i + 1; j <= i + 2; j++) {
    const n = lines[j];
    if (!usable(n) || n.y - lines[j - 1].y > 2 * base.h || matchDate(n.text)) break;
    group.push(n);
    const r = attempt(group);
    if (r && (!best || r.score > best.score)) best = { ...r, end: j };
  }
  return best;
}

/** Find date, second (value) date and leftover words in a line. */
function readDate(line, cols, refYear) {
  const dateCol = cols?.find((c) => c.role === 'date');
  for (const start of [0, 1]) {
    if (start === 1 && !/^\d{1,5}[.)]?$/.test(line.words[0].s)) break; // serial-number column
    if (start >= line.words.length) break;
    const first = line.words[start];
    if (dateCol && (first.x0 > dateCol.x1 + 25 || first.x1 < dateCol.x0 - 25)) continue;
    const take = (from) => {
      const str = textOf(line.words.slice(from, from + 5));
      const d = matchDate(str, refYear);
      if (!d) return null;
      const t = RE_TIME.exec(str.slice(d.len));
      const len = d.len + (t ? t[0].length : 0);
      let n = 0;
      for (let used = 0; n < 5 && used < len && from + n < line.words.length; n++) used += line.words[from + n].s.length + 1;
      return { ...d, next: from + n };
    };
    const d = take(start);
    if (!d) continue;
    const second = d.next < line.words.length ? take(d.next) : null;
    return { date: d, rest: line.words.slice(second ? second.next : d.next) };
  }
  return { date: null, rest: line.words };
}

/** Split words into money cells (by column) and descriptive text. */
function readCells(words, cols, comma) {
  const tokens = [];
  const text = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Glue "- £ 12.00 CR" back together.
    let j = i;
    let s = '';
    while (j < words.length - 1 && (RE_CUR_WORD.test(words[j].s) || /^[-+−–]$/.test(words[j].s)) && words[j + 1].x0 - words[j].x1 < 1.2 * w.h) s += words[j++].s;
    let end = words[j];
    let money = parseMoney(s + end.s, comma);
    if (!money && j > i) {
      j = i;
      end = w;
      money = parseMoney(w.s, comma);
    }
    if (!money) {
      const mark = /^(cr|dr)\.?$/i.exec(w.s);
      if (mark && tokens.length && !tokens[tokens.length - 1].mark && (tokens[tokens.length - 1].strict || cols)) tokens[tokens.length - 1].mark = mark[1].toUpperCase();
      else if (mark && cols) tokens.lead = mark[1].toUpperCase();
      else text.push(w);
      continue;
    }
    const nextMark = /^(cr|dr)\.?$/i.exec(words[j + 1]?.s || '');
    if (nextMark && !money.mark) {
      money.mark = nextMark[1].toUpperCase();
      j++;
    }
    tokens.push({ ...money, x0: w.x0, x1: end.x1, words: words.slice(i, j + 1) });
    i = j;
  }

  const cells = {};
  const moneyCols = cols?.filter((c) => ['debit', 'credit', 'amount', 'balance'].includes(c.role));
  if (moneyCols?.length) {
    const others = cols.filter((c) => !moneyCols.includes(c));
    for (const t of tokens) {
      const dist = (c) => Math.min(Math.abs(t.x1 - c.x1), Math.abs((t.x0 + t.x1 - c.x0 - c.x1) / 2), Math.abs(t.x0 - c.x0));
      const c = moneyCols.reduce((a, b) => (dist(b) < dist(a) ? b : a));
      const overlaps = t.x0 < c.x1 && t.x1 > c.x0;
      const other = others.some((o) => dist(o) < dist(c) && t.x0 < o.x1 && t.x1 > o.x0);
      if (other || !(overlaps || (t.strict && dist(c) < 45))) text.push(...t.words);
      else if (!cells[c.role] || (!cells[c.role].value && t.value)) cells[c.role] = t;
      else if (t.value) text.push(...t.words);
    }
    if (tokens.lead && cells.amount && !cells.amount.mark) cells.amount.mark = tokens.lead;
  } else {
    // No header found: the right-most amounts are "amount [balance]".
    const strict = tokens.filter((t) => t.strict);
    const lastText = text.length ? Math.max(...text.map((w) => w.x0)) : -Infinity;
    const tail = strict.filter((t) => t.x0 > lastText);
    const picked = (tail.length ? tail : strict.slice(-1)).slice(-3);
    if (picked.length === 3) [cells.debit, cells.credit, cells.balance] = picked;
    else if (picked.length) [cells.amount, cells.balance] = picked;
    for (const t of tokens) if (!picked.includes(t)) text.push(...t.words);
  }
  for (const r of ['debit', 'credit', 'amount']) if (cells[r] && !cells[r].value) delete cells[r];

  text.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const ref = cols?.find((c) => c.role === 'ref');
  const inRef = (w) => ref && w.x0 >= ref.x0 - 6 && /\d/.test(w.s) && (w.x0 + w.x1) / 2 <= ref.x1 + 20;
  return { cells, text: textOf(text.filter((w) => !inRef(w))) };
}

/** The date a statement runs up to, used to give a year to dates like "28 Dec". */
function statementEnd(text, dateOrder, now) {
  const limit = +now + 60 * 864e5;
  const found = [];
  const re = /\d{1,4}(?:st|nd|rd|th)?[-/.\s]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/gi;
  let m;
  while ((m = re.exec(text))) {
    if (m.index && /[\w]/.test(text[m.index - 1])) continue;
    const d = matchDate(text.slice(m.index, m.index + 24));
    if (!d || d.y == null) continue;
    const iso = toISO(d, dateOrder, null);
    if (iso && +new Date(iso) <= limit) found.push({ iso, at: m.index, end: m.index + d.len });
    re.lastIndex = m.index + Math.max(1, d.len);
  }
  for (let i = 1; i < found.length; i++) {
    const between = text.slice(found[i - 1].end, found[i].at);
    if (/^\s*(to|-|–|—|through|thru|until|till)\s*:?\s*$/i.test(between) && found[i].iso > found[i - 1].iso) return found[i].iso;
  }
  if (found.length) return found.map((f) => f.iso).sort().pop();
  const years = (text.match(/\b20\d\d\b/g) || []).map(Number).filter((y) => y <= now.getFullYear());
  return years.length ? `${Math.max(...years)}-12-31` : now.toISOString().slice(0, 10);
}

function toISO(d, order, end) {
  let { y, m, d: day } = d;
  if (d.a != null) {
    [day, m] = order === 'mdy' ? [d.b, d.a] : [d.a, d.b];
    if (m > 12) [day, m] = [m, day];
  }
  if (y == null) {
    if (!end) return null;
    y = +end.slice(0, 4);
    if (`${pad(m)}-${pad(day)}` > end.slice(5)) y--;
  }
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return day <= days ? `${y}-${pad(m)}-${pad(day)}` : null;
}

function detectOrder(dates, currency) {
  const nums = dates.filter((d) => d.a != null);
  if (nums.some((d) => d.a > 12)) return 'dmy';
  if (nums.some((d) => d.b > 12)) return 'mdy';
  // Fully ambiguous: the right reading keeps rows close together in time.
  const spread = (order) => {
    const t = nums.map((d) => +new Date(toISO(d, order, '2024-12-31')));
    return t.slice(1).reduce((s, v, i) => s + Math.abs(v - t[i]), 0);
  };
  if (nums.length > 2 && spread('dmy') !== spread('mdy')) return spread('dmy') < spread('mdy') ? 'dmy' : 'mdy';
  return currency === 'USD' ? 'mdy' : 'dmy';
}

function detectCurrency(text) {
  const count = {};
  const add = (k, n) => (count[k] = (count[k] || 0) + n);
  for (const c of CURRENCIES) add(c, (text.match(new RegExp(`\\b${c}\\b`, c === 'TRY' ? 'g' : 'gi')) || []).length);
  const n = (re) => (text.match(re) || []).length;
  add('GBP', n(/£/g));
  add('EUR', n(/€/g));
  add('INR', n(/₹/g) + n(/\b(IFSC|UPI)\b/g));
  add('PKR', n(/₨/g) + n(/\bPK\d{2}[A-Z]{4}|\bPakistan\b/g));
  add('NGN', n(/₦/g));
  add('USD', n(/\$/g));
  const [best] = Object.entries(count).sort((a, b) => b[1] - a[1]);
  return best[1] ? best[0] : null;
}

const BANKS = ['HBL', 'Habib Bank', 'Meezan Bank', 'UBL', 'United Bank', 'MCB', 'Allied Bank', 'Bank Alfalah', 'Bank Al Habib', 'Faysal Bank', 'Askari Bank', 'Standard Chartered', 'JS Bank', 'Easypaisa', 'JazzCash', 'NayaPay', 'SadaPay', 'HDFC', 'ICICI', 'State Bank of India', 'Axis Bank', 'Kotak', 'Emirates NBD', 'ADCB', 'Mashreq', 'Al Rajhi', 'HSBC', 'Barclays', 'Lloyds', 'NatWest', 'Santander', 'Nationwide', 'Halifax', 'Monzo', 'Starling', 'Revolut', 'Wise', 'Payoneer', 'PayPal', 'Chase', 'Bank of America', 'Wells Fargo', 'Citibank', 'Capital One', 'American Express', 'TD Bank', 'RBC', 'Scotiabank', 'Commonwealth Bank', 'Westpac', 'ANZ', 'DBS', 'Maybank'];

function detectAccount(text) {
  const head = text.slice(0, 4000);
  const hits = BANKS.map((b) => ({ b, i: head.search(new RegExp(`\\b${b}\\b`, 'i')) })).filter((h) => h.i >= 0);
  hits.sort((a, b) => a.i - b.i);
  const num = /\b(?:account|a\/c|acct|card)\s*(?:number|num|no|#)?\.?\s*[:#]?\s*((?:[\dxX*•]+[ -]?){1,6}\d{3,})/i.exec(head);
  return { bank: hits[0]?.b || null, last4: num ? num[1].replace(/\D/g, '').slice(-4) : null };
}

/** Collect raw transactions from every page. */
function collect(pages, comma, refYear) {
  const rows = []; // { date, lines, cells, section } or { opening }
  const heads = []; // text above the first row of a page, resolved at the end
  let cols = null;
  let section = 0;
  let closing = null;
  let forward = 0;

  for (const page of pages) {
    const lines = groupLines(page.words);
    let prev = null; // last transaction on this page, open for continuation text
    let lead = null; // dated line still waiting for its amount
    let pending = [];
    let curDate = null;
    let headerSeen = false;
    const pageStart = rows.length;
    for (let i = rows.length - 1; i >= 0 && !curDate; i--) curDate = rows[i].date;

    const chain = (from, list) => {
      const out = [];
      let y = from;
      for (const l of list) {
        if (l.y - y > 2.3 * l.h) break;
        out.push(l);
        y = l.y;
      }
      return out;
    };
    const flush = () => {
      if (prev) prev.after.push(...chain(prev.y, pending).slice(0, cols ? 12 : 3).map((l) => l.desc));
      pending = [];
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const header = findHeader(lines, i);
      if (header) {
        flush();
        // Anything read above the first table was a summary box, not transactions.
        if (!cols) rows.push(...rows.splice(pageStart).filter((r) => r.opening != null));
        cols = header.cols;
        prev = lead = null;
        headerSeen = true;
        i = header.end;
        continue;
      }
      const { date, rest } = readDate(line, cols, refYear);
      const { cells, text } = readCells(rest, cols, comma);
      const amount = cells.debit || cells.credit || cells.amount;
      const label = text || line.text;

      const isOpening = RE_OPENING.test(label);
      if (isOpening || (RE_CLOSING.test(label) && !(date && amount && cells.balance))) {
        flush();
        prev = lead = null;
        if (date) curDate = date;
        const monies = line.words.map((w) => ({ ...parseMoney(w.s, comma), x: w.x0 })).filter((t) => t.strict);
        const t = cells.balance || (cols ? monies[monies.length - 1] : monies[0]);
        if (t) {
          const v = t.neg || t.mark === 'DR' ? -t.value : t.value;
          if (isOpening) rows.push({ opening: v });
          else closing = v;
        }
        continue;
      }
      if (!date && (RE_TOTAL.test(line.text) || RE_JUNK.test(line.text))) {
        flush();
        prev = lead = null;
        continue;
      }
      if (!date && !amount && line.words.length <= 8) {
        const dir = RE_SECTION_IN.test(line.text) ? 1 : RE_SECTION_OUT.test(line.text) ? -1 : 0;
        const split = cols?.some((c) => c.role === 'debit' || c.role === 'credit');
        const gap = prev ? line.y - prev.y > 1.7 * line.h : true;
        if (dir && !split && gap && !lead) {
          flush();
          section = dir;
          prev = null;
          continue;
        }
      }

      if (date) curDate = date;
      if (date && !amount) {
        flush();
        prev = null;
        lead = { date, texts: [text] };
        continue;
      }
      if (!amount) {
        // Keep only words that sit under the description column.
        let words = line.words;
        if (cols) {
          const money = Math.min(...cols.filter((c) => ['debit', 'credit', 'amount', 'balance'].includes(c.role)).map((c) => c.x0));
          const dateCol = cols.find((c) => c.role === 'date');
          const ref = cols.find((c) => c.role === 'ref');
          words = words.filter((w) => w.x0 < money && !(dateCol && dateCol.x0 < money && w.x0 < dateCol.x1 && w.x1 <= dateCol.x1 + 12) && !(ref && w.x0 >= ref.x0 - 6 && w.x1 <= ref.x1 + 20));
        }
        line.desc = textOf(words);
        if (!line.desc) continue;
        if (lead) lead.texts.push(line.desc);
        else pending.push(line);
        continue;
      }

      // Undated amounts are only trusted inside a recognised table.
      if (!date && !lead && (!cols || !curDate || !(prev || headerSeen))) {
        flush();
        continue;
      }

      const before = [];
      if (lead && !date) before.push(...lead.texts);
      else if (pending.length) {
        if (!prev) {
          if (headerSeen) heads.push({ row: rows.length, prevRow: rows.length - 1, texts: pending.map((l) => l.desc) });
        } else {
          // Text between two rows: cut at the widest vertical gap.
          const ys = [prev.y, ...pending.map((l) => l.y), line.y];
          const gaps = ys.slice(1).map((y, k) => y - ys[k]);
          const max = Math.max(...gaps);
          let cut = gaps.indexOf(max);
          if (max < 1.12 * Math.min(...gaps)) cut = date ? pending.length : 0;
          else if (cut < pending.length) forward++;
          before.push(...pending.slice(cut).map((l) => l.desc));
          pending = pending.slice(0, cut);
        }
        flush();
      }
      prev = { date: date || lead?.date || curDate, before, text, after: [], cells, section, y: line.y };
      lead = null;
      pending = [];
      rows.push(prev);
    }
    flush();
  }
  for (const h of heads) {
    const before = rows[h.prevRow]?.after;
    if (forward || !before) rows[h.row].before.unshift(...h.texts);
    else before.push(...h.texts);
  }
  return { rows, closing };
}

const clean = (s) => s.replace(/\s+/g, ' ').replace(/^[\s|:;,.\-–]+|[\s|:;,\-–]+$/g, '').slice(0, 240);

/** Use the running balance to confirm (or correct) the direction of each row. */
function reconcile(items) {
  const tx = items.filter((r) => r.opening == null);
  let asc = 0;
  let desc = 0;
  for (let i = 1; i < tx.length; i++) {
    if (tx[i].balance == null || tx[i - 1].balance == null) continue;
    const delta = Math.abs(tx[i].balance - tx[i - 1].balance);
    if (same(delta, Math.abs(tx[i].amount))) asc++;
    if (same(delta, Math.abs(tx[i - 1].amount))) desc++;
  }
  const newestFirst = desc > asc || (desc === asc && tx.length > 1 && tx[0].date > tx[tx.length - 1].date);
  const seq = newestFirst ? [...items].reverse() : items;

  let prev = null;
  let group = [];
  for (const r of seq) {
    if (r.opening != null) {
      prev = r.opening;
      group = [];
      continue;
    }
    group.push(r);
    if (r.balance == null) continue;
    if (prev != null) {
      const delta = round(r.balance - prev);
      const sum = () => group.reduce((s, g) => s + g.amount, 0);
      let ok = same(sum(), delta);
      if (!ok && group.length <= 12) {
        // Fewest sign flips that explain the balance, doubtful rows first.
        let best = null;
        for (let mask = 1; mask < 1 << group.length; mask++) {
          let s = 0;
          let cost = 0;
          group.forEach((g, k) => {
            const flip = (mask >> k) & 1;
            s += flip ? -g.amount : g.amount;
            if (flip) cost += g.sure ? 3 : 1;
          });
          if (same(s, delta) && (!best || cost < best.cost)) best = { mask, cost };
        }
        if (best) {
          group.forEach((g, k) => {
            if ((best.mask >> k) & 1) g.amount = -g.amount;
          });
          ok = true;
        }
      }
      for (const g of group) g.check = ok ? 'ok' : 'mismatch';
    }
    prev = r.balance;
    group = [];
  }
  return seq.filter((r) => r.opening == null);
}

/**
 * Parse a statement.
 * options.dateOrder: 'dmy' | 'mdy' (otherwise detected); options.card: treat as credit card.
 */
export function parseStatement(pages, options = {}) {
  const now = options.now || new Date();
  const pageTexts = pages.map((p) => groupLines(p.words).map((l) => l.text).join('\n'));
  const text = pageTexts.join('\n');
  if (text.replace(/\s/g, '').length < 40) return { transactions: [], reason: 'scanned' };

  const comma = (text.match(/\d,\d{2}(?![\d,.])/g) || []).length > (text.match(/\d\.\d{2}(?![\d.,])/g) || []).length;
  const currency = detectCurrency(text);
  const card = options.card ?? /credit limit|minimum (payment|amount) due|minimum payment|total amount due/i.test(text);
  const refYear = +statementEnd(text, 'dmy', now).slice(0, 4);

  const { rows, closing } = collect(pages, comma, refYear);
  const dated = rows.filter((r) => r.date).map((r) => r.date);
  const dateOrder = options.dateOrder || detectOrder(dated, currency);
  const end = statementEnd(text, dateOrder, now);

  const anyMinus = rows.some((r) => r.cells?.amount?.neg);
  const items = [];
  for (const r of rows) {
    if (r.opening != null) {
      items.push(r);
      continue;
    }
    const date = toISO(r.date, dateOrder, end);
    if (!date) continue;
    const { debit, credit, amount, balance } = r.cells;
    const desc = clean([...r.before, r.text, ...r.after].filter(Boolean).join(' ')) || 'Transaction';
    const cell = debit || credit || amount;
    let dir;
    let sure = true;
    if (debit) dir = -1;
    else if (credit) dir = 1;
    else if (amount.mark) dir = amount.mark === 'CR' ? 1 : -1;
    else if (amount.neg) dir = card ? 1 : -1;
    else if (amount.pos) dir = 1;
    else if (card) dir = -1;
    else if (anyMinus) dir = 1;
    else if (r.section) dir = r.section;
    else {
      dir = RE_IN_WORDS.test(desc) ? 1 : -1;
      sure = false;
    }
    items.push({
      date,
      desc,
      amount: dir * cell.value,
      balance: balance ? (balance.neg || balance.mark === 'DR' ? -balance.value : balance.value) : null,
      sure,
      check: null,
    });
  }

  const ordered = card ? items.filter((r) => r.opening == null) : reconcile(items);
  if (card && ordered.length > 1 && ordered[0].date > ordered[ordered.length - 1].date) ordered.reverse();
  const transactions = ordered.map(({ date, desc, amount, balance, sure, check }) => ({
    date,
    desc,
    amount,
    balance,
    check: check || (sure ? null : 'guess'),
  }));
  // Rows from several sections (deposits, then withdrawals) still come out by date.
  transactions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    transactions,
    reason: transactions.length ? null : 'unrecognised',
    currency,
    card,
    dateOrder,
    ambiguousDates: dated.length > 0 && dated.every((d) => d.a != null && d.a <= 12 && d.b <= 12),
    closing,
    ...detectAccount(text),
  };
}
