# Money Manager

Upload bank statements as PDFs. The app reads the transactions, sorts them into categories and keeps them, like a money manager app.

**To use it:** open `index.html` in a browser. There is nothing to install.

- Reads PDF statements in many layouts, including password-protected ones and credit cards
- Shows every row for checking before it is saved, and tests the amounts against the statement's running balance
- Skips transactions that were already added
- Monthly overview, search, budgets, several accounts and currencies, transactions added by hand
- CSV export, plus backup and restore

**Privacy:** statements are read on your device. The page is set up so the browser blocks it from sending data anywhere.

**Your data lives in one browser.** Clearing browser data deletes it, and other devices do not see it. Use Settings > Save backup.

**Limits:** scanned or photographed statements cannot be read (there is no OCR). A bank with an unusual layout may need a change in `src/parser.js`.

## Keeping records in Google Drive

Send Claude Code a PDF statement in this project. It adds the transactions to the `Money Manager records` Google Sheet and files the PDF in Drive, following `CLAUDE.md`. This is separate from the browser app: the two do not share data, and statements sent this way are read by Claude.

## Development

```
npm install
npm test         # reads the made-up statements in test/fixtures
npm run build    # bundles src/ into index.html
```

| File | Purpose |
|---|---|
| `src/pdf.js` | PDF to positioned words |
| `src/parser.js` | Words to transactions |
| `src/categories.js` | Categories and their keywords |
| `src/store.js` | Storage, duplicates, balances |
| `src/app.js` | Screens |

Never commit real statements. `/statements/` is ignored by git for local testing.
