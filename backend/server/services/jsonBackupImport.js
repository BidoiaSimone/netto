/* RESTORE A JSON BACKUP (Settings > Restore backup). Replaces ALL current data.
 *
 * Older backups still work: those made before categories existed (a text `category`), those
 * made before version 2 (accounts by name, amounts in euros) and those made before version 4
 * (holdings typed in, no trades) are converted on the way in. Backups from before version 7 have no
 * recurring transactions: the import then simply has none. Backups from before version 8 have no
 * income / expense categories: each category gets its kind from how it is used, like migration 8 does.
 * Backups from before version 10 have no tags: the import then simply has none. Same for budgets before version 11,
 * and the forecast plan before version 12 (no phases or events, the default assumptions). Transactions from before
 * version 14 were all paid in euros: their foreign-currency columns stay empty. Backups from before version 15 have
 * no investment targets and no stored settings: the import then has no targets, and the settings keep their defaults.
 * Backups from before version 17 have no goals: the import then has none. Before version 22 no income is linked to a goal.
 *
 * Goals and the forecast plan have no page in netto any more (removed Dec 2026), but their data is still kept:
 * exported, imported and never deleted by an upgrade.
 *
 * Everything happens in one database transaction: on any bad row the old data stays untouched.
 */

const db = require("../../db/databaseConnection.js");
const { findFirstRecordedDate } = require("../../db/firstRecordedDate.js");
const { convertEurosToCents } = require("../utils/moneyConversion.js");
const { INVESTMENT_APPS_KEY } = require("./investmentApps.js");
const { getTodayAsLocalDate } = require("../utils/localDates.js");
const { rebuildHoldingFromTrades } = require("./holdingsCalculator.js");
const { assignCategoryKindsFromUsage } = require("../../db/migrations/008-category-kinds.js");
const { convertReconciliationAdjustments } = require("../../db/migrations/024-reconciliations-are-income-and-spending.js");
const { APP_SETTING_DEFINITIONS, RETIRED_SETTING_KEYS } = require("../../config/appSettings.js");

const OPENING_POSITION_NOTE = "Opening position (bought before trades were recorded)";

// Only these lists are required; the others are optional in older backups
function isValidBackupShape(backupData) {
  const requiredLists = ["accounts", "investments", "transactions"];
  return Boolean(backupData) && requiredLists.every((listName) => Array.isArray(backupData[listName]));
}

// Copies the listed columns of a row, using a default (or null) for the missing ones
const pickColumns = (row, columnNames, defaults = {}) =>
  Object.fromEntries(columnNames.map((columnName) => [columnName, row[columnName] ?? defaults[columnName] ?? null]));

// ---------- prepared statements ----------

// Holdings are never imported as they are: the trades go in, and each holding is rebuilt from them
const insertTrade = db.prepare(`INSERT INTO investment_trades (id, ticker, side, date, shares, amount, fees, account_id, transaction_id, note)
  VALUES (@id, @ticker, @side, @date, @shares, @amount, @fees, @account_id, @transaction_id, @note)`);
const insertCategory = db.prepare(`INSERT INTO categories (id, name, kind, spending_pace, icon, color) VALUES (@id, @name, @kind, @spending_pace, @icon, @color)`);
// Every account starts at its opening balance: inserting the transactions afterwards lets the
// triggers bring each balance to the right amount, so balances in the file are never trusted blindly
const insertAccount = db.prepare(`INSERT INTO accounts (id, name, kind, opening_balance, balance, open_date, last_reconciled, closed_at)
  VALUES (@id, @name, @kind, @opening_balance, @opening_balance, @open_date, @last_reconciled, @closed_at)`);
const insertTransaction = db.prepare(`INSERT INTO transactions (id, from_account_id, to_account_id, type, amount, category_id, description, date, recurring_transaction_id,
    original_currency, original_amount_minor, original_market_rate, refund_category_id, is_reconciliation)
  VALUES (@id, @from_account_id, @to_account_id, @type, @amount, @category_id, @description, @date, @recurring_transaction_id,
    @original_currency, @original_amount_minor, @original_market_rate, @refund_category_id, @is_reconciliation)`);
const insertRecurringTransaction = db.prepare(`INSERT INTO recurring_transactions (id, type, amount, from_account_id, to_account_id, category_id, description,
    repeat_unit, repeat_interval, start_date, end_date, posted_count, paused, created_at, original_currency, original_amount_minor)
  VALUES (@id, @type, @amount, @from_account_id, @to_account_id, @category_id, @description,
    @repeat_unit, @repeat_interval, @start_date, @end_date, @posted_count, @paused, @created_at, @original_currency, @original_amount_minor)`);
const insertTag = db.prepare(`INSERT INTO tags (id, name, start_date, end_date) VALUES (@id, @name, @start_date, @end_date)`);
const insertTransactionTag = db.prepare(`INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (@transaction_id, @tag_id)`);
const insertCategoryBudget = db.prepare(`INSERT INTO category_budgets (category_id, from_month, monthly_limit) VALUES (@category_id, @from_month, @monthly_limit)`);
const insertForecastPhase = db.prepare(`INSERT INTO forecast_phases (id, name, from_month, monthly_income, monthly_expenses)
  VALUES (@id, @name, @from_month, @monthly_income, @monthly_expenses)`);
const insertForecastEvent = db.prepare(`INSERT INTO forecast_events (id, name, month, amount, sells_account_id, transfers_with_investments) VALUES (@id, @name, @month, @amount, @sells_account_id, @transfers_with_investments)`);
const insertSavingsGoal = db.prepare(`INSERT INTO savings_goals (id, name, target, start_date, position, purchase_transaction_id, created_at)
  VALUES (@id, @name, @target, @start_date, @position, @purchase_transaction_id, @created_at)`);
const insertSavingsGoalCategory = db.prepare(`INSERT INTO savings_goal_categories (goal_id, category_id, monthly_baseline) VALUES (@goal_id, @category_id, @monthly_baseline)`);
const insertSavingsGoalIncome = db.prepare(`INSERT INTO savings_goal_incomes (transaction_id, goal_id) VALUES (@transaction_id, @goal_id)`);
const insertInvestmentTarget = db.prepare(`INSERT INTO investment_targets (ticker, target_basis_points) VALUES (@ticker, @target_basis_points)`);
const insertAppSetting = db.prepare(`INSERT INTO app_settings (key, value) VALUES (@key, @value)`);
const selectCategoryIdByName = db.prepare(`SELECT id FROM categories WHERE name = ?`);
const insertCategoryByName = db.prepare(`INSERT INTO categories (name) VALUES (?)`);

// Backups from before categories existed: category name -> id, creating it the first time it's seen
function findOrCreateCategoryId(categoryName) {
  const cleanName = String(categoryName ?? "").trim();
  if (!cleanName) return null;
  return selectCategoryIdByName.get(cleanName)?.id ?? insertCategoryByName.run(cleanName).lastInsertRowid;
}

// ---------- accounts and transactions ----------

// Current format (version 2+): rows go in as they are (the balance is rebuilt by the triggers).
// The recurring transactions go in between: they point to accounts, and transactions point to them.
function importAccountsAndTransactions(backupData) {
  for (const account of backupData.accounts) {
    insertAccount.run(pickColumns(account, ["id", "name", "kind", "opening_balance", "open_date", "last_reconciled", "closed_at"], { kind: "cash" }));
  }
  importRecurringTransactions(backupData);
  for (const transaction of backupData.transactions) {
    insertTransaction.run(pickColumns(transaction, ["id", "from_account_id", "to_account_id", "type", "amount", "category_id", "description", "date", "recurring_transaction_id",
      "original_currency", "original_amount_minor", "original_market_rate", // these three from version 14
      "refund_category_id", // from version 23
      "is_reconciliation"], { is_reconciliation: 0 })); // from version 24
  }
}

// In backups from version 7
function importRecurringTransactions(backupData) {
  if (!Array.isArray(backupData.recurring_transactions)) return;
  for (const rule of backupData.recurring_transactions) {
    insertRecurringTransaction.run(pickColumns(rule, ["id", "type", "amount", "from_account_id", "to_account_id", "category_id", "description",
      "repeat_unit", "repeat_interval", "start_date", "end_date", "posted_count", "paused", "created_at", "original_currency", "original_amount_minor"],
      { repeat_interval: 1, posted_count: 0, paused: 0, created_at: getTodayAsLocalDate() }));
  }
}

// Old format (before version 2): accounts by name with a running `amount` in euros, transaction
// amounts in euros. Same conversion as migration 2: names become ids, euros become cents, and each
// account's opening balance is worked out backwards from its old amount.
function importLegacyAccountsAndTransactions(backupData) {
  const accountIdByName = new Map();
  for (const account of backupData.accounts) {
    const row = pickColumns(account, ["name", "kind", "open_date", "last_reconciled"], { kind: "cash" });
    const newAccountId = insertAccount.run({ ...row, id: null, opening_balance: 0, closed_at: null }).lastInsertRowid;
    accountIdByName.set(row.name, newAccountId);
  }
  const findAccountIdByName = (accountName) => {
    if (accountName === null || accountName === undefined || accountName === "") return null;
    if (!accountIdByName.has(accountName)) throw new Error(`a transaction uses the account "${accountName}", which isn't in the backup`);
    return accountIdByName.get(accountName);
  };
  for (const transaction of backupData.transactions) {
    const row = pickColumns(transaction, ["id", "type", "category_id", "description", "date"]);
    if (row.category_id === null) row.category_id = findOrCreateCategoryId(transaction.category);
    insertTransaction.run({
      ...row,
      recurring_transaction_id: null, refund_category_id: null, is_reconciliation: 0,
      original_currency: null, original_amount_minor: null, original_market_rate: null,
      from_account_id: findAccountIdByName(transaction.from_account),
      to_account_id: findAccountIdByName(transaction.to_account),
      amount: convertEurosToCents(transaction.amount),
    });
  }
  // Each account started at 0 and the triggers added up its transactions into `balance`;
  // the old amount is the real balance, so the opening balance is the part not explained by them.
  const setOpeningBalanceFromRealBalance = db.prepare(`
    UPDATE accounts SET opening_balance = @amount - balance, balance = @amount WHERE id = @id`);
  for (const account of backupData.accounts) {
    setOpeningBalanceFromRealBalance.run({ id: accountIdByName.get(account.name), amount: convertEurosToCents(account.amount) });
  }
}

// ---------- investments ----------

// Version 4+: the trades as they are. Before: each holding (shares + amount invested in euros)
// becomes one opening 'buy' trade, like migration 4 does.
function importInvestments(backupData) {
  if ((backupData.format_version ?? 0) >= 4) {
    if (!Array.isArray(backupData.investment_trades)) throw new Error("the backup has no investment_trades list");
    for (const trade of backupData.investment_trades) {
      insertTrade.run(pickColumns(trade, ["id", "ticker", "side", "date", "shares", "amount", "fees", "account_id", "transaction_id", "note"], { fees: 0 }));
    }
  } else {
    const openingPositionDate = findFirstRecordedDate(db); // the start of the imported records, as in migration 4
    for (const holding of backupData.investments) {
      const amountInCents = convertEurosToCents(holding.amount_invested ?? Number(holding.shares) * Number(holding.average_purchase_price));
      if (!(Number(holding.shares) > 0) || !(amountInCents > 0)) continue;
      insertTrade.run({
        id: null, ticker: String(holding.ticker).trim().toUpperCase(), side: "buy", date: openingPositionDate,
        shares: Number(holding.shares), amount: amountInCents, fees: 0, account_id: null, transaction_id: null, note: OPENING_POSITION_NOTE,
      });
    }
  }
  const tradedTickers = db.prepare(`SELECT DISTINCT ticker FROM investment_trades`).all();
  for (const { ticker } of tradedTickers) rebuildHoldingFromTrades(ticker); // throws if the trades don't add up
}

// ---------- tags ----------

// In backups from version 10. Ids are kept, so the links in transaction_tags still point to the right
// transaction and tag; a link to a transaction or tag that isn't in the file stops the import (foreign keys).
function importTags(backupData) {
  if (!Array.isArray(backupData.tags)) return;
  for (const tag of backupData.tags) insertTag.run(pickColumns(tag, ["id", "name", "start_date", "end_date"]));
  for (const link of backupData.transaction_tags ?? []) insertTransactionTag.run(pickColumns(link, ["transaction_id", "tag_id"]));
}

// ---------- budgets ----------

// In backups from version 11: every row of the history, pointing to categories by id (imported first)
function importCategoryBudgets(backupData) {
  for (const budgetRow of backupData.category_budgets ?? []) insertCategoryBudget.run(pickColumns(budgetRow, ["category_id", "from_month", "monthly_limit"]));
}

// ---------- the forecast plan ----------

// In backups from version 12. The assumptions row always exists (migration 12): it's reset to the defaults,
// then given the backup's values if it has them. Events point to accounts by id (imported before).
function importForecastPlan(backupData) {
  for (const phase of backupData.forecast_phases ?? []) insertForecastPhase.run(pickColumns(phase, ["id", "name", "from_month", "monthly_income", "monthly_expenses"]));
  for (const event of backupData.forecast_events ?? []) insertForecastEvent.run(pickColumns(event, ["id", "name", "month", "amount", "sells_account_id", "transfers_with_investments"], { transfers_with_investments: 0 })); // version 12 backups have no transfers
  db.exec(`DELETE FROM forecast_assumptions; INSERT INTO forecast_assumptions (id) VALUES (1);`);
  const assumptions = backupData.forecast_assumptions;
  if (assumptions) {
    db.prepare(`UPDATE forecast_assumptions SET yearly_return = @yearly_return, yearly_inflation = @yearly_inflation,
                savings_go_to = @savings_go_to, yearly_depreciation = @yearly_depreciation WHERE id = 1`)
      .run(pickColumns(assumptions, ["yearly_return", "yearly_inflation", "savings_go_to", "yearly_depreciation"],
        { yearly_return: 0.05, yearly_inflation: 0.02, savings_go_to: "cash", yearly_depreciation: 0.15 }));
  }
}

// ---------- investment targets and settings ----------

// In backups from version 15. A setting this version doesn't know any more is skipped rather than refused.
function importTargetsAndSettings(backupData) {
  for (const target of backupData.investment_targets ?? []) insertInvestmentTarget.run(pickColumns(target, ["ticker", "target_basis_points"]));
  for (const setting of backupData.app_settings ?? []) {
    if (setting.key in APP_SETTING_DEFINITIONS || RETIRED_SETTING_KEYS.includes(setting.key) || setting.key === INVESTMENT_APPS_KEY) insertAppSetting.run(pickColumns(setting, ["key", "value"]));
  }
}

// ---------- goals ----------

// In backups from version 17. Ids are kept: the goals point at categories and at their purchase by id.
function importSavingsGoals(backupData) {
  for (const goal of backupData.savings_goals ?? []) {
    insertSavingsGoal.run(pickColumns(goal, ["id", "name", "target", "start_date", "position", "purchase_transaction_id", "created_at"], { created_at: getTodayAsLocalDate() }));
  }
  for (const row of backupData.savings_goal_categories ?? []) insertSavingsGoalCategory.run(pickColumns(row, ["goal_id", "category_id", "monthly_baseline"]));
  for (const row of backupData.savings_goal_incomes ?? []) insertSavingsGoalIncome.run(pickColumns(row, ["transaction_id", "goal_id"])); // from version 22
}

// ---------- everything together ----------

// All or nothing: throws (and changes nothing) on any bad row
const replaceAllDataWithBackup = db.transaction((backupData) => {
  db.exec(`DELETE FROM savings_goal_incomes; DELETE FROM savings_goal_categories; DELETE FROM savings_goals;
           DELETE FROM investment_targets; DELETE FROM app_settings;
           DELETE FROM forecast_events; DELETE FROM forecast_phases;
           DELETE FROM category_budgets; DELETE FROM transaction_tags; DELETE FROM tags;
           DELETE FROM investment_trades; DELETE FROM investments; DELETE FROM transactions; DELETE FROM recurring_transactions;
           DELETE FROM categories; DELETE FROM accounts;`);
  const categories = Array.isArray(backupData.categories) ? backupData.categories : [];
  for (const category of categories) insertCategory.run(pickColumns(category, ["id", "name", "kind", "spending_pace", "icon", "color"], { kind: "expense", spending_pace: "daily" }));
  if ((backupData.format_version ?? 0) >= 2) importAccountsAndTransactions(backupData);
  else importLegacyAccountsAndTransactions(backupData);
  importInvestments(backupData); // after the transactions: trades point at their cash transaction
  importTags(backupData);         // after the transactions too: the links point at them
  importCategoryBudgets(backupData);
  importForecastPlan(backupData);
  importTargetsAndSettings(backupData);
  importSavingsGoals(backupData);     // after the transactions and categories it points at
  if ((backupData.format_version ?? 0) < 8) assignCategoryKindsFromUsage(db);
  if ((backupData.format_version ?? 0) < 24) convertReconciliationAdjustments(db); // after the categories exist
});

// How many rows each table holds after the import, for the confirmation message
function countImportedRows() {
  const countRows = (tableName) => db.prepare(`SELECT COUNT(*) AS n FROM ${tableName}`).get().n;
  return {
    accounts: countRows("accounts"),
    investments: countRows("investments"),
    categories: countRows("categories"),
    transactions: countRows("transactions"),
    recurring_transactions: countRows("recurring_transactions"),
    tags: countRows("tags"),
    category_budgets: countRows("category_budgets"),
    investment_targets: countRows("investment_targets"),
    savings_goals: countRows("savings_goals"),
  };
}

module.exports = { isValidBackupShape, replaceAllDataWithBackup, countImportedRows };
