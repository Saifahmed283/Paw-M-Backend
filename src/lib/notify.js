import { prisma } from "./prisma.js";
import { notifyPushForNotification } from "./web-push.js";

/**
 * Create a broadcast notification visible to all staff.
 * Returns the created notification or null on failure.
 */
export async function createBroadcastNotification(tx, { type, title, body, data }) {
  try {
    const notification = await tx.notification.create({
      data: { type, title, body, data: data ?? undefined, readBy: [] },
    });
    // Push payloads deliberately contain no patient, owner, or medical details.
    void notifyPushForNotification(notification);
    return notification;
  } catch {
    return null;
  }
}
