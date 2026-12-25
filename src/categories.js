// Categories plus the keyword rules that guess one from a statement description.
export const CATEGORIES = [
  ['Groceries', '🛒', 'grocer|supermarket|super ?market|imtiaz|carrefour|tesco|sainsbury|asda|aldi|lidl|walmart|wal-mart|kroger|costco|whole foods|trader joe|rewe|edeka|big ?basket|blinkit|zepto|d-?mart|metro cash|al-?fatah|naheed|lulu|spinneys|morrisons|waitrose|coles|woolworths|\\bmart\\b'],
  ['Eating out', '🍽️', 'restaurant|cafe|coffee|starbucks|mcdonald|kfc|burger|pizza|food ?panda|swiggy|zomato|deliveroo|uber ?\\*? ?eats|just ?eat|doordash|grubhub|bakery|subway|domino|greggs|nando|talabat|dining|biryani'],
  ['Transport', '🚕', 'uber|careem|lyft|indrive|bykea|\\bola\\b|\\btfl\\b|railway|\\btrain|metro|parking|toll|\\bbus\\b|taxi|\\bm-?tag\\b|fastag|irctc'],
  ['Fuel', '⛽', 'fuel|petrol|\\bshell\\b|\\bpso\\b|total ?energies|texaco|chevron|exxon|\\besso\\b|\\bbp\\b|caltex|filling station|gas station'],
  ['Bills', '💡', 'electric|\\bk-?electric|\\blesco|iesco|\\bssgc|sngpl|utility|water|\\bgas\\b|broadband|internet|\\bptcl|nayatel|stormfiber|jazz(?!cash)|telenor|zong|ufone|airtel|\\bjio\\b|vodafone|\\bee\\b|\\bo2\\b|verizon|at&t|t-mobile|comcast|mobile (top|load)|\\bbill\\b|council tax'],
  ['Rent and housing', '🏠', '\\brent\\b|landlord|mortgage|letting|maintenance fee|housing society'],
  ['Shopping', '🛍️', 'amazon|amzn|daraz|flipkart|myntra|ebay|ali ?express|temu|shein|ikea|\\bzara\\b|h&m|primark|target|best buy|argos|noon\\b|khaadi|outfitters|clothing|store\\b'],
  ['Subscriptions', '📺', 'netflix|spotify|youtube|disney|prime video|apple\\.com|icloud|google ?\\*|google (one|play|storage)|microsoft|adobe|openai|chatgpt|claude|canva|hulu|audible|patreon|subscription'],
  ['Health', '💊', 'pharma|chemist|hospital|clinic|doctor|medical|dental|dentist|\\blab\\b|boots|walgreens|\\bcvs\\b|\\bgym\\b|fitness'],
  ['Education', '🎓', 'school|college|university|tuition|udemy|coursera|academy|\\bbooks?\\b'],
  ['Travel', '✈️', 'airline|airways|\\bpia\\b|emirates(?! nbd)|ryanair|easyjet|indigo|hotel|airbnb|booking\\.com|expedia|agoda|makemytrip'],
  ['Cash', '💵', '\\batm\\b|cash withdraw|cash wdl|cash w/d|\\bcwdr\\b|cashpoint'],
  ['Bank fees and tax', '🏦', '\\bfees?\\b|charges?\\b|\\bfed\\b|excise|withholding|\\bwht\\b|\\btax\\b|\\bgst\\b|\\bvat\\b|zakat|sms alert|overdraft|interest charged|stamp duty|hmrc|\\birs\\b'],
  ['Insurance', '🛡️', 'insurance|takaful|\\blic\\b|premium'],
  ['Giving', '🎁', 'charity|donation|edhi|shaukat khanum|gift|sadqa'],
  ['Business', '💼', 'facebk|facebook|meta ads|google ads|adwords|fiverr|upwork|hostinger|godaddy|namecheap|shopify|semrush|ahrefs|mailchimp|linkedin'],
  ['Transfer', '🔁', 'credit card payment|card payment received|payment thank you|own account|self transfer|internal transfer|to savings|from savings|transfer to savings'],
  ['Other', '📦', ''],
];
export const INCOME = [
  ['Salary', '💰', 'salary|payroll|wages|gehalt|\\bpay ?roll'],
  ['Business income', '💼', 'payoneer|stripe|paypal|fiverr|upwork|invoice|shopify|ebay|amazon'],
  ['Interest and profit', '📈', 'interest|profit|dividend'],
  ['Refund', '↩️', 'refund|reversal|cashback|returned'],
  ['Transfer', '🔁', CATEGORIES.find((c) => c[0] === 'Transfer')[2]],
  ['Other income', '➕', ''],
];

const compiled = [CATEGORIES, INCOME].map((list) => list.filter((c) => c[2]).map(([name, , re]) => [name, new RegExp(re, 'i')]));
const icons = new Map([...INCOME, ...CATEGORIES].map(([n, i]) => [n, i]));
export const iconOf = (name) => icons.get(name) || '📦';
export const namesFor = (amount) => (amount < 0 ? CATEGORIES : INCOME).map((c) => c[0]);

const NOISE = /^(pos|upi|visa|vis|dd|so|cr|dr|bp|debit|credit|card|purchase|payment|paid|pymt|transfer|trf|txn|transaction|ibft|raast|neft|imps|rtgs|ach|ppd|contactless|online|mobile|to|from|at|the|via|ref|no|id|inward|outward|funds|fund|bank|direct|standing|order|faster|zelle)$/i;

/** A short stable name for the other party, used to remember category choices. */
export function merchantKey(desc) {
  return desc
    .toLowerCase()
    .split(/[\s/*\-_,:;|()]+/)
    .filter((w) => w.length > 1 && !/\d/.test(w) && !NOISE.test(w))
    .slice(0, 2)
    .join(' ');
}

/** rules: { merchantKey: { in?: category, out?: category } } learnt from the user's own edits. */
export function categorise(desc, amount, rules = {}) {
  const learnt = rules['k:' + merchantKey(desc)]?.[amount < 0 ? 'out' : 'in'];
  if (learnt) return learnt;
  const hit = compiled[amount < 0 ? 0 : 1].find(([, re]) => re.test(desc));
  return hit ? hit[0] : amount < 0 ? 'Other' : 'Other income';
}
