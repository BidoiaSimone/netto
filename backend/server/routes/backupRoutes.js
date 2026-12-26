/* BACKUPS (Settings page): a full JSON backup, and restoring one.
 * The backup the user saves (to iCloud Drive or Downloads) is the only copy: nothing is kept here, and the page warns
 * before a restore replaces the data (frontend/JS/settings/backupSettings.js).
 */

const express = require("express");
const { buildJsonBackupFileName, buildFullJsonBackup } = require("../services/jsonBackupExport.js");
const { isValidBackupShape, replaceAllDataWithBackup, countImportedRows } = require("../services/jsonBackupImport.js");

const router = express.Router();

// Full backup of every table as a downloadable JSON file.
router.get("/export", function downloadJsonBackup(request, response) {
  const fileName = buildJsonBackupFileName();
  response.attachment(fileName);
  response.json(buildFullJsonBackup());
});

// Restore a JSON backup made by /export. Replaces ALL current data.
router.post("/import", function restoreJsonBackup(request, response) {
  const backupData = request.body;
  if (!isValidBackupShape(backupData)) {
    return response.status(400).json({ error: "Not a valid backup: expected accounts, investments and transactions lists." });
  }

  try {
    replaceAllDataWithBackup(backupData); // all or nothing: on any bad row the old data stays untouched
  } catch (error) {
    return response.status(400).json({ error: "Import failed, your data was not changed: " + error.message });
  }

  response.json(countImportedRows());
});

module.exports = router;
