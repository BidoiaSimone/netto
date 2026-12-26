# netto

A personal money tracker for the phone: accounts, transactions, investments and net worth. The app and your data live
on the phone: no accounts, no server, no cloud service holding your numbers.

## What it does

- **Home** — net worth at a glance, split into liquid, invested and immobilized, one-tap buttons for what you add most,
  last month's wrap-up and the latest transactions
- **Transactions & Recurring** — income, expenses and transfers, with tags, categories, refunds, foreign currencies and
  rules that post themselves when due
- **Assets** — every account and its balance, with reconciliation reminders
- **Investments** — trades, holdings, live prices (Yahoo Finance) in euros, target allocation
- **Insights & Categories** — this month and where it's heading, budgets, spending by category and by tag
- **Backups** — a full JSON export, saved where you choose, and restore

Money is stored as integer cents, so totals never drift. netto speaks English and Italian: it follows the device's language,
and Settings > Language changes it. It opens and works with no connection; only prices and exchange rates need one.

## How it runs

It's a PWA: a web page installed on the home screen. The backend is bundled into a Web Worker, on SQLite compiled to
WebAssembly, and the database is a file in the browser's private storage. Prices come through a small Cloudflare Worker.
Every push to `mobile-only` publishes it on GitHub Pages: see [pwa/README.md](pwa/README.md).

Requires Node.js to build and test (24, like the publishing workflow).

```bash
npm install
npm run pwa:preview        # build and serve on http://localhost:4173/HTML/Home.html
```

| Command | What it does |
| --- | --- |
| `npm test` | run every test in `tests/` |
| `npm run pwa:build` | build the app into `dist/pwa` |
| `npm run pwa:preview` | build and serve it locally |
| `npm run pwa:proxy:deploy` | deploy the price proxy to Cloudflare |

## Project layout

```
backend/
  config/       settings, account kinds, currencies
  db/           connection, numbered migrations
  server/       routes → validation → services
frontend/
  HTML/Home.html  the single page
  CSS/            one file per topic, in load order
  JS/             core helpers, pages, dialogs, charts, settings
pwa/            the build, what the backend runs on in the browser, the price proxy
tests/          node --test suites
```

[CODE_MAP.md](CODE_MAP.md) explains where everything lives and why, file by file.

## Your data

- It's only on your phone: save a backup now and then (Settings > Save backup). netto reminds you after a week without one.
- Downloaded backups are git-ignored — never commit them.
- Every schema change is a new migration; a copy of the database is saved before one runs.

## License

ISC
