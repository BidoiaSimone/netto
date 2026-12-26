/* THE SETTINGS STORED IN THE DATABASE (app_settings, migration 15)
 * Preferences that belong with your data rather than with one browser, so they also travel in the JSON backup.
 * (Theme, colour and "hide amounts" stay in the browser: they're about the screen, not the money.)
 * Every setting is a number with a default and an allowed range; the API refuses anything outside it.
 */

const APP_SETTING_DEFINITIONS = {
  // Investments > Target allocation: a ticker whose share is this many percentage points away from its
  // target is highlighted
  allocation_drift_threshold_points: { default: 5, minimum: 0.5, maximum: 50, description: "Highlight a drift from this many percentage points" },

  // Reconciliation reminders: how many days an account can go without being counted.
  // 0 = never remind. Closed accounts and personal-use assets (the car) are never reminded about.
  reconcile_every_days_everyday: { default: 28, minimum: 0, maximum: 730, isWholeNumber: true, description: "Cash, current accounts and vouchers: every this many days" },
  reconcile_every_days_savings: { default: 91, minimum: 0, maximum: 730, isWholeNumber: true, description: "Savings accounts: every this many days" },

  // Home > the month's wrap-up (services/monthWrapUp.js): the last month already closed, as 202610 for October 2026
  month_wrap_up_dismissed: { default: 0, minimum: 0, maximum: 999912, isWholeNumber: true, description: "Last month whose wrap-up was closed (YYYYMM)" },
};

// Settings of features that only the computer version had (removed Dec 2026). Nothing reads them, but a restored
// backup keeps them, so no data is lost on the way through this version.
const RETIRED_SETTING_KEYS = ["trend_highlight_share", "trend_highlight_minimum_euros", "trend_exclude_trips",
  "fire_withdrawal_rate", "fire_expenses_from_last_12_months", "backup_copy_offsite"];

// { key: value } with every setting, the stored value or its default
function buildSettingsWithDefaults(storedRows) {
  const storedValueByKey = new Map(storedRows.map((row) => [row.key, JSON.parse(row.value)]));
  return Object.fromEntries(Object.entries(APP_SETTING_DEFINITIONS).map(([key, definition]) => [key, storedValueByKey.get(key) ?? definition.default]));
}

// Returns { error } or { value } for one setting sent by the frontend
function validateSettingValue(key, value) {
  const definition = APP_SETTING_DEFINITIONS[key];
  if (!definition) return { error: `Unknown setting: ${key}` };
  const number = Number(value); // true -> 1, "5" -> 5
  if (value === null || value === "" || !Number.isFinite(number)) return { error: `${key} must be a number` };
  if (number < definition.minimum || number > definition.maximum) return { error: `${key} must be between ${definition.minimum} and ${definition.maximum}` };
  if (definition.isWholeNumber && !Number.isInteger(number)) return { error: `${key} must be a whole number` };
  return { value: number };
}

module.exports = { APP_SETTING_DEFINITIONS, RETIRED_SETTING_KEYS, buildSettingsWithDefaults, validateSettingValue };
