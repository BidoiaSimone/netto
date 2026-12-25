/* WHICH APP EACH POSITION IS HELD IN (Investments > Holdings), e.g. VWCE.MI -> "Trade Republic"
 * Set by the App field of a trade (routes/investmentTradeRoutes.js). Only a label: no total or calculation uses it. One per ticker, stored together as one row of app_settings
 * (migration 15): { "VWCE.MI": "Trade Republic", ... }. It isn't a column of `investments`, because those rows are
 * rebuilt from the trades. Being in app_settings, the labels travel in the JSON backup like the settings do.
 * It isn't in config/appSettings.js either: those are all numbers, changed from GET / PUT /settings.
 */

const db = require("../../db/databaseConnection.js");

const INVESTMENT_APPS_KEY = "investment_apps";
const LONGEST_APP_NAME = 30;

const selectApps = db.prepare(`SELECT value FROM app_settings WHERE key = ?`);
const upsertApps = db.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);

// Map: ticker -> app name (a ticker without a label isn't in it)
function readAppByTicker() {
  const row = selectApps.get(INVESTMENT_APPS_KEY);
  return new Map(Object.entries(row ? JSON.parse(row.value) : {}));
}

// Returns { error } or { app }: the name with its spaces tidied, or null for "no app"
function validateAppName(appName) {
  if (typeof appName !== "string") return { error: "app must be a text" };
  const app = appName.trim().replace(/\s+/g, " ");
  if (app.length > LONGEST_APP_NAME) return { error: `an app name can be at most ${LONGEST_APP_NAME} characters` };
  return { app: app || null };
}

const ignoringCaseAndSpaces = (name) => name.toLowerCase().replaceAll(" ", "");

// app: from validateAppName; null removes the label. If another position already has the same app written
// differently ("traderepublic"), its spelling is used, so one app never shows up as two.
function saveAppOfTicker(ticker, app) {
  const appByTicker = readAppByTicker();
  appByTicker.delete(ticker);
  if (app) {
    const spellingAlreadyUsed = [...appByTicker.values()].find((name) => ignoringCaseAndSpaces(name) === ignoringCaseAndSpaces(app));
    appByTicker.set(ticker, spellingAlreadyUsed ?? app);
  }
  upsertApps.run(INVESTMENT_APPS_KEY, JSON.stringify(Object.fromEntries(appByTicker)));
}

module.exports = { INVESTMENT_APPS_KEY, readAppByTicker, validateAppName, saveAppOfTicker };
