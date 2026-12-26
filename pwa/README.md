# Building and publishing netto

The plan is the doc "netto come PWA — mappa del deploy". In short: the phone holds the app **and** the data, a
Cloudflare Worker fetches the prices, and GitHub Pages only serves the files.

```
phone (pages + backend in a Web Worker + SQLite WASM in OPFS)  →  Cloudflare Worker (prices only)  →  Yahoo Finance
```

## How it works

`backend/` is bundled into a Web Worker (`browserBackend/apiWorker.js`),
with stand-ins for what only exists in Node:

| In Node (the tests)        | In the app                                                        |
| -------------------------- | ----------------------------------------------------------------- |
| `better-sqlite3`           | `browserBackend/betterSqlite3OverWasm.js` (SQLite WASM, file in OPFS) |
| `express` + HTTP           | `browserBackend/expressRouterInTheBrowser.js` (messages, no port) |
| `yahoo-finance2`           | `browserBackend/yahooFinanceThroughPriceProxy.js` → `priceProxy/` |

The page's `callApi` posts to the worker (`frontend/JS/core/localApi.js`). The tests run the same backend in Node, with
the real `better-sqlite3` and `express`: that's the only thing those two packages are here for.

## Commands

```bash
npm run pwa:build          # -> dist/pwa (NETTO_PRICE_PROXY_URL=... for prices)
npm run pwa:preview        # build + serve on http://localhost:4173/HTML/Home.html
npm run pwa:proxy:deploy   # publish priceProxy/ on Cloudflare (asks to log in the first time)
```

Publishing: `.github/workflows/deploy-pwa.yml` builds and deploys to GitHub Pages on every push to `mobile-only`.
