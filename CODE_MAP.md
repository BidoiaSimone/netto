# netto — code map

Where everything lives, and why. Every file starts with a comment saying what it does, so this page
only gives the big picture.

netto is a phone app: the page, the backend and the database all run on the phone, with no server. It used to run on
the Mac too; that part was removed in Dec 2026 (see "What was removed" at the end).

## How a request flows

```
page (frontend/JS)                         backend, in a Web Worker                    database (backend/db)
───────────────────────                    ───────────────────────                     ─────────────────────
dialogs/transactionDialog.js  ── POST /transactions ──▶  routes/transactionRoutes.js
                                                           │ validation/transactionValidation.js  (is it valid? euros → cents)
                                                           ▼
                                                          INSERT INTO transactions  ──▶  triggers update accounts.balance
core/dataRefresh.js  ◀── every page reloads its data ──  (GET /accounts, /transactions, …)
```

- The page and the backend talk with messages (`core/localApi.js` ↔ `pwa/browserBackend/apiWorker.js`), written like HTTP.
- **routes/** only deal with the request and the answer: read it, call validation or a service, send the answer.
- **validation/** checks what the frontend sent and turns it into database values (cents, ids).
- **services/** hold the logic: holdings from trades, backups, market prices, net worth.
- **utils/** are small helpers with no knowledge of the app (money conversion, dates, errors).

Money is integer **cents** in the database and **euros** in the API. The conversion happens only in
`backend/server/utils/moneyConversion.js`.

## Backend

```
backend/
├── config/
│   ├── accountKinds.js              account kinds and their liquidity class (cash, restricted, personal-use)
│   ├── appSettings.js               the settings stored with your data (app_settings): defaults and allowed ranges
│   ├── databaseFile.js              the name of the database file (the tests use one in memory)
│   └── currencies.js                the foreign currencies a transaction can be paid in, with their decimals (minor units)
├── db/
│   ├── databaseConnection.js        opens money.db (everyone requires this), runs migrations, checks balances
│   ├── balanceIntegrityCheck.js     warns at startup if a stored balance doesn't match its transactions
│   ├── firstRecordedDate.js         date given to "opening position" trades
│   ├── migrations/
│   │   ├── migrationRunner.js       runs the migrations the database hasn't had yet (PRAGMA user_version)
│   │   ├── allMigrationsInOrder.js  the list; position = migration number
│   │   ├── copyBeforeMigrating.js   the copy of the database saved before an upgrade
│   │   └── 001-…js … 024-…js        one file per schema change, never edited once applied (010: tags, 011: budgets, 012: forecast,
│   │                                013: forecast events linked to investments, 014: foreign currency, 015: investment targets + settings,
│   │                                016: spending pace of a category, daily / occasional, for the month projections,
│   │                                017: goals paid for by cutting back, 018: ids of transactions sent later by the phone,
│   │                                019: the imported "Old tracker" account is cash, not a bank account,
│   │                                020: the last price of each investment, for when Yahoo doesn't answer,
│   │                                021: each category's icon and colour, 022: income linked to a goal,
│   │                                023: a refund pays back an expense category; the view income_and_spending,
│   │                                read by every total of income and spending, counts it as less spending there),
│   │                                024: a reconciliation is an expense ("Unrecorded spending", One-off) or an income
│   │                                ("Unrecorded income"), marked is_reconciliation so its amount stays locked)
└── server/
    ├── middleware/
    │   └── answerErrorsWithoutLoggingData.js   an error's message goes to the page, never to the log
    ├── routes/
    │   ├── apiRouter.js             mounts every route file below (order matters for /investments)
    │   ├── accountRoutes.js         /accounts  (+ close, reopen, reconcile)
    │   ├── transactionRoutes.js     /transactions
    │   ├── currencyRoutes.js        /currencies, /exchange-rates/:currency?date= (to prefill the euros)
    │   ├── recurringTransactionRoutes.js /recurring-transactions (rules: add, edit, pause, delete)
    │   ├── categoryRoutes.js        /categories: income and expense ones (rename / merge / move, spending pace, icon + colour)
    │   ├── tagRoutes.js             /tags (add / rename or merge / dates / delete), /tags/report
    │   ├── budgetRoutes.js          PUT /categories/:id/budget, GET /budgets/this-month
    │   ├── investmentTradeRoutes.js /investments/trades
    │   ├── investmentTargetRoutes.js /investments/targets, /investments/allocation?new_money= (before the holdings, like the trades)
    │   ├── investmentHoldingRoutes.js /investments, /investments/history, /investments/:ticker
    │   ├── netWorthRoutes.js        /net-worth
    │   ├── monthWrapUpRoutes.js     /month-wrap-up, /month-wrap-up/dismiss
    │   ├── reconciliationReminderRoutes.js /reconciliation-reminders
    │   ├── settingRoutes.js         /settings (the ones stored with your data)
    │   └── backupRoutes.js          /export, /import
    ├── validation/
    │   ├── accountValidation.js
    │   ├── transactionValidation.js
    │   ├── tagValidation.js         a tag (name, trip dates) and the tags sent with a transaction
    │   ├── recurringTransactionValidation.js
    │   └── tradeValidation.js       also checks a new ticker exists on Yahoo
    ├── services/
    │   ├── holdingsCalculator.js    replays trades → shares, cost, realized gains (average cost)
    │   ├── tradeCashTransactions.js keeps a trade's cash transaction in step with the trade
    │   ├── transactionTags.js       saves a transaction's tags (creating typed new ones), lists every transaction's tags
    │   ├── tagReport.js             per tag: spent, received, net, count, dates, spending by category, other currencies + exchange cost
    │   ├── foreignCurrencyAmounts.js a foreign-currency transaction as the API shows it: charged rate, exchange cost (pure maths)
    │   ├── exchangeRates.js         market rates (cached, time-limited), and filling in the ones missing (saved offline)
    │   ├── budgetCalculator.js      limit in effect each month; this month's progress + projection; budget vs actual (prorated)
    │   ├── recurrenceSchedule.js    dates of a recurring rule (every N weeks / months / years)
    │   ├── recurringTransactionPoster.js adds the due recurring transactions (at start, after changes, each new day)
    │   ├── holdingValuation.js      holding rows → API shape, + live value
    │   ├── investmentApps.js        which app each position is held in (a label; one row of app_settings, so no migration)
    │   ├── investmentPriceHistory.js price history for the chart (cached 15 min)
    │   ├── netWorthCalculator.js    accounts + investments at today's prices
    │   ├── targetAllocation.js      the maths only: drift from the targets, splitting new money without selling (water-filling)
    │   ├── monthWrapUp.js           last month in a few lines for Home, shown from the 1st until closed
    │   ├── reconciliationReminders.js which accounts are due to be counted again
    │   ├── appSettings.js           reads and saves the settings of config/appSettings.js
    │   ├── yahooFinanceMarketData.js prices and history from Yahoo, converted to EUR
    │   ├── livePrices.js            today's price of a holding: asked once a minute at most, else the last one kept
    │   ├── jsonBackupExport.js      builds the "Save backup" file
    │   └── jsonBackupImport.js      restores one (also old formats), all or nothing
    └── utils/
        ├── moneyConversion.js       convertEurosToCents / convertCentsToEuros
        ├── localDates.js            today as YYYY-MM-DD, date parsing
        └── httpErrors.js            errors that carry their HTTP status
```

**Tags** (migration 10) group transactions across categories, e.g. a trip. `tags` holds the tags (name, optional
dates); `transaction_tags` links them to transactions, one row per pair, by id. A transaction's tags travel with it:
POST / PUT /transactions take `tag_ids` (existing) and `new_tag_names` (typed in the dialog, created in the same
database transaction), and GET /transactions returns `tags: [{ id, name }]`. Recurring rules have no tags.

**Budgets** (migration 11) are monthly limits per expense category, with history: each row of `category_budgets`
says "from this month on, the limit is X" (NULL = no budget), and a month's limit is the newest row on or before it,
so changing a budget never rewrites how past months are judged. `services/budgetCalculator.js` does all the maths:
this month's progress and projection for Insights, and budget vs actual for the month's wrap-up (each month's limit × the
share of that month in the period, so partial months are prorated by days).

**Foreign currency** (migration 14). Accounts stay in euros and every balance and total uses the euros charged
(`amount`). A transaction can also remember what it cost in another currency: `original_currency` ("JPY") and
`original_amount_minor`, in that currency's own minor units (the yen has no decimals, the Kuwaiti dinar three: see
`config/currencies.js`), plus `original_market_rate`, that day's market rate (units per 1 €). The rate is looked up when
the transaction is saved (`services/exchangeRates.js`); offline, or for transactions added by a recurring rule, it's
left empty and filled in later by `fillMissingMarketRates` (at startup, after recurring transactions are added, after
such a save). `services/foreignCurrencyAmounts.js` turns those columns into what the API shows: `original_amount`,
`charged_rate`, `exchange_cost`. Tag totals (`tagReport.js`) add them up per currency for a trip.

**Target allocation and settings** (migration 15). `investment_targets`: the target share of each ticker, in basis
points (70% = 7000, integers so "adds up to 100%" is exact). `app_settings`: preferences that belong with your data and
travel in the JSON backup (drift threshold, reconciliation intervals); which ones exist and
their ranges are in `config/appSettings.js`. `services/targetAllocation.js` is the maths: drift, and the split of new
money that never sells (it fills the fund furthest below its target first).

**Reconciliation reminders** (no migration). `reconciliationReminders.js`: open accounts whose `last_reconciled` is older
than their interval.

## Frontend

`frontend/HTML/Home.html` is the only page. Each page is a `<section data-page="…">` in it.
It loads `JS/themeBeforeFirstPaint.js` (a normal script, so the theme, colour and layout are set before anything is drawn)
and `JS/main.js` as an **ES module**: every other JS file is reached through `import` statements, so
each file says at the top exactly what it uses and where it comes from.

```
frontend/JS/
├── main.js                          connects every feature, then loads the data (start reading here)
├── themeBeforeFirstPaint.js
├── core/                            shared by everything
│   ├── apiClient.js                 callApi(): asks the backend, turns an error answer into an Error
│   ├── localApi.js                  the messages to and from the Web Worker the backend runs in
│   ├── addTransaction.js            adds a transaction; asks first when it's the same one twice in a row
│   ├── appSettings.js               the settings stored with your data: load, save, bind a number input to one
│   ├── currencies.js                the currency list (from the backend) and how foreign amounts are written
│   ├── appState.js                  data shared by several pages (accounts, transactions, …)
│   ├── dataRefresh.js               loadAllData(), runThenReloadAllData()
│   ├── i18n.js                      the language of Settings > Language: t("…") / tp("…") for the code's texts,
│   │                                translatePage() for Home.html's, the backend's messages, dateLocale
│   ├── italian.js                   every English text and its Italian (+ the backend's messages with a name inside)
│   ├── domHelpers.js                elementById, createElement, fillTableBody, …
│   ├── decimalInputs.js             decimal fields that take "12,50" (the Italian keyboard's comma)
│   ├── formatting.js                euro / share / date formats, animated amounts
│   ├── accountPickers.js            the account dropdowns
│   ├── accountKinds.js              account kind labels (same list as backend/config)
│   ├── netWorthGroups.js            Home's 3 groups: liquid (cash + vouchers), investments, immobilized (car); bar widths
│   ├── categoryPickers.js           the category dropdowns (only the kind the transaction type uses)
│   ├── categoryIcons.js             the categories' icon set and colours (white drawing on a colour circle), guesses from a name
│   ├── transactionDisplay.js        the coloured +/− amount cell (with the foreign amount under it), the ↻ for recurring ones,
│   │                                Pocket's round icon of each row and its day ("Yesterday")
│   ├── recurrenceDates.js           next dates and "Every month on the 5th" (same maths as the backend)
│   └── errorBanner.js               the red line at the top
├── app/                             the page frame
│   ├── pageNavigation.js            #hash → which section is shown
│   ├── dialogWindows.js             openDialog(), data-open / data-close buttons
│   ├── sheetPosition.js             keeps an open sheet inside what you see while the keyboard is up (visualViewport)
│   ├── refreshWhenBack.js           back in netto after more than a minute away: reload the data
│   ├── phoneMenu.js                 the sliding menu, the top bar with the page name and the eye button
│   └── phoneTables.js               each table in a box that scrolls sideways, so it can fill its card
├── pages/                           one file per page
│   ├── monthWrapUp.js               Home: the month's wrap-up card and its "Got it"
│   ├── quickAdd.js                  Home: one-tap buttons for your most frequent transactions, Undo / Change
│   ├── homePage.js                  net worth + liquid / investments / immobilized cards and bar, latest transactions
│   ├── reconciliationReminders.js   accounts due to be reconciled: a line on Home
│   ├── assetsPage.js  + assetsPieChart.js
│   ├── transactionsPage.js          list + filters (+ the day rows and round icons Pocket shows)
│   ├── recurringPage.js             recurring transactions and what they add up to per month
│   ├── categoriesPage.js  + tagManagement.js (the Tags list under the categories; loads the tags for everyone)
│   │                       (expense categories also have their monthly budget field and "every day / one-off" here)
│   ├── investmentsPage.js  + investmentPriceHistoryChart.js + targetAllocation.js (targets, drift, where to put new money)
│   ├── insightsPage.js  + monthProjection.js + tagInsights.js
│   │                       + budgetProgress.js (This month > Budgets: a bar per budgeted category)
├── dialogs/                         add / edit windows
│   ├── transactionDialog.js  + transactionTagPicker.js (the Tags field: chips, Enter to add, date suggestions)
│   │                         + foreignCurrencyFields.js ("Paid in JPY": the euros prefilled at the market rate, the exchange cost)
│   ├── quickReconcileDialog.js      reconcile one account, from a reminder
│   ├── accountDialog.js
│   ├── tradeDialog.js
│   ├── recurringTransactionDialog.js
│   ├── categoryLookDialog.js        a category's icon and colour picker (Categories page)
│   ├── transactionCategoryChips.js  Pocket: the most used categories as round icons in the transaction window
│   └── reconcileDialog.js
├── charts/                          drawing only, no app data
│   ├── lineChart.js
│   ├── chartAxis.js             value axis, date labels, tooltip placement (shared)
│   ├── horizontalBarChart.js
│   └── svgHelpers.js
└── settings/                        Settings page and the preferences it controls
    ├── themeAndAccentColor.js       Settings > Theme, Color and Layout
    ├── languageSetting.js           Settings > Language: English or Italiano on this device (reloads the page)
    ├── privacyMode.js
    └── backupSettings.js
```

`frontend/CSS/` is split the same way into numbered files (`01-theme-colors.css` … `37-ui-pocket.css`; `31-phone.css` holds the menu, the top bar and
how the tables fit the screen; some numbers are missing: those files styled pages that are gone).
Home.html loads them in number order; the order matters because a later rule wins over an earlier one
with the same specificity.

## Layouts

Settings > Layout picks how the pages are arranged and drawn, per device (localStorage, like the theme). It's only CSS:
`<html data-ui="classic|pocket">`, set by `themeBeforeFirstPaint.js` and changed by `settings/themeAndAccentColor.js`.

| layout | file | what it looks like |
| --- | --- | --- |
| Classic | (the base files 01–33) | dark green with glows; the menu (`#sidebar`) slides in from ☰ |
| Pocket | `37-ui-pocket.css` | drawn like an iOS app: a tab bar at the bottom (the same `#sidebar`), a round +, dialogs as sheets |

- The links stay in Classic's order in Home.html; Pocket reorders them with flex `order`.
- **Pocket's tab bar has five tabs.** A page that doesn't get one sits under one that does: `<section data-under="…">`
  keeps that tab lit (`app/pageNavigation.js`), a `.page-switch` at the top of both pages moves between them, and
  the page's link is hidden in the tab bar (`37-ui-pocket.css`). The round + always adds a transaction; Recurring, Assets
  and Investments keep their own button at the top.
- **There's one layout for every screen size.** On a screen wider than a phone the same app sits in a column in the
  middle (the last rule of `37-ui-pocket.css`). A few table columns that don't fit a phone are still hidden by `31-phone.css`.

## Languages: English and Italian

Settings > Language picks English or Italiano, per device (localStorage, like the theme). Until one is picked, a device follows its own language (`navigator.languages`):
Italian if it's Italian, English otherwise. Everything is written in English, and the English is the key:

- **Home.html** stays in English; at startup `translatePage()` (core/i18n.js) looks up each of its texts and its
  placeholder / title / aria-label attributes in `core/italian.js`. In Italian, `themeBeforeFirstPaint.js` keeps the
  page invisible until then (`data-translating`), so the English never flashes. `translate="no"` leaves an element
  as it is; `data-i18n="…"` gives it its own key, for an English word with two Italian ones ("Income (type)": Entrata).
- **The JS** writes `t("Saved")`, `t("{count} days ago", { count })` and `tp(count, "{count} day", "{count} days")`.
  Constants can call `t()` where they're defined: the language never changes while the page is open (a change reloads).
- **The backend speaks English.** `core/apiClient.js` passes its error messages through `translateServerMessage()`
  (exact ones, then the patterns at the end of italian.js). Categories, accounts and tags are your data: never translated.
- **Amounts** keep the Italian style in both languages (1.234,56 €); **dates** follow the language (`dateLocale`).
- **Adding a text:** write it in English, then add it to `core/italian.js`. `tests/translations.test.js` fails and
  names any text of Home.html, t() or tp() that has no Italian yet.

## The build (pwa/)

`npm run pwa:build` puts the app in `dist/pwa`: `backend/` is bundled into a Web Worker that runs on SQLite WASM (the
data is in the browser's private storage, OPFS). Prices come through a Cloudflare Worker (`pwa/priceProxy/`). GitHub Pages
serves `dist/pwa`, published at every push to `mobile-only` (`.github/workflows/deploy-pwa.yml`). See `pwa/README.md`.

## Tests

```
npm test
```

runs every `tests/*.test.js` file with Node's built-in test runner (`node --test`, no extra packages)
and prints `ok` / `not ok` for each test, then the totals. The whole suite takes a few seconds.

**Your data is never touched.** Before anything from `backend/` is loaded, `tests/helpers/testEnvironment.js`
sets `NETTO_DATABASE_FILE=:memory:` (a database that only exists in RAM, built by the migrations and gone when
the test ends). It also stops if the database it
got isn't the in-memory one. Each test file runs in its own process, so each starts from an empty database.

**No internet.** Yahoo Finance is replaced by `tests/helpers/fakeYahooFinanceMarketData.js`: fixed current
prices for VWCE.MI and AAPL, a made-up daily price history, and fixed exchange rates (160 JPY, 1,25 USD, 0,8 GBP and
0,3125 KWD per euro; `setFakeExchangeRatesReachable(false)` plays "offline"). Any other ticker or currency behaves like an unknown one.

```
tests/
├── helpers/
│   ├── testEnvironment.js              require FIRST: in-memory database, fake Yahoo
│   ├── fakeYahooFinanceMarketData.js   fixed prices and price history
│   ├── testServer.js                   the real API router on a free port; callApi(method, path, body)
│   ├── fakeDataset.js                  buildFakeDataset(): accounts of every kind, categories, ~21 months of
│   │                                   transactions, a reconciliation, a recurring rule, trades on 2 tickers,
│   │                                   a tagged trip ("Lisbon 2025")
│   └── balanceRule.js                  stored balance = opening + in − out, checked in SQL and in JavaScript
├── removedPagesData.test.js            goals, forecast plan and old settings survive a backup and a restore
├── refunds.test.js                     a refund is less spending in the category it pays back
├── errorLogging.test.js                errors are answered, never logged with your data
├── migrations.test.js                  empty and version-0 databases reach the latest version, data intact
├── translations.test.js                every text of Home.html and every t() / tp() has its Italian, {values} kept, the backend's messages
├── balances.test.js                    add / edit / delete every kind of transaction: balances stay right
├── validation.test.js                  category kinds, closed accounts, euros → cents (1.005 → 101), refusals
├── categories.test.js                  rename, merge, move to the other kind (and when it's blocked), icon + colour
├── spendingPace.test.js                daily vs occasional categories in the month projections (migration 16)
├── tags.test.js                        migration 10, a transaction's tags, rename / merge / delete, totals, JSON backups
├── budgets.test.js                     migration 11, setting limits (history), partial months, projection, budget vs actual
├── foreignCurrency.test.js             minor units (JPY 0, EUR 2, KWD 3), rates, exchange cost, offline fill-in, recurring, trip totals, backups, migration 14
├── targetAllocation.test.js            drift, the no-selling split (balanced, far off, too little money, no target), targets API, settings, backups
├── reconciliationReminders.test.js     the intervals per kind, never the car or closed accounts, 0 = off
├── reconciliationsAsSpending.test.js   counting less = One-off expense, more = income; locked details; old ones and old backups converted
├── monthWrapUp.test.js                 totals = the month's transactions, shown once until closed, months before any record
├── liquidity.test.js                   /net-worth by_liquidity adds up to net_worth
├── investmentApps.test.js             the app label of a position: set, change, clear, one spelling per app, trades, backups
└── homeNetWorthGroups.test.js          Home's liquid + investments + immobilized = net worth, the car only in immobilized, bar = 100%
```

**Adding a test.** Put it in the file of its area, or create `tests/<area>.test.js` (the `.test.js` ending is
what `npm test` looks for). A new file starts like the existing ones:

```js
const { openTestDatabase } = require("./helpers/testEnvironment.js"); // ALWAYS the first line
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers/testServer.js");
const { buildFakeDataset } = require("./helpers/fakeDataset.js");

const db = openTestDatabase();
let callApi, stopServer, dataset;
before(async () => {
  ({ callApi, stopServer } = await startTestServer());
  dataset = await buildFakeDataset(callApi, db);   // dataset.accountIds.cash, dataset.categoryIds.rent, …
});
after(() => stopServer());

test("what should be true, in a sentence", async () => {
  const { status, body } = await callApi("POST", "/transactions", { type: "expense", amount: 5, from_account_id: dataset.accountIds.cash });
  assert.equal(status, 201);
});
```

`testEnvironment.js` must come first because `databaseConnection.js` opens the database the moment it is
required. To run one file only: `node --test tests/budgets.test.js`.

## Naming conventions

- Names say what a thing is or does in full: `convertEurosToCents`, `rebuildHoldingFromTrades`,
  `countedAmountByAccountName`. No one-letter variables outside of very short arrow functions.
- Functions are verbs (`loadAccounts`, `renderAssetsPage`, `openTradeDialog`); data is nouns.
- `load…` fetches from the server, `render…` / `draw…` updates the page from data already loaded,
  `initialize…` connects buttons and forms once at startup.
- Backend files: `…Routes.js` (HTTP), `…Validation.js`, services named after what they compute.
- Accounts and categories are always identified by **id**, never by name, in the database and on the
  pages (dropdown values, filters, reconcile inputs...): renaming one can't break anything.
- The HTML element ids (`tx-form`, `inv-gain`, …) and the API's JSON field names are unchanged, so the
  HTML and any saved JSON backups keep working.

## What was removed (Dec 2026)

Everything made for the computer: the Express server on the Mac with its background service and daily backups, netto light,
the sidebar layout, and the pages the phone never showed (Goals, Statements, Forecast, Year in review, the charts, liquidity
and category trends of Insights, and part of Settings).

**The data of those pages is kept.** The tables of the goals (migrations 17 and 22) and of the forecast plan (12 and 13) are
still in the database, still in every backup and still restored from one; nothing shows them. Don't edit or remove those
migrations. The code is in git, on `main` before the `mobile-only` branch was merged.
