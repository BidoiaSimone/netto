/* RECONCILIATION REMINDERS (Home)
 *   GET /reconciliation-reminders    the accounts due to be counted again (services/reconciliationReminders.js)
 */

const express = require("express");
const { listAccountsToReconcile } = require("../services/reconciliationReminders.js");

const router = express.Router();

router.get("/reconciliation-reminders", function getReconciliationReminders(request, response) {
  response.json(listAccountsToReconcile());
});

module.exports = router;
