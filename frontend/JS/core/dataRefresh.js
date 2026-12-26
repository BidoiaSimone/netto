// ---- reloading everything ----
// After any change every page reloads its data, so they never disagree.

import { showErrorMessage } from "./errorBanner.js";
import { loadAppSettings } from "./appSettings.js";
import { loadNetWorth } from "../pages/homePage.js";
import { loadAccounts } from "../pages/assetsPage.js";
import { loadTransactions } from "../pages/transactionsPage.js";
import { loadCategories } from "../pages/categoriesPage.js";
import { loadTags } from "../pages/tagManagement.js";
import { loadBudgetProgress } from "../pages/budgetProgress.js";
import { loadRecurringTransactions } from "../pages/recurringPage.js";
import { loadInvestments } from "../pages/investmentsPage.js";
import { loadTargetAllocation } from "../pages/targetAllocation.js";
import { loadReconciliationReminders } from "../pages/reconciliationReminders.js";
import { loadMonthWrapUp } from "../pages/monthWrapUp.js";
import { showBackupStatus } from "../settings/backupSettings.js";

const startLoadingEveryPage = () => [
  loadNetWorth(),
  loadAccounts().then(loadTransactions), // transactions show account names
  loadCategories(),
  loadTags(),
  loadBudgetProgress(),
  loadRecurringTransactions(),
  loadInvestments(),
  loadMonthWrapUp(), // Home, from the 1st of the month until closed
  // the settings first: the target allocation and the reminders use them
  loadAppSettings().then(() => Promise.all([loadTargetAllocation(), loadReconciliationReminders()]))
    .then((warnings) => warnings.filter(Boolean).join(" · ")),
  showBackupStatus(),
];

// Each loader may return a warning to show (e.g. a ticker without a live price) or throw an error.
// All of them run even if one fails; the messages are shown together in the error line.
export async function loadAllData() {
  const results = await Promise.allSettled(startLoadingEveryPage());
  const messages = results.map((result) => (result.status === "rejected" ? result.reason.message : result.value)).filter(Boolean);
  showErrorMessage(messages.join(" · "));
}

// Runs a change (usually an API call), then reloads everything. Errors go to the error line.
export async function runThenReloadAllData(action) {
  try {
    await action();
    await loadAllData();
  } catch (error) {
    showErrorMessage(error.message);
  }
}
