/* RECONCILIATIONS ARE SPENDING OR INCOME (migration 24): counting less than recorded is an expense in "Unrecorded
 * spending" (a One-off category, so the month projection doesn't extrapolate it), counting more is an income in
 * "Unrecorded income". Their amount, account and type stay locked; old 'adjustment' rows are converted, both by the
 * migration and when restoring a backup made before version 24. A dataset of its own:
 *
 *   Cash, opening 100 €. Groceries (expense) and Salary (income) exist.
 *   Counted 90 €   -> expense 10 € in Unrecorded spending
 *   Counted 95 €   -> income   5 € in Unrecorded income
 *   Counted 92,50 € -> expense 2,50 €, in the same Unrecorded spending (not a second one)
 */

const { openTestDatabase } = require("./helpers/testEnvironment.js"); // first: see that file
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers/testServer.js");
const { callApiExpectingSuccess } = require("./helpers/fakeDataset.js");
const { getTodayAsLocalDate } = require("../backend/server/utils/localDates.js");
const { buildFullJsonBackup } = require("../backend/server/services/jsonBackupExport.js");
const { listAllBalanceProblems } = require("./helpers/balanceRule.js");

const db = openTestDatabase();
let callApi, stopServer;
const call = (method, path, body) => callApiExpectingSuccess(callApi, method, path, body);
const ids = {};

const reconciliations = () => db.prepare(`
  SELECT t.type, t.amount, t.is_reconciliation, c.name AS category, c.kind, c.spending_pace
  FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE t.description = 'Reconciliation' ORDER BY t.id
`).all();
const balanceOfCash = () => db.prepare(`SELECT balance FROM accounts WHERE id = ?`).get(ids.cash).balance;

before(async () => {
  ({ callApi, stopServer } = await startTestServer());
  ids.cash = (await call("POST", "/accounts", { name: "Cash", kind: "cash", opening_balance: 100 })).id;
  ids.Groceries = (await call("POST", "/categories", { name: "Groceries", kind: "expense" })).id;
  ids.Salary = (await call("POST", "/categories", { name: "Salary", kind: "income" })).id;
});
after(() => stopServer());

test("counting less is a One-off expense, counting more an income, and the categories are reused", async () => {
  await call("POST", `/accounts/${ids.cash}/reconcile`, { counted: 90 });
  await call("POST", `/accounts/${ids.cash}/reconcile`, { counted: 95 });
  await call("POST", `/accounts/${ids.cash}/reconcile`, { counted: 92.5 });
  assert.deepEqual(reconciliations(), [
    { type: "expense", amount: 1000, is_reconciliation: 1, category: "Unrecorded spending", kind: "expense", spending_pace: "occasional" },
    { type: "income", amount: 500, is_reconciliation: 1, category: "Unrecorded income", kind: "income", spending_pace: "daily" },
    { type: "expense", amount: 250, is_reconciliation: 1, category: "Unrecorded spending", kind: "expense", spending_pace: "occasional" },
  ]);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM categories WHERE name LIKE 'Unrecorded%'`).get().n, 2);
  assert.equal(balanceOfCash(), 9250);
});

test("Statements count them as expenses and income, and the bridge still adds up", async () => {
  const today = getTodayAsLocalDate();
  const { body } = await callApi("GET", `/statements?from=${today}&to=${today}`);
  const row = (rows, name) => rows.find((categoryRow) => categoryRow.name === name)?.total;
  assert.equal(row(body.income_statement.expenses, "Unrecorded spending"), 12.5);
  assert.equal(row(body.income_statement.income, "Unrecorded income"), 5);
  assert.equal(body.bridge.unexplained, 0);
});

test("only the details of a reconciliation change: a category of the other kind is refused", async () => {
  const spending = db.prepare(`SELECT id, amount FROM transactions WHERE is_reconciliation = 1 AND type = 'expense' ORDER BY id`).get();
  const refused = await callApi("PUT", `/transactions/${spending.id}`, { category_id: ids.Salary });
  assert.equal(refused.status, 400);

  await call("PUT", `/transactions/${spending.id}`, { type: "income", amount: 999, category_id: ids.Groceries, description: "Probably the market" });
  const edited = db.prepare(`SELECT type, amount, category_id, description, is_reconciliation FROM transactions WHERE id = ?`).get(spending.id);
  assert.deepEqual(edited, { type: "expense", amount: spending.amount, category_id: ids.Groceries, description: "Probably the market", is_reconciliation: 1 });
  assert.equal(balanceOfCash(), 9250);
});

test("the migration's conversion: old adjustments become expenses and incomes, keeping a category of the right kind", () => {
  const { convertReconciliationAdjustments } = require("../backend/db/migrations/024-reconciliations-are-income-and-spending.js");
  const insert = db.prepare(`INSERT INTO transactions (from_account_id, to_account_id, type, amount, category_id, description, date)
    VALUES (?, ?, 'adjustment', ?, ?, 'Old count', '2026-01-15')`);
  const missing = insert.run(ids.cash, null, 300, null).lastInsertRowid;
  const missingWithCategory = insert.run(ids.cash, null, 200, ids.Groceries).lastInsertRowid;
  const found = insert.run(null, ids.cash, 100, ids.Groceries).lastInsertRowid; // an expense category on money found
  const balanceBefore = balanceOfCash();

  convertReconciliationAdjustments(db);

  const after = (id) => db.prepare(`SELECT t.type, t.is_reconciliation, c.name AS category FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id WHERE t.id = ?`).get(id);
  assert.deepEqual(after(missing), { type: "expense", is_reconciliation: 1, category: "Unrecorded spending" });
  assert.deepEqual(after(missingWithCategory), { type: "expense", is_reconciliation: 1, category: "Groceries" });
  assert.deepEqual(after(found), { type: "income", is_reconciliation: 1, category: "Unrecorded income" });
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM transactions WHERE type = 'adjustment'`).get().n, 0);
  assert.equal(balanceOfCash(), balanceBefore, "no balance moves");
  assert.deepEqual(listAllBalanceProblems(db), []);
});

test("a backup from before version 24 comes back with its reconciliations converted", async () => {
  const backup = buildFullJsonBackup();
  const reconciliation = backup.transactions.find((transaction) => transaction.is_reconciliation && transaction.type === "income");
  const oldStyle = backup.transactions.map((transaction) => {
    const { is_reconciliation: wasReconciliation, ...rest } = transaction;
    return transaction.id === reconciliation.id ? { ...rest, type: "adjustment", category_id: null } : rest;
  });
  await call("POST", "/import", { ...backup, format_version: 23, transactions: oldStyle });

  const restored = db.prepare(`SELECT t.type, t.is_reconciliation, c.name AS category FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id WHERE t.id = ?`).get(reconciliation.id);
  assert.deepEqual(restored, { type: "income", is_reconciliation: 1, category: "Unrecorded income" });
  assert.equal(balanceOfCash(), 9250 - 300 - 200 + 100);
});
