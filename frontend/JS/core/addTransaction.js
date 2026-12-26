// ---- adding a transaction, from the transaction dialog and from Home's quick-add buttons ----

import { callApi } from "./apiClient.js";
import { t } from "./i18n.js";

// ---------- the same transaction twice in a row ----------
// One-tap buttons make it easy to add the same coffee twice. Each new transaction is
// remembered for a couple of minutes (this tab: sessionStorage); the exact same one again within that time asks first.
const RECENT_KEY = "netto.recentlyAdded";
const DUPLICATE_WINDOW_MILLISECONDS = 2 * 60 * 1000;
const sameTransactionKey = (transaction, today) => JSON.stringify([transaction.type, transaction.amount, transaction.from_account_id ?? null,
  transaction.to_account_id ?? null, transaction.category_id ?? null, (transaction.description ?? "").trim().toLowerCase(), transaction.date || today]);
function readRecentlyAdded() {
  try { return (JSON.parse(sessionStorage.getItem(RECENT_KEY)) ?? []).filter((item) => Date.now() - item.at < DUPLICATE_WINDOW_MILLISECONDS); } catch { return []; }
}
function rememberAdded(transaction, today) {
  try { sessionStorage.setItem(RECENT_KEY, JSON.stringify([...readRecentlyAdded(), { key: sameTransactionKey(transaction, today), at: Date.now() }])); } catch {}
}
// Seconds since the same transaction was added, or null
function secondsSinceSameOne(transaction, today) {
  const key = sameTransactionKey(transaction, today);
  const same = readRecentlyAdded().filter((item) => item.key === key).at(-1);
  return same ? Math.round((Date.now() - same.at) / 1000) : null;
}

// Returns { added: true, id }, or { cancelled: true } when it's the same as one added a moment ago and you said no.
// Throws the backend's error when it refuses the transaction (fix it and try again).
export async function addTransactionUnlessRepeated(transaction, today) {
  const secondsAgo = secondsSinceSameOne(transaction, today);
  if (secondsAgo !== null) {
    const what = `${transaction.description || t("this")} (${Number(transaction.amount).toFixed(2).replace(".", ",")} €)`;
    const question = secondsAgo < 60 ? t("You added {what} {seconds} seconds ago. Add it again?", { what, seconds: secondsAgo }) : t("You added {what} a minute ago. Add it again?", { what });
    if (!confirm(question)) return { cancelled: true };
  }
  const { id } = await callApi("/transactions", { method: "POST", body: transaction });
  rememberAdded(transaction, today);
  return { added: true, id };
}
