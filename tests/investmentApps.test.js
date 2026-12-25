/* THE APP OF EACH POSITION (Investments > Holdings): the label saying where a fund is held.
 * On the fake dataset, which holds VWCE.MI and AAPL.
 */

const { openTestDatabase } = require("./helpers/testEnvironment.js"); // first: see that file
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers/testServer.js");
const { buildFakeDataset, callApiExpectingSuccess } = require("./helpers/fakeDataset.js");

const db = openTestDatabase();
let callApi, stopServer;
const call = (method, path, body) => callApiExpectingSuccess(callApi, method, path, body);
// Saves the position's first trade again as it is, with the App field changed
async function setApp(ticker, app) {
  const { id, side, shares, price, fees, date, account_id, note } = (await call("GET", "/investments/trades")).filter((trade) => trade.ticker === ticker).at(-1);
  return callApi("PUT", `/investments/trades/${id}`, { ticker, side, shares, price, fees, date, account_id, note, app });
}
const readApps = async () => Object.fromEntries((await call("GET", "/investments")).map((holding) => [holding.ticker, holding.app]));

before(async () => {
  ({ callApi, stopServer } = await startTestServer());
  await buildFakeDataset(callApi, db);
});
after(() => stopServer());

test("a position has no app until one is set; editing a trade sets, changes and clears it", async () => {
  assert.deepEqual(await readApps(), { AAPL: null, "VWCE.MI": null });
  await setApp("VWCE.MI", "  Trade   Republic ");
  assert.deepEqual(await readApps(), { AAPL: null, "VWCE.MI": "Trade Republic" });
  assert.equal((await call("GET", "/investments/VWCE.MI")).app, "Trade Republic");
  await setApp("VWCE.MI", "Fineco");
  assert.equal((await readApps())["VWCE.MI"], "Fineco");
  await setApp("VWCE.MI", "");
  assert.equal((await readApps())["VWCE.MI"], null);
});

test("the same app typed differently takes the spelling already used; the only position using it can change it", async () => {
  await setApp("VWCE.MI", "Trade republic");
  await setApp("VWCE.MI", "Trade Republic");
  assert.equal((await readApps())["VWCE.MI"], "Trade Republic");
  await setApp("AAPL", "traderepublic");
  assert.equal((await readApps()).AAPL, "Trade Republic");
});

test("refused: a name too long, something that isn't text", async () => {
  assert.equal((await setApp("AAPL", "x".repeat(31))).status, 400);
  assert.equal((await setApp("AAPL", 5)).status, 400);
  assert.equal((await readApps()).AAPL, "Trade Republic");
});

test("a new trade can change the app; without one the label stays; a refused trade changes nothing", async () => {
  const buy = { ticker: "AAPL", side: "buy", shares: 1, price: 200, date: "2026-03-10" };
  await call("POST", "/investments/trades", { ...buy, app: "Fineco" });
  assert.equal((await readApps()).AAPL, "Fineco");
  await call("POST", "/investments/trades", buy);
  assert.equal((await readApps()).AAPL, "Fineco");
  assert.equal((await callApi("POST", "/investments/trades", { ...buy, app: "x".repeat(31) })).status, 400);
  assert.equal((await callApi("POST", "/investments/trades", { ...buy, side: "sell", shares: 999, app: "Other" })).status, 400);
  assert.equal((await readApps()).AAPL, "Fineco");
});

test("the labels travel in the JSON backup, and an older backup has none", async () => {
  const exported = await call("GET", "/export");
  await setApp("AAPL", "");
  await call("POST", "/import", exported);
  assert.deepEqual(await readApps(), { AAPL: "Fineco", "VWCE.MI": "Trade Republic" });
  await call("POST", "/import", { ...exported, app_settings: [] });
  assert.deepEqual(await readApps(), { AAPL: null, "VWCE.MI": null });
});

test("the labels aren't one of the numeric settings", async () => {
  await setApp("AAPL", "Fineco");
  assert.equal("investment_apps" in (await call("GET", "/settings")).values, false);
});
