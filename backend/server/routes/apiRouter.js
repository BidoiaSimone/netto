/* ALL API ROUTES IN ONE ROUTER: pwa/browserBackend/apiWorker.js answers the page's calls with it.
 * Order matters only for the investments: /investments/trades, /investments/history, /investments/targets and
 * /investments/allocation must be registered before /investments/:ticker, or those words would be read as tickers.
 */

const express = require("express");

const apiRouter = express.Router();

apiRouter.use(require("./accountRoutes.js"));
apiRouter.use(require("./transactionRoutes.js"));
apiRouter.use(require("./currencyRoutes.js"));
apiRouter.use(require("./recurringTransactionRoutes.js"));
apiRouter.use(require("./categoryRoutes.js"));
apiRouter.use(require("./tagRoutes.js"));
apiRouter.use(require("./budgetRoutes.js"));
apiRouter.use(require("./investmentTradeRoutes.js"));   // before the holdings: see above
apiRouter.use(require("./investmentTargetRoutes.js"));  // before the holdings too (/investments/targets, /investments/allocation)
apiRouter.use(require("./investmentHoldingRoutes.js"));
apiRouter.use(require("./netWorthRoutes.js"));
apiRouter.use(require("./monthWrapUpRoutes.js"));
apiRouter.use(require("./settingRoutes.js"));
apiRouter.use(require("./reconciliationReminderRoutes.js"));
apiRouter.use(require("./backupRoutes.js"));

module.exports = apiRouter;
