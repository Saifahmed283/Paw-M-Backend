import { app } from "./app.js";
import { config } from "./config.js";
import { prisma } from "./lib/prisma.js";
import { logger } from "./lib/logger.js";
import { archiveFinishedDayRecords } from "./lib/utils.js";
import { runFollowUpRemindersSafely } from "./lib/prescription-followups.js";

const log = logger.child({ module: "server" });

// Ignore "aborted" errors from client disconnects - these are normal, not errors
process.on("uncaughtException", (err) => {
  if (err?.message === "aborted" || err?.code === "ECONNRESET") {
    // Client disconnected during response - benign, ignore silently
    return;
  }
  log.fatal({ err }, "uncaught exception — server will exit");
  // stdout is a pipe inside a container, so the write is async. Exiting inline
  // can truncate the single most useful line when diagnosing a crash loop, so
  // flush first and keep a hard-exit backstop in case the flush never settles.
  logger.flush(() => process.exit(1));
  setTimeout(() => process.exit(1), 2000).unref();
});

process.on("unhandledRejection", (reason) => {
  // Ignore "aborted" promise rejections from client disconnects
  if (reason?.message === "aborted" || reason?.code === "ECONNRESET") {
    return;
  }
  log.error({ err: reason }, "unhandled rejection — keeping server alive");
});

archiveFinishedDayRecords()
  .then((result) => {
    if (result.bookings > 0 || result.orders > 0) {
      log.info({ bookings: result.bookings, orders: result.orders }, "auto-archived stale records on startup");
    }
  })
  .catch((err) => log.error({ err }, "startup archive failed"));

// Heads-up bell one day before an issued prescription's follow-up date.
// Run once at boot (covers a restart during the reminder window), then hourly.
runFollowUpRemindersSafely();
setInterval(runFollowUpRemindersSafely, 60 * 60 * 1000).unref();

const server = app.listen(config.port, () => {
  log.info({ port: config.port, env: config.nodeEnv }, "Paw-M Backend API running");
});

async function shutdown(signal) {
  log.info({ signal }, "shutting down gracefully");
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => {
    log.error("forced shutdown after timeout");
    process.exit(1);
  }, 10000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
