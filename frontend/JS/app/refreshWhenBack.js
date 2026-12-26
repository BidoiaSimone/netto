// ---- coming back to netto after more than a minute away reloads the data ----
// The phone keeps the app in memory for days: a recurring transaction may be due, or a price may have moved.

import { loadAllData } from "../core/dataRefresh.js";

const REFRESH_WHEN_BACK_AFTER_MILLISECONDS = 60000;
let wentAwayAt = null;

function refreshWhenBackAfterAWhile() {
  if (document.visibilityState === "hidden") {
    wentAwayAt = Date.now();
  } else if (wentAwayAt !== null) {
    if (Date.now() - wentAwayAt > REFRESH_WHEN_BACK_AFTER_MILLISECONDS) loadAllData();
    wentAwayAt = null;
  }
}

export function initializeRefreshWhenBack() {
  document.addEventListener("visibilitychange", refreshWhenBackAfterAWhile);
}
