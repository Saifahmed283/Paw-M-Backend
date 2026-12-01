/**
 * Reset operational data: workdays + archive + activity logs + ALL finance
 * (including payroll and payment verification).
 *
 * PRESERVED (never touched):
 *   Product, StockMovement, Review, Doctor, Service, ClinicSettings,
 *   Employee, AdminUser (staff), ClientAccount, ClientSession,
 *   ClientVerification, ClientNotification, Pet, Prescription, Notification
 *
 * DELETED:
 *   WorkSession, CashCustody, CashDrawerClose, CashWithdrawal  (workdays/finance)
 *   Order, Payment, PaymentItem, PaymentVerification           (orders/finance/verification)
 *   PayrollRecord, BonusDeductionRequest                       (payroll)
 *   AuditLog                                                   (activity logs)
 *   (archived orders/bookings are included in Order/Booking reset)
 *
 * SAFETY:
 *   - Dry-run by default (prints what would be deleted).
 *   - Requires BOTH `--apply` and `--i-understand` to actually delete.
 *   - Writes a full JSON backup of every table to ./backups/reset-<ts>/
 *     before deleting (skip with --no-backup).
 *   - Deletes run inside one Prisma transaction (all-or-nothing).
 *
 * Usage:
 *   node scripts/reset-operational-data.mjs                 # dry run
 *   node scripts/reset-operational-data.mjs --apply --i-understand
 */
import { prisma } from "../src/lib/prisma.js";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const APPLY = args.has("--apply");
const UNDERSTAND = args.has("--i-understand");
const NO_BACKUP = args.has("--no-backup");

// Child tables first, then parents (FK-safe even without cascade reliance).
const DELETE_ORDER = [
  "paymentVerification",
  "paymentItem",
  "payment",
  "order",
  "cashCustody",
  "cashDrawerClose",
  "cashWithdrawal",
  "workSession",
  "bonusDeductionRequest",
  "payrollRecord",
  "auditLog",
];

// Full logical backup of every model (preserved + deleted) so any mistake is recoverable.
const ALL_MODELS = [
  "clinicSettings", "doctor", "service", "employee", "adminUser",
  "clientAccount", "clientSession", "clientVerification", "clientNotification",
  "pet", "booking", "prescription", "product", "review", "order",
  "paymentVerification", "cashWithdrawal", "cashDrawerClose", "payment",
  "paymentItem", "workSession", "cashCustody", "payrollRecord",
  "bonusDeductionRequest", "adminTask", "notification", "stockMovement", "auditLog",
];

async function snapshot() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(process.cwd(), "backups", `reset-${stamp}`);
  await mkdir(dir, { recursive: true });
  const counts = {};
  for (const model of ALL_MODELS) {
    try {
      const rows = await prisma[model].findMany();
      await writeFile(path.join(dir, `${model}.json`), JSON.stringify(rows, null, 2));
      counts[model] = rows.length;
    } catch (e) {
      counts[model] = `ERR: ${e.message}`;
    }
  }
  await writeFile(path.join(dir, "_manifest.json"), JSON.stringify({ stamp, counts, targets: DELETE_ORDER }, null, 2));
  return { dir, counts };
}

async function main() {
  const url = process.env.DATABASE_URL || "";
  let host = "(unknown)";
  try { host = new URL(url).host; } catch {}

  console.log("─".repeat(64));
  console.log("Operational data reset");
  console.log("Target DB host :", host);
  console.log("Mode           :", APPLY ? "APPLY (destructive)" : "DRY RUN (no changes)");
  console.log("Delete order   :", DELETE_ORDER.join(" -> "));
  console.log("─".repeat(64));

  const pre = {};
  for (const model of DELETE_ORDER) pre[model] = await prisma[model].count();
  console.log("Rows to delete:");
  console.table(pre);

  const preserved = {};
  for (const model of ["product", "stockMovement", "review", "doctor", "service", "employee", "adminUser", "clientAccount", "pet", "prescription"]) {
    preserved[model] = await prisma[model].count();
  }
  console.log("Preserved (untouched):");
  console.table(preserved);

  if (!APPLY) {
    console.log("\nDry run complete. Nothing was deleted.");
    console.log("To apply: node scripts/reset-operational-data.mjs --apply --i-understand");
    return;
  }

  if (!UNDERSTAND) {
    console.error("\nRefusing to delete: --apply requires --i-understand as well.");
    process.exitCode = 1;
    return;
  }

  if (!NO_BACKUP) {
    console.log("\nBacking up all tables …");
    const { dir, counts } = await snapshot();
    console.log("Backup written to:", dir);
    console.table(counts);
  } else {
    console.log("\n!! Skipping backup (--no-backup).");
  }

  console.log("\nDeleting in transaction …");
  const deleted = await prisma.$transaction(async (tx) => {
    const result = {};
    for (const model of DELETE_ORDER) {
      result[model] = (await tx[model].deleteMany()).count;
    }
    return result;
  });

  console.log("Deleted:");
  console.table(deleted);

  const post = {};
  for (const model of DELETE_ORDER) post[model] = await prisma[model].count();
  console.log("Post-delete counts:");
  console.table(post);
  console.log("\nDone.");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
