// ---- Insights page: this month's spending by category ----
// Movements and investment trades are not spending (reconciliations are expenses or incomes, migration 24).
// (This month: monthProjection.js; Budgets: budgetProgress.js; Tags: tagInsights.js.)

import { fillTableBody } from "../core/domHelpers.js";
import { euroFormatter, getTodayAsLocalDate } from "../core/formatting.js";
import { appState } from "../core/appState.js";
import { renderMonthProjection } from "./monthProjection.js";
import { createCategoryLabel } from "../core/categoryIcons.js";
import { asIncomeOrSpending } from "../core/transactionDisplay.js";
import { t } from "../core/i18n.js";

const UNCATEGORIZED_KEY = "uncategorized";

// Totals are kept by category id (two categories can share a name: an income "Gift" and an expense "Gift").
// The name comes with each transaction (the server joins it in).
function sumSpendingByCategory(month) {
  const totalByCategoryId = new Map(); // id (or "uncategorized") -> { categoryId, name, total }
  for (const transaction of appState.transactions.map(asIncomeOrSpending)) { // a refund: less spending in its category
    if (transaction.type !== "expense" || !transaction.date.startsWith(month)) continue;
    const key = transaction.category_id ?? UNCATEGORIZED_KEY;
    if (!totalByCategoryId.has(key)) totalByCategoryId.set(key, { categoryId: transaction.category_id, name: transaction.category ?? t("Uncategorized"), total: 0 });
    totalByCategoryId.get(key).total += transaction.amount;
  }
  return [...totalByCategoryId.values()].sort((first, second) => second.total - first.total);
}

export function renderInsightsPage() {
  const currentMonth = getTodayAsLocalDate().slice(0, 7);
  fillTableBody("cats-body", sumSpendingByCategory(currentMonth),
    ({ categoryId, name, total }) => [createCategoryLabel(categoryId, name), euroFormatter.format(total)]);
  renderMonthProjection();
}
