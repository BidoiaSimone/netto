// ---- Settings > backups: save a JSON backup from this device, restore one ----
// The data is only on this device. "Save backup…"
// makes a JSON file and hands it to the share sheet, where the iPhone offers Save to Files → iCloud Drive (a web
// page can't choose a folder itself); on Android, or without a share sheet, it's a normal download (Downloads). When it was last saved is kept
// on this device, and after BACKUP_REMINDER_DAYS without one a reminder offers to save it in one tap.

import { elementById } from "../core/domHelpers.js";
import { getTodayAsLocalDate } from "../core/formatting.js";
import { callApi } from "../core/apiClient.js";
import { callLocalApi } from "../core/localApi.js";
import { showToast } from "../core/toast.js";
import { showErrorMessage } from "../core/errorBanner.js";
import { runThenReloadAllData } from "../core/dataRefresh.js";
import { readStored, writeStored } from "../core/deviceStorage.js";
import { t, dateLocale } from "../core/i18n.js";

const MILLISECONDS_PER_DAY = 864e5;
const BACKUP_REMINDER_DAYS = 7;
const LAST_SAVED_KEY = "backupSavedAt";        // localStorage: when "Save backup…" last saved one
const REMINDER_SNOOZED_KEY = "backupReminderSnoozedOn"; // localStorage: the day "Later" was pressed
let reminderShownThisVisit = false;

// "today", "yesterday" or the date, Italian style
function describeBackupDay(savedAt) {
  const savedDay = savedAt.toLocaleDateString("sv-SE");
  const yesterday = new Date(Date.now() - MILLISECONDS_PER_DAY).toLocaleDateString("sv-SE");
  if (savedDay === getTodayAsLocalDate()) return t("today");
  if (savedDay === yesterday) return t("yesterday");
  return savedAt.toLocaleDateString(dateLocale);
}

// Restore a backup made with "Save backup…"
async function restoreBackupFromFile(file) {
  let backupData;
  try {
    backupData = JSON.parse(await file.text());
  } catch {
    return showErrorMessage(t("That file is not valid JSON."));
  }
  const countRows = (listName) => (Array.isArray(backupData[listName]) ? backupData[listName].length : 0);
  const warning = t("The data on this device is replaced and not kept: if you might want it back, cancel and Save backup first.");
  const confirmation = t("Replace ALL current data with this backup?") + "\n\n"
    + t("{accounts} accounts, {investments} investments, {transactions} transactions.", { accounts: countRows("accounts"), investments: countRows("investments"), transactions: countRows("transactions") })
    + `\n\n${warning}`;
  if (!confirm(confirmation)) return;
  runThenReloadAllData(async () => {
    const importedCounts = await callApi("/import", { method: "POST", body: backupData });
    alert(t("Backup restored: {accounts} accounts, {investments} investments, {categories} categories, {transactions} transactions, {tags} tags.", importedCounts));
  });
}

// ---- saving one ----

const daysSince = (isoDate) => Math.floor((Date.now() - new Date(isoDate).getTime()) / MILLISECONDS_PER_DAY);

// The JSON /export answers, as a file
async function makeBackupFile() {
  const answer = await callLocalApi("GET", "/export");
  if (answer.status >= 400) throw new Error((answer.body && answer.body.error) || t("Could not make the backup"));
  const fileName = /filename="([^"]+)"/.exec(answer.headers["content-disposition"] || "")?.[1] || "netto-backup.json";
  return new File([JSON.stringify(answer.body, null, 2)], fileName, { type: "application/json" });
}

// Android's browsers (Chrome, Samsung Internet) fetch a download after the tap is over, through their download
// manager: a link revoked right away, or one not in the page, ends up as "download failed". So it stays a minute.
function downloadFile(file) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// On Android a download lands in Downloads (My Files), which is what's wanted; its share sheet has no "save as a file",
// and it refuses .json files anyway (Chrome and Samsung Internet only share images, PDFs, text…)
const isAndroid = /Android/i.test(navigator.userAgent);

// The share sheet on the iPhone (Save to Files), a download otherwise. True when it was saved.
async function handOverBackupFile(file) {
  if (isAndroid || !navigator.canShare?.({ files: [file] })) {
    downloadFile(file);
    if (isAndroid) showToast(t("Backup saved in Downloads"));
    return true;
  }
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (error) {
    if (error.name === "AbortError") return false; // closed the share sheet
    if (error.name === "NotAllowedError") {
      // Safari wants the share sheet opened right after a tap, and making the file took too long: one more tap
      showToast(t("Your backup is ready"), [{ label: t("Save"), onClick: () => handOverBackupFile(file).then(noteBackupSaved) }], 15000);
      return false;
    }
    throw error;
  }
}

function noteBackupSaved(wasSaved) {
  if (!wasSaved) return;
  writeStored(LAST_SAVED_KEY, new Date().toISOString());
  showBackupStatus();
}

async function saveBackupFromThisDevice() {
  try {
    noteBackupSaved(await handOverBackupFile(await makeBackupFile()));
  } catch (error) {
    showErrorMessage(t("Backup not saved: {reason}", { reason: error.message }));
  }
}

// Settings: when the last one was saved; and, past BACKUP_REMINDER_DAYS, the reminder (once a visit, not after "Later" today)
export async function showBackupStatus() {
  const savedAt = readStored(LAST_SAVED_KEY);
  const statusLine = elementById("backup-device-status");
  const isOverdue = !savedAt || daysSince(savedAt) >= BACKUP_REMINDER_DAYS;
  statusLine.classList.toggle("neg", isOverdue);
  statusLine.textContent = savedAt
    ? t("Last backup saved {day}.", { day: describeBackupDay(new Date(savedAt)) + (daysSince(savedAt) > 1 ? ` (${t("{count} days ago", { count: daysSince(savedAt) })})` : "") })
    : t("No backup saved from this device yet.");

  if (!isOverdue || reminderShownThisVisit || readStored(REMINDER_SNOOZED_KEY) === getTodayAsLocalDate()) return;
  const accounts = await callApi("/accounts").catch(() => []);
  if (!accounts.length) return; // nothing to lose yet
  reminderShownThisVisit = true;
  showToast(savedAt ? t("No backup for {count} days", { count: daysSince(savedAt) }) : t("Your data is only on this device"), [
    { label: t("Save backup"), onClick: saveBackupFromThisDevice },
    { label: t("Later"), onClick: () => writeStored(REMINDER_SNOOZED_KEY, getTodayAsLocalDate()) },
  ], 20000);
}

export function initializeBackupSettings() {
  elementById("save-backup").addEventListener("click", saveBackupFromThisDevice);
  elementById("importFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = ""; // lets you pick the same file again later
    if (file) await restoreBackupFromFile(file);
  });
}
