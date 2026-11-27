import "dotenv/config";
import app from "./app.js";
import { closeDatabase, connectDatabase } from "./db.js";

const port = Number.parseInt(process.env.PORT || "3000", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");

const host = "0.0.0.0";
const server = app.listen(port, host, () => {
  console.info(`DepGraph HTTP server is listening on ${host}:${port}.`);
  console.info("Waiting for MongoDB; /api/health reports disconnected until its connection succeeds.");
});
let stopping = false;

function safeErrorMessage(error) {
  const message = String(error?.message || "No connection detail was provided.");
  return message
    .replace(/mongodb(?:\+srv)?:\/\/[^\s'"<>]+/gi, "[MongoDB URI redacted]")
    .replace(/((?:password|pwd)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]")
    .slice(0, 400);
}

async function connectWithRetry() {
  let ready = false;
  let lastFailureKey = "";
  let lastFailureLogAt = 0;

  while (!stopping) {
    try {
      const database = await connectDatabase();
      if (!ready) {
        console.info(`DepGraph is ready on port ${port}; MongoDB connected to database "${database.databaseName}".`);
      }
      ready = true;
      lastFailureKey = "";
      await new Promise((resolve) => setTimeout(resolve, 10000));
    } catch (error) {
      ready = false;
      const failureKey = `${error.name || "connection error"}:${safeErrorMessage(error)}`;
      const now = Date.now();
      if (failureKey !== lastFailureKey || now - lastFailureLogAt >= 60000) {
        console.warn(`MongoDB connection check failed (${error.name || "connection error"}): ${safeErrorMessage(error)}. The HTTP server remains available; retrying in 5 seconds.`);
        lastFailureKey = failureKey;
        lastFailureLogAt = now;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
void connectWithRetry();

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.info(`${signal} received; closing DepGraph.`);
  server.close(async () => {
    await closeDatabase().catch(() => {});
    process.exit(0);
  });
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
