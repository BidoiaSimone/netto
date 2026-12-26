// ---- netto's page: the starting point ----
// Home.html loads only this file (as a module). Each feature lives in its own file and exports an
// initialize...() function that connects its buttons and forms; this file calls them in order,
// then loads the data.
//
//   core/      shared helpers: API calls, page elements, number formats, shared data, reloading
//   app/       the page frame: navigation, dialogs, the top bar and menu, the keyboard, coming back to the app
//   pages/     one file per page (plus the charts that belong to a page)
//   dialogs/   the add / edit windows
//   charts/    chart drawing that doesn't know which page it's on
//   settings/  the Settings page and the preferences it controls

import { initializePageNavigation, showPageFromUrl } from "./app/pageNavigation.js";
import { initializeDialogWindows } from "./app/dialogWindows.js";
import { initializeAssetsPage } from "./pages/assetsPage.js";
import { initializeTransactionsPage } from "./pages/transactionsPage.js";
import { initializeCategoriesPage } from "./pages/categoriesPage.js";
import { initializeTagManagement } from "./pages/tagManagement.js";
import { initializePriceHistoryChart } from "./pages/investmentPriceHistoryChart.js";
import { initializeTargetAllocation } from "./pages/targetAllocation.js";
import { initializeQuickReconcileDialog } from "./dialogs/quickReconcileDialog.js";
import { initializeTransactionDialog, updateTransactionFieldsForType } from "./dialogs/transactionDialog.js";
import { initializeAccountDialog } from "./dialogs/accountDialog.js";
import { initializeTradeDialog } from "./dialogs/tradeDialog.js";
import { initializeReconcileDialog } from "./dialogs/reconcileDialog.js";
import { initializeRecurringTransactionDialog } from "./dialogs/recurringTransactionDialog.js";
import { initializeCategoryLookDialog } from "./dialogs/categoryLookDialog.js";
import { initializeRefreshWhenBack } from "./app/refreshWhenBack.js";
import { initializePhoneMenu } from "./app/phoneMenu.js";
import { initializeSheetPosition } from "./app/sheetPosition.js";
import { initializePrivacyMode, setPrivacyMode, shouldStartInPrivacyMode } from "./settings/privacyMode.js";
import { initializeThemeAndAccentColor } from "./settings/themeAndAccentColor.js";
import { initializeBackupSettings } from "./settings/backupSettings.js";
import { loadAllData } from "./core/dataRefresh.js";
import { loadCurrencies } from "./core/currencies.js";
import { showErrorMessage } from "./core/errorBanner.js";
import { initializeDecimalInputs } from "./core/decimalInputs.js";
import { initializePhoneTables } from "./app/phoneTables.js";
import { translatePage } from "./core/i18n.js";
import { initializeLanguageSetting } from "./settings/languageSetting.js";

// ---- the page's words, in the language of Settings > Language (core/i18n.js): first, so what the features copy
// from Home.html (the type buttons take their names from the type dropdown) is already translated ----
translatePage();
delete document.documentElement.dataset.translating; // themeBeforeFirstPaint.js hid the page until now

// ---- connect buttons, forms and shortcuts ----
initializeDecimalInputs(); // first: decimal fields that take "12,50"
initializePhoneTables();   // and tables that scroll in their own box
initializePageNavigation();
initializePriceHistoryChart();
initializeAssetsPage();
initializeCategoriesPage();
initializeTagManagement();
initializeAccountDialog();
initializeTransactionDialog();
initializeTradeDialog();
initializeReconcileDialog();
initializeRecurringTransactionDialog();
initializeCategoryLookDialog();
initializePrivacyMode();
initializeDialogWindows();
initializeSheetPosition();
initializeRefreshWhenBack();
initializeTransactionsPage();
initializeTargetAllocation();
initializeQuickReconcileDialog();
initializeThemeAndAccentColor();
initializeLanguageSetting();
initializeBackupSettings();

// ---- first display ----
setPrivacyMode(shouldStartInPrivacyMode(), { redrawPages: false }); // hidden at launch; see Settings > Hide amounts for reloads
updateTransactionFieldsForType();
showPageFromUrl();
initializePhoneMenu(); // after showPageFromUrl: the bar takes the page's name from the active link
loadCurrencies().catch((error) => showErrorMessage(error.message)); // the list never changes: once is enough
loadAllData();
window.nettoStarted = true; // the page's fallback message (end of Home.html) stays away

// The service worker (pwa/serviceWorker.js) keeps every file of the app, so netto opens with no connection at all.
// Browsers only allow it on https:// and on localhost. The path is relative: /netto/serviceWorker.js on GitHub Pages.
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL("../serviceWorker.js", location.href)).catch((error) => console.warn("Service worker not registered:", error));
  reloadWhenANewVersionTakesOver();
}

// A new version installs while this one is already open, from its old copies. Once it
// takes over, the page reloads, so one launch is enough to be on it, instead of closing netto and opening it again.
// Not in the middle of something: with a window open (a half-typed transaction) it waits until netto is in the
// background. The first install (no service worker before) changes nothing on screen, so it doesn't reload.
// Coming back to netto (the phone keeps it in memory for days) also asks for a new version.
function reloadWhenANewVersionTakesOver() {
  const hadAServiceWorker = Boolean(navigator.serviceWorker.controller);
  let newVersionWaiting = false;
  const reloadIfFree = () => {
    if (newVersionWaiting && (document.hidden || !document.querySelector("dialog[open]"))) location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    newVersionWaiting = hadAServiceWorker;
    reloadIfFree();
  });
  document.addEventListener("visibilitychange", () => {
    reloadIfFree();
    if (!document.hidden) navigator.serviceWorker.getRegistration().then((registration) => registration?.update()).catch(() => {});
  });
}
