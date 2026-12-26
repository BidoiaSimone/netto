/* THE DATABASE FILE: "money.db" in the app's own private storage (OPFS, see pwa/browserBackend/apiWorker.js).
 * The tests run this same code in Node and set NETTO_DATABASE_FILE to ":memory:" (a database that lives only in RAM).
 */

const DATABASE_FILE = process.env.NETTO_DATABASE_FILE || "/money.db";

module.exports = { DATABASE_FILE };
