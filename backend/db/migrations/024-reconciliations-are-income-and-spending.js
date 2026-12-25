/* MIGRATION 24. Already applied to existing databases: never edit it, add a new migration instead. */

// ---- 24: a reconciliation is spending (or income), not a separate kind of transaction ----
// Counting an account and finding less than netto expected means money went somewhere you didn't write down:
// a coffee, a parking ticket. That is spending, so it should count in Insights, Statements, budgets and the
// forecast like any other. Finding more is the opposite: money that came in without being recorded, so income.
//
// Until now a reconciliation was its own type ('adjustment'), which every total left out. From now on:
//   less than expected  -> an 'expense' in "Unrecorded spending", an expense category with the 'occasional'
//                          pace (One-off: the month projection doesn't extrapolate it, migration 16)
//   more than expected  -> an 'income' in "Unrecorded income"
//   transactions.is_reconciliation = 1 remembers where it came from, so its amount and account stay locked
//                          (routes/transactionRoutes.js): changing them would silently undo the count.
//
// Past reconciliations are converted the same way, so old months count them too. One that already had a category
// of the right kind keeps it; the rest get the two categories above. The accounts and amounts don't change, and
// the balance trigger only fires on those columns (migration 3), so no balance moves.
// The 'adjustment' type stays allowed by the CHECK (rebuilding the table isn't worth it), but nothing writes it.
// Also used when restoring a JSON backup made before version 24 (services/jsonBackupImport.js).
const UNRECORDED_SPENDING_CATEGORY = "Unrecorded spending";
const UNRECORDED_INCOME_CATEGORY = "Unrecorded income";

function makeReconciliationsIncomeAndSpending(db) {
  db.exec(`ALTER TABLE transactions ADD COLUMN is_reconciliation INTEGER NOT NULL DEFAULT 0 CHECK (is_reconciliation IN (0, 1))`);
  convertReconciliationAdjustments(db);
}

// The category with this name and kind, created the first time it's needed (only expense ones have a pace)
function findOrCreateReconciliationCategory(db, kind) {
  const name = kind === "expense" ? UNRECORDED_SPENDING_CATEGORY : UNRECORDED_INCOME_CATEGORY;
  const existing = db.prepare(`SELECT id FROM categories WHERE name = ? AND kind = ?`).get(name, kind);
  if (existing) return existing.id;
  return db.prepare(`INSERT INTO categories (name, kind, spending_pace) VALUES (?, ?, ?)`)
    .run(name, kind, kind === "expense" ? "occasional" : "daily").lastInsertRowid;
}

// Every 'adjustment' becomes an expense (money left the account) or an income (money reached it)
function convertReconciliationAdjustments(db) {
  const directions = [
    { kind: "expense", accountColumn: "from_account_id" },
    { kind: "income", accountColumn: "to_account_id" },
  ];
  for (const { kind, accountColumn } of directions) {
    const howMany = db.prepare(`SELECT COUNT(*) AS n FROM transactions WHERE type = 'adjustment' AND ${accountColumn} IS NOT NULL`).get().n;
    if (howMany === 0) continue; // don't create a category nobody uses
    const categoryId = findOrCreateReconciliationCategory(db, kind);
    db.prepare(`
      UPDATE transactions
      SET type = $kind, is_reconciliation = 1,
          category_id = CASE WHEN (SELECT kind FROM categories WHERE id = transactions.category_id) = $kind
                             THEN category_id ELSE $categoryId END
      WHERE type = 'adjustment' AND ${accountColumn} IS NOT NULL
    `).run({ kind, categoryId });
  }
}

module.exports = makeReconciliationsIncomeAndSpending;
module.exports.convertReconciliationAdjustments = convertReconciliationAdjustments;
module.exports.findOrCreateReconciliationCategory = findOrCreateReconciliationCategory;
