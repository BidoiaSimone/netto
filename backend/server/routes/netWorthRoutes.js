/* NET WORTH (Home page and the menu) */

const express = require("express");
const { calculateNetWorth } = require("../services/netWorthCalculator.js");

const router = express.Router();

router.get("/net-worth", async function getNetWorth(request, response) {
  try {
    response.json(await calculateNetWorth());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

module.exports = router;
