// ---- asking netto's backend, which runs on this device (core/localApi.js) ----

import { callLocalApi } from "./localApi.js";
import { translateServerMessage } from "./i18n.js";

// Sends a request to the API and returns the JSON answer.
// Throws an Error with the backend's message when the answer is an error (status, data attached).
export async function callApi(path, { method = "GET", body } = {}) {
  const answer = await callLocalApi(method, path, body);
  if (answer.status >= 400) {
    const error = new Error(translateServerMessage((answer.body && answer.body.error) || `Error ${answer.status}`)); // the backend speaks English (core/i18n.js)
    error.status = answer.status;
    error.data = answer.body; // the whole answer, e.g. merge_into when a rename hits an existing category
    throw error;
  }
  return answer.body;
}
