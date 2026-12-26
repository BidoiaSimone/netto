// ---- account kinds and their labels (same list as backend/config/accountKinds.js: change both together) ----

import { t } from "./i18n.js";

const LABEL_BY_KIND = {
  cash: t("Cash"),
  bank: t("Current account"),
  savings: t("Savings account"),
  restricted: t("Restricted (vouchers)"),
  asset: t("Personal-use asset"),
};

// "Current account"; an unknown kind is shown as it is
export const getAccountKindLabel = (kind) => LABEL_BY_KIND[kind] ?? kind;
