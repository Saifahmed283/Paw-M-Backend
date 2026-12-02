import { prisma } from "./prisma.js";
import { logger } from "./logger.js";
import { todayStr } from "./utils.js";
import { notifyPushForNotification } from "./web-push.js";

const log = logger.child({ module: "prescription-followups" });
const NOTIFICATION_TYPE = "follow_up";

/** Add days to a YYYY-MM-DD clinic-day string, without timezone drift. */
function addDays(dayStr, n) {
  const d = new Date(`${dayStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Old records may hold a full ISO timestamp; normalise to the clinic day. */
function dayKey(value) {
  return String(value ?? "").slice(0, 10);
}

function notificationKey(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  return `${data.prescriptionId ?? ""}|${data.followUpDate ?? ""}`;
}

/**
 * One-day-before follow-up heads-up for staff.
 *
 * Idempotent: a notification is created only once per prescription/follow-up
 * date pair. Safe to call on startup and repeatedly on an interval.
 */
export async function notifyUpcomingPrescriptionFollowUps() {
  const tomorrow = addDays(todayStr(), 1);

  const [due, existing] = await Promise.all([
    prisma.prescription.findMany({
      where: { status: "issued" },
      select: {
        id: true,
        rxNumber: true,
        followUpDate: true,
        petName: true,
        pet: { select: { name: true } },
        client: { select: { fullName: true } },
      },
    }),
    prisma.notification.findMany({
      where: { type: NOTIFICATION_TYPE },
      select: { data: true },
    }),
  ]);

  const alreadyNotified = new Set(existing.map((n) => notificationKey(n.data)));
  const toNotify = due.filter((rx) => dayKey(rx.followUpDate) === tomorrow);
  let created = 0;

  for (const rx of toNotify) {
    const key = `${rx.id}|${tomorrow}`;
    if (alreadyNotified.has(key)) continue;
    const patient = rx.pet?.name || rx.petName || "patient";
    const owner = rx.client?.fullName ? ` for ${rx.client.fullName}` : "";
    const notification = await prisma.notification.create({
      data: {
        type: NOTIFICATION_TYPE,
        title: "Follow-up tomorrow",
        body: `${patient}${owner} has a follow-up on ${tomorrow} (${rx.rxNumber}).`,
        data: {
          prescriptionId: rx.id,
          rxNumber: rx.rxNumber,
          followUpDate: tomorrow,
          patientName: patient,
        },
        targetUserId: null,
        readBy: [],
      },
    });
    void notifyPushForNotification(notification);
    alreadyNotified.add(key);
    created += 1;
  }

  return { checked: toNotify.length, created };
}

export async function runFollowUpRemindersSafely() {
  try {
    const result = await notifyUpcomingPrescriptionFollowUps();
    if (result.created > 0) {
      log.info(result, "created prescription follow-up reminders");
    }
  } catch (err) {
    log.error({ err }, "failed to create prescription follow-up reminders");
  }
}
