/* THE DATA OF THE PAGES NETTO NO LONGER HAS (goals, the forecast plan, a few settings: removed Dec 2026)
 * Nothing shows it any more, but it's still the user's: a backup carries it and a restore puts it back as it was.
 */

const { openTestDatabase } = require("./helpers/testEnvironment.js"); // first: see that file
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers/testServer.js");
const { buildFakeDataset, callApiExpectingSuccess } = require("./helpers/fakeDataset.js");

const db = openTestDatabase();
let callApi, stopServer, dataset;
const call = (method, path, body) => callApiExpectingSuccess(callApi, method, path, body);

before(async () => {
  ({ callApi, stopServer } = await startTestServer());
  dataset = await buildFakeDataset(callApi, db);
  db.exec(`INSERT INTO savings_goals (id, name, target, start_date, position, created_at) VALUES (4, 'MacBook', 166000, '2026-01-01', 1, '2026-01-01');
           INSERT INTO forecast_phases (id, name, from_month, monthly_income, monthly_expenses) VALUES (2, 'Working', '2027-10', 160000, 110000);
           INSERT INTO forecast_events (id, name, month, amount) VALUES (3, 'Laptop', '2027-03', -50000);
           UPDATE forecast_assumptions SET yearly_return = 0.07 WHERE id = 1;
           INSERT INTO app_settings (key, value) VALUES ('fire_withdrawal_rate', '0.04');`);
  db.prepare(`INSERT INTO savings_goal_categories (goal_id, category_id, monthly_baseline) VALUES (4, ?, 20000)`).run(dataset.categoryIds.groceries);
  const incomeId = db.prepare(`SELECT id FROM transactions WHERE type = 'income' LIMIT 1`).get().id;
  db.prepare(`INSERT INTO savings_goal_incomes (transaction_id, goal_id) VALUES (?, 4)`).run(incomeId);
});
after(() => stopServer());

test("a backup restored on an emptied database brings all of it back", async () => {
  const backup = await call("GET", "/export");
  assert.equal(backup.savings_goals.length, 1);
  await call("POST", "/import", { format_version: backup.format_version, accounts: [], investments: [], transactions: [], investment_trades: [] });
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM savings_goals`).get().n, 0);

  await call("POST", "/import", backup);
  const byTicker = (backupData) => ({ ...backupData, investments: backupData.investments.sort((first, second) => first.ticker.localeCompare(second.ticker)) }); // rebuilt from the trades, in any order
  assert.deepEqual(byTicker(await call("GET", "/export")), byTicker(backup));
});

test("a setting nothing reads any more is kept, but can't be changed", async () => {
  assert.equal("fire_withdrawal_rate" in (await call("GET", "/settings")).values, false);
  assert.equal((await callApi("PUT", "/settings", { fire_withdrawal_rate: 0.05 })).status, 400);
});

test("deleting a category a goal used still works", async () => {
  await call("DELETE", `/categories/${dataset.categoryIds.groceries}`);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM savings_goal_categories`).get().n, 0);
});
